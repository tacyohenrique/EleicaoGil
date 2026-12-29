import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

const url = "http://127.0.0.1:3001";
async function request(path, data, token) {
  const response = await fetch(url + path, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(data),
  });
  assert.ok(response.ok, `${path}: ${response.status}`);
  return response.json();
}

const { token } = await request("/auth/login", {
  username: process.env.INITIAL_ADMIN_USERNAME,
  password: process.env.INITIAL_ADMIN_PASSWORD,
});
const turma = await request("/admin/turmas", {
  nome: "Turma de teste", periodo: "2026", senha_aluno: randomUUID(),
  chapas: [{ nome_chapa: "Teste", representante: "A", vice: "B" }],
}, token);
const { token: urna } = await request("/urna/iniciar", { turmaId: turma.id, pin: turma.pin });
const [publica] = await request("/public/turmas");
const voto = { chapaId: publica.chapas[0].id, codigo: randomUUID() };
await request("/urna/votar", voto, urna);
execFileSync("docker", ["compose", "restart", "server"], { stdio: "inherit" });
for (let tentativa = 0; tentativa < 30; tentativa++) {
  const health = await fetch(url + "/health").catch(() => null);
  if (health?.ok) break;
  await wait(1000);
}
await request("/urna/votar", voto, urna);
const [parcial] = await request("/admin/apuracao", undefined, token);
assert.equal(parcial.totalVotos, 1);
assert.equal(parcial.status, "ABERTA");
console.log("Reinício da API: urna aberta e um único voto preservado.");
