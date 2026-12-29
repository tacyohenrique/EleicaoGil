import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";

const senhaAdmin = randomBytes(12).toString("hex");
const senhaTurma = "consulta-teste";
let uploads, servidor, banco, admin;
let aparelhos = 0;

/** Endereço que o nginx enviaria para cada aparelho */
const novoAparelho = () => `10.0.0.${++aparelhos}`;

async function pedir(path, { data, token, ip = "10.9.9.9", method = data ? "POST" : "GET", body } = {}) {
  const resposta = await fetch(`http://127.0.0.1:${servidor.address().port}${path}`, {
    method,
    headers: {
      "X-Forwarded-For": ip,
      ...(data && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: body ?? (data && JSON.stringify(data))
  });
  return { status: resposta.status, espera: resposta.headers.get("retry-after"), ...(await resposta.json()) };
}

async function criarTurma(nome) {
  const { id, pin } = await pedir("/admin/turmas", {
    token: admin,
    data: { nome, periodo: "2026", senha_aluno: senhaTurma, chapas: [{ nome_chapa: "Sol", representante: "Rep", vice: "Vice" }] }
  });
  const turmas = await pedir("/public/turmas").then(r => Object.values(r));
  return { turmaId: id, pin, chapaId: turmas.find(t => t?.id === id).chapas[0].id };
}

before(async () => {
  uploads = await mkdtemp(join(tmpdir(), "eleicaogil-limites-"));
  Object.assign(process.env, {
    DOTENV_CONFIG_PATH: join(uploads, ".env"),
    DATABASE_PATH: ":memory:",
    UPLOADS_PATH: uploads,
    JWT_SECRET: randomBytes(32).toString("hex"),
    VOTE_COOLDOWN_SECONDS: "0",
    PIN_RATE_LIMIT_MAX: "5",
    PIN_RATE_LIMIT_WINDOW_SECONDS: "60",
    PROXIES_CONFIAVEIS: "1"
  });
  const { createApp } = await import("../dist/app.js");
  const { db, initDb } = await import("../dist/db.js");
  const { hashPassword } = await import("../dist/auth/password.js");
  banco = db;
  initDb();
  db.prepare("INSERT INTO admins (username, password_hash, created_at) VALUES (?, ?, ?)")
    .run("admin-teste", await hashPassword(senhaAdmin), new Date().toISOString());
  servidor = createApp().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  ({ token: admin } = await pedir("/auth/login", { data: { username: "admin-teste", password: senhaAdmin } }));
});

after(async () => {
  await new Promise(resolve => servidor.close(resolve));
  banco.close();
  await rm(uploads, { recursive: true, force: true });
});

test("a turma inteira entra no mesmo minuto, até pelo mesmo endereço", async () => {
  const { turmaId } = await criarTurma("Turma cheia");
  const ip = novoAparelho();
  const entradas = await Promise.all(
    Array.from({ length: 40 }, () => pedir("/aluno/entrar", { ip, data: { turmaId, senha: senhaTurma } }))
  );
  assert.ok(entradas.every(e => e.status === 200 && e.token));
});

test("a sexta senha errada é barrada só no aparelho que errou", async () => {
  const { turmaId } = await criarTurma("Turma dos erros");
  const ip = novoAparelho();
  // Todas de uma vez: uma rajada não pode passar antes da contagem
  const erradas = await Promise.all(
    Array.from({ length: 8 }, () => pedir("/aluno/entrar", { ip, data: { turmaId, senha: "errada" } }))
  );
  // A ordem de chegada ao servidor pode diferir da ordem de envio do Promise.all.
  assert.deepEqual(erradas.map(e => e.status).sort((a, b) => a - b), [401, 401, 401, 401, 401, 429, 429, 429]);
  for (const bloqueada of erradas.filter(e => e.status === 429)) {
    assert.ok(bloqueada.retryAfterSeconds > 0 && bloqueada.retryAfterSeconds <= 60);
    assert.equal(Number(bloqueada.espera), bloqueada.retryAfterSeconds);
  }

  const certa = { turmaId, senha: senhaTurma };
  assert.equal((await pedir("/aluno/entrar", { ip, data: certa })).status, 429);
  assert.equal((await pedir("/aluno/entrar", { ip: novoAparelho(), data: certa })).status, 200);
});

test("o endereço vale o que o nginx informou, e não o que o visitante escreveu", async () => {
  const { turmaId } = await criarTurma("Turma do endereço");
  const real = novoAparelho();
  const status = [];
  for (let i = 0; i < 6; i++) {
    const ip = `203.0.113.${i}, ${real}`;
    status.push((await pedir("/aluno/entrar", { ip, data: { turmaId, senha: "errada" } })).status);
  }
  assert.equal(status.at(-1), 429);
});

test("PIN e login da administração continuam protegidos", async () => {
  const { turmaId } = await criarTurma("Turma do PIN");
  const ip = novoAparelho();
  const status = [];
  for (const rota of ["iniciar", "encerrar", "reabrir", "reiniciar", "iniciar", "encerrar"]) {
    status.push((await pedir(`/urna/${rota}`, { ip, data: { turmaId, pin: "000000" } })).status);
  }
  assert.deepEqual(status, [401, 401, 401, 401, 401, 429]);

  const logins = [];
  for (let i = 0; i < 11; i++) {
    const username = i % 2 ? "admin-teste" : "ninguem";
    logins.push((await pedir("/auth/login", { ip, data: { username, password: "errada" } })).status);
  }
  assert.deepEqual(logins, [...Array(10).fill(401), 429]);
});

test("trocar o PIN derruba a urna aberta com o antigo", async () => {
  const { turmaId, pin, chapaId } = await criarTurma("Turma do PIN trocado");
  const antiga = await pedir("/urna/iniciar", { data: { turmaId, pin } });
  assert.equal((await pedir("/urna/votar", { token: antiga.token, data: { chapaId, codigo: crypto.randomUUID() } })).status, 200);

  const { pin: novo } = await pedir(`/admin/turmas/${turmaId}/regen-pin`, { token: admin, method: "POST" });
  const voto = await pedir("/urna/votar", { token: antiga.token, data: { chapaId, codigo: crypto.randomUUID() } });
  assert.deepEqual([voto.status, voto.error], [401, "PIN_TROCADO"]);
  assert.equal((await pedir("/urna/iniciar", { data: { turmaId, pin } })).status, 401);

  const nova = await pedir("/urna/iniciar", { data: { turmaId, pin: novo } });
  assert.equal((await pedir("/urna/votar", { token: nova.token, data: { chapaId, codigo: crypto.randomUUID() } })).status, 200);
});

test("trocar o PIN de uma turma que não existe responde com erro", async () => {
  const resposta = await pedir("/admin/turmas/9999/regen-pin", { token: admin, method: "POST" });
  assert.deepEqual([resposta.status, resposta.error, resposta.pin], [404, "NOT_FOUND", undefined]);
});

test("arquivo de logo acima do limite recebe um erro que a tela entende", async () => {
  const body = new FormData();
  body.append("file", new Blob([Buffer.alloc(3 * 1024 * 1024 + 1)], { type: "image/png" }), "logo.png");
  const resposta = await pedir("/admin/branding/logo", { token: admin, method: "POST", body });
  assert.deepEqual([resposta.status, resposta.error], [413, "FILE_TOO_LARGE"]);
});

test("os textos do PDF usam português e singular", async () => {
  const { contarVotos, nomeDoStatus } = await import("../dist/utils/textos.js");
  assert.deepEqual([0, 1, 2].map(contarVotos), ["0 votos", "1 voto", "2 votos"]);
  assert.equal(nomeDoStatus("NAO_INICIADA"), "Não iniciada");
});
