import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { entrarComoAdmin, iniciarEleicao } from "./ambiente.mjs";

const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const botao = (page, name) => page.getByRole("button", { name });
const titulo = (page, name) => page.getByRole("heading", { name, exact: true }).waitFor();
const alerta = page => page.getByRole("alert").innerText();

async function semFalhasDeAcessibilidade(page, tela) {
  if (!await page.evaluate(() => "axe" in window)) await page.addScriptTag({ path: axe });
  const falhas = await page.evaluate(async () =>
    (await window.axe.run()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(" | ")}`));
  assert.deepEqual(falhas, [], tela);
}

async function semRolagemLateral(page, tela) {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(sobra <= 0, `${tela}: ${sobra} px para fora da tela`);
}

test("telas da eleição", async t => {
  const { pagina, senha, target } = await iniciarEleicao(t, { espera: 0 });
  const admin = await pagina();
  await entrarComoAdmin(admin, senha);
  const token = await admin.evaluate(() => localStorage.getItem("admin_token"));

  async function api(path, data, method = "POST") {
    const resposta = await fetch(target + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: data && JSON.stringify(data)
    });
    return resposta.json();
  }

  async function criarTurma(nome, quantas = 2) {
    const chapas = Array.from({ length: quantas }, (_, i) => ({
      nome_chapa: `Chapa ${i + 1}`, representante: `Representante ${i + 1}`, vice: `Vice ${i + 1}`
    }));
    return { nome, ...await api("/admin/turmas", { nome, periodo: "2026", senha_aluno: "consulta-teste", chapas }) };
  }

  const votosDe = async turma =>
    (await api("/admin/apuracao", null, "GET")).find(({ id }) => id === turma.id).chapas.reduce((n, c) => n + c.votos, 0);

  async function abrirPainel(page, turma) {
    await page.goto("/urna");
    await page.getByLabel("Turma").selectOption(String(turma.id));
    await botao(page, "Painel do mesário").click();
  }

  async function liberar(page, turma) {
    await abrirPainel(page, turma);
    await page.getByLabel("PIN da turma").fill(turma.pin);
    await page.getByLabel("PIN da turma").press("Enter");
    await titulo(page, "Escolha uma chapa");
  }

  await t.test("dá para votar só com o teclado", async () => {
    const turma = await criarTurma("Teclado");
    const page = await pagina();
    await page.goto("/urna");
    await page.getByLabel("Turma").selectOption(String(turma.id));
    await botao(page, "Painel do mesário").focus();
    await page.keyboard.press("Enter");

    // O foco entra na janela, dá a volta sem sair dela, e Esc devolve ao botão
    const focoNaJanela = () => page.evaluate(() => {
      const foco = document.activeElement;
      return foco === document.body || Boolean(foco.closest("dialog"));
    });
    assert.ok(await page.getByLabel("PIN da turma").evaluate(e => e === document.activeElement));
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      assert.ok(await focoNaJanela());
    }
    await semFalhasDeAcessibilidade(page, "painel do mesário");
    await page.keyboard.press("Escape");
    assert.ok(await botao(page, "Painel do mesário").evaluate(e => e === document.activeElement));

    await page.keyboard.press("Enter");
    await page.keyboard.type(turma.pin);
    await page.keyboard.press("Enter");
    await titulo(page, "Escolha uma chapa");
    assert.equal(await page.getByRole("status").innerText(), "Urna liberada para votar.");

    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowDown");
    assert.ok(await page.getByRole("radio", { name: "Chapa 2" }).isChecked());
    const contorno = await page.locator(".urna-chapa.selected").evaluate(e => getComputedStyle(e).outlineStyle);
    assert.equal(contorno, "solid");
    await semFalhasDeAcessibilidade(page, "votação");

    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await titulo(page, "Voto registrado!");
    assert.equal(await page.getByRole("status").innerText(), "Voto registrado!");
    await semFalhasDeAcessibilidade(page, "voto registrado");
    assert.equal(await votosDe(turma), 1);
  });

  await t.test("a confirmação dura pelo menos dois segundos com qualquer espera", async () => {
    const turma = await criarTurma("Espera");
    const page = await pagina();
    await liberar(page, turma);
    for (const [espera, minimo] of [[0, 2], [3, 3], [10, 10]]) {
      await page.route("**/api/urna/votar", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), cooldownSeconds: espera } });
      }, { times: 1 });
      await page.getByRole("radio", { name: "Chapa 1" }).check();
      await botao(page, "Confirmar voto").click();
      await titulo(page, "Voto registrado!");
      const inicio = Date.now();
      await titulo(page, "Escolha uma chapa");
      const durou = (Date.now() - inicio) / 1000;
      assert.ok(durou > minimo - 0.4 && durou < minimo + 1.5, `espera ${espera}: ${durou} s`);
      assert.equal(await page.getByRole("radio", { checked: true }).count(), 0);
      assert.ok(await botao(page, "Confirmar voto").isDisabled());
    }
  });

  await t.test("com dez chapas, a urna fica presa e o botão de confirmar aparece", async () => {
    const turma = await criarTurma("Dez chapas", 10);
    for (const viewport of [{ width: 1366, height: 768 }, { width: 768, height: 1024 }, { width: 360, height: 640 }]) {
      const tela = `${viewport.width} px`;
      const page = await pagina({ viewport });
      await page.goto("/admin/login");
      await page.goto("/aluno/login");
      await liberar(page, turma);

      assert.equal(await page.getByRole("navigation").count(), 0);
      assert.equal(await page.getByRole("link").count(), 0);
      assert.ok(await page.evaluate(() => Boolean(document.fullscreenElement)), `${tela}: tela cheia`);
      for (const nome of ["Chapa 1", "Chapa 10"]) {
        await page.getByRole("radio", { name: nome, exact: true }).check();
        const { y, height } = await botao(page, "Confirmar voto").boundingBox();
        assert.ok(y >= 0 && y + height <= viewport.height, `${tela}: confirmar visível em ${nome}`);
      }
      await semRolagemLateral(page, tela);

      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => history.back());
        await page.waitForTimeout(150);
        await titulo(page, "Escolha uma chapa");
      }
      await page.goto("/admin/login");
      await titulo(page, "Escolha uma chapa");
      await page.reload();
      await titulo(page, "Escolha uma chapa");

      await botao(page, "Mesário").click();
      await page.getByLabel("PIN da turma").fill(turma.pin);
      await botao(page, "Sair da votação").click();
      await titulo(page, "Urna");
      assert.equal(await page.getByLabel("Turma").inputValue(), String(turma.id));
      await page.close();
    }
  });

  await t.test("PIN errado aparece na janela do mesário, que continua aberta", async () => {
    const turma = await criarTurma("PIN errado");
    const page = await pagina();
    await abrirPainel(page, turma);
    await botao(page, "Iniciar votação").click();
    assert.match(await alerta(page), /Digite o PIN/);
    for (let i = 0; i < 6; i++) {
      await page.getByLabel("PIN da turma").fill(`00000${i}`);
      const resposta = page.waitForResponse("**/api/urna/iniciar");
      await botao(page, "Iniciar votação").click();
      await resposta;
      await botao(page, "Iniciar votação").waitFor();
      if (i === 0) assert.match(await alerta(page), /PIN incorreto/);
    }
    await page.getByText(/Muitas tentativas erradas\. Espere \d+ segundos/).waitFor();
    assert.ok(await page.getByRole("dialog").isVisible());
  });

  await t.test("trocar o PIN no meio da votação pede o novo na urna", async () => {
    for (let i = 1; i <= 19; i++) await criarTurma(`Lista ${i}`);
    const turma = await criarTurma("Última da lista");
    const urna = await pagina();
    await liberar(urna, turma);

    await admin.goto("/admin/turmas");
    const trocar = botao(admin, "Trocar PIN de Última da lista");
    admin.once("dialog", dialog => dialog.dismiss());
    await trocar.click();
    assert.equal(await admin.getByRole("dialog").count(), 0);
    admin.once("dialog", dialog => dialog.accept());
    await trocar.click();
    const pin = await admin.getByRole("textbox", { name: "PIN da urna" }).inputValue();
    assert.match(pin, /^\d{6}$/);
    assert.ok(await admin.getByRole("textbox", { name: "PIN da urna" }).evaluate(e => {
      const { top, bottom } = e.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    }));
    await semFalhasDeAcessibilidade(admin, "PIN novo");
    await botao(admin, "Copiar PIN").click();
    await admin.getByText("PIN copiado.").waitFor();
    await botao(admin, "Fechar").click();

    await urna.getByRole("radio", { name: "Chapa 1" }).check();
    await botao(urna, "Confirmar voto").click();
    await titulo(urna, "Chame o mesário");
    assert.match(await alerta(urna), /O PIN desta turma mudou\. O voto não foi registrado/);
    assert.equal(await votosDe(turma), 0);
    await urna.reload();
    await titulo(urna, "Chame o mesário");
    await semFalhasDeAcessibilidade(urna, "urna esperando o PIN");
    await botao(urna, "Mesário").click();
    await urna.getByLabel("PIN da turma").fill(pin);
    await botao(urna, "Retomar votação").click();
    await titulo(urna, "Escolha uma chapa");
  });

  await t.test("cada falha tem o seu aviso", async () => {
    const turma = await criarTurma("Falhas");
    const page = await pagina();
    const simular = (path, resposta, times = 1) => page.route(`**/api${path}`, route =>
      resposta ? route.fulfill(resposta) : route.abort(), { times });
    const html502 = { status: 502, contentType: "text/html", body: "<h1>502 Bad Gateway</h1>" };
    const json = (status, error) => ({ status, json: { error } });

    // Voto sem resposta: a tela não promete nem que entrou, nem que não entrou
    await liberar(page, turma);
    await page.getByRole("radio", { name: "Chapa 1" }).check();
    await simular("/urna/votar");
    await botao(page, "Confirmar voto").click();
    assert.match(await alerta(page), /Chame o mesário antes de tentar de novo/);
    await botao(page, "Mesário").click();
    await page.getByLabel("PIN da turma").fill(turma.pin);
    await botao(page, "Sair da votação").click();
    await titulo(page, "Urna");

    // Aluno
    await page.goto("/aluno/login");
    await page.getByLabel("Turma", { exact: true }).selectOption(String(turma.id));
    await page.getByLabel("Senha da turma").fill("errada");
    await botao(page, "Entrar").click();
    assert.equal(await alerta(page), "Senha incorreta.");
    await page.getByLabel("Senha da turma").fill("consulta-teste");
    for (const [resposta, texto] of [[undefined, /Sem conexão/], [html502, /servidor não conseguiu/]]) {
      await simular("/aluno/entrar", resposta);
      await botao(page, "Entrar").click();
      await page.getByText(texto).waitFor();
    }
    await botao(page, "Entrar").click();
    await titulo(page, "Falhas");
    await simular("/aluno/minha-turma");
    await botao(page, "Atualizar").click();
    assert.match(await alerta(page), /Sem conexão/);
    await titulo(page, "Falhas");
    await simular("/aluno/minha-turma", json(401, "UNAUTHENTICATED"));
    await botao(page, "Atualizar").click();
    await page.getByText("Sua sessão venceu").waitFor();
    await titulo(page, "Área do aluno");

    // Administração
    await entrarComoAdmin(page, senha);
    await page.getByLabel("Nome da turma").fill("Incompleta");
    await page.getByLabel("Senha dos alunos").fill("consulta-teste");
    await page.getByLabel("Nome da chapa").fill("Chapa sozinha");
    await botao(page, "Criar turma e gerar PIN").click();
    assert.equal(await alerta(page), "Falta preencher na Chapa 1: representante, vice.");
    // Em desenvolvimento, o React carrega a lista duas vezes ao abrir
    await simular("/admin/turmas", html502, 2);
    await page.reload();
    assert.match(await alerta(page), /servidor não conseguiu/);
    assert.equal(await page.getByText("Nenhuma turma cadastrada").count(), 0);

    await page.goto("/admin/branding");
    await page.getByLabel("Escolher imagem").setInputFiles({
      name: "grande.png", mimeType: "image/png", buffer: Buffer.alloc(3 * 1024 * 1024 + 1)
    });
    assert.match(await alerta(page), /passa de 3 MB/);

    await page.goto("/admin/zerar");
    page.on("dialog", dialog => dialog.accept());
    await page.getByLabel("Digite ZERAR ELEICAO").fill("ZERAR ELEICAO");
    await page.getByLabel("PIN administrativo").fill("0000");
    await page.getByLabel("Sua senha de administração").fill("errada");
    await botao(page, "Zerar eleição").click();
    assert.match(await alerta(page), /ainda não foi definido/);
    for (const [codigo, texto] of [["RESET_PIN_INVALID", /PIN administrativo incorreto/], ["PASSWORD_INVALID", /Senha incorreta/]]) {
      await simular("/admin/zerar", json(401, codigo));
      await botao(page, "Zerar eleição").click();
      await page.getByText(texto).waitFor();
    }

    await simular("/admin/apuracao", json(401, "UNAUTHENTICATED"));
    await page.goto("/admin/apuracao");
    await titulo(page, "Login administrativo");
    await page.getByText("Sua sessão venceu. Entre de novo.").waitFor();
  });

  await t.test("quem já entrou vai direto para Turmas, e voltar à urna não desloga", async () => {
    const page = await pagina();
    await entrarComoAdmin(page, senha);
    await page.getByRole("link", { name: "Urna" }).click();
    await titulo(page, "Urna");
    await page.getByRole("link", { name: "Admin" }).click();
    await titulo(page, "Turmas");
  });

  await t.test("todas as telas cabem na largura e passam no axe", async () => {
    const turma = await criarTurma("Larguras");
    for (const width of [360, 390, 1440]) {
      const page = await pagina({ viewport: { width, height: 740 } });
      async function conferir(tela) {
        await semFalhasDeAcessibilidade(page, `${tela} em ${width} px`);
        await semRolagemLateral(page, `${tela} em ${width} px`);
        // O rodapé fica depois do conteúdo, sem cobrir nada
        const sobra = await page.evaluate(() => {
          const pe = document.querySelector(".footer").getBoundingClientRect();
          return { depois: pe.top - document.querySelector("main").getBoundingClientRect().bottom, fim: pe.bottom - innerHeight };
        });
        assert.ok(sobra.depois >= -1 && sobra.fim >= -1, `${tela} em ${width} px: ${JSON.stringify(sobra)}`);
      }
      await page.goto("/urna");
      await page.getByLabel("Turma").selectOption(String(turma.id));
      await conferir("urna");
      await page.goto("/aluno/login");
      await conferir("entrada do aluno");
      await page.getByLabel("Turma", { exact: true }).selectOption(String(turma.id));
      await page.getByLabel("Senha da turma").fill("consulta-teste");
      await botao(page, "Entrar").click();
      await titulo(page, "Larguras");
      await conferir("painel do aluno");
      await page.goto("/admin/login");
      await conferir("login da administração");
      await entrarComoAdmin(page, senha);
      for (const [path, nome] of [["turmas", "Turmas"], ["apuracao", "Apuração"], ["branding", "Logo"], ["zerar", "Zerar eleição"]]) {
        await page.goto(`/admin/${path}`);
        await titulo(page, nome);
        await conferir(nome);
      }
      await page.close();
    }
  });
});
