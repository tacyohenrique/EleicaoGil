# EleicaoGil

[![CI](https://github.com/tacyohenrique/EleicaoGil/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tacyohenrique/EleicaoGil/actions/workflows/ci.yml)
**Português** · [English](README.en.md)

Aplicação de votação escolar para eleger representantes e vices por turma. O painel administrativo cadastra as chapas, gera PINs de mesário e exporta a apuração em PDF. A urna registra votos presenciais. O painel do aluno mostra o resultado da própria turma depois do encerramento.

| Urna | Voto registrado |
| --- | --- |
| ![Três chapas na tela, com a Chapa Sol selecionada e o botão Confirmar voto](docs/telas/urna.png) | ![Aviso de voto registrado e o tempo até a próxima pessoa](docs/telas/voto-registrado.png) |

| Aluno | Administração |
| --- | --- |
| ![Resultado final da turma, com os votos de cada chapa](docs/telas/aluno.png) | ![Formulário para criar uma turma e suas chapas](docs/telas/administracao.png) |

Os nomes nas telas são inventados.

## Desenvolvimento local

Use Node.js 22 e npm. Abra dois terminais.

**Servidor**

```bash
cd server
npm ci
```

Copie `.env.example` para `.env` dentro de `server` e preencha apenas na sua máquina:

| Variável | Uso |
| --- | --- |
| `JWT_SECRET` | Segredo usado para assinar as sessões. Use 32 bytes ou mais. |
| `INITIAL_ADMIN_USERNAME` e `INITIAL_ADMIN_PASSWORD` | Credenciais próprias para criar o primeiro administrador num banco vazio. |
| `ADMIN_RESET_PIN` | PIN exclusivo para autorizar a operação de zerar votos. Sem configuração a operação fica indisponível. |
| `VOTE_COOLDOWN_SECONDS` | Intervalo por turma em segundos inteiros. O padrão é 10. Zero desativa a espera. Valores negativos ou inválidos usam o padrão. |
| `DATABASE_PATH` e `UPLOADS_PATH` | Caminhos locais do banco e dos uploads. |
| `PROXIES_CONFIAVEIS` | Quantos proxies ficam na frente da API. Com ele, o limite de tentativas vale para cada aparelho. O Compose já usa 1, por causa do nginx. Sem proxy, deixe 0. |
| `HOST` e `CORS_ORIGIN` | Endereço de escuta da API e origem permitida para chamadas diretas do navegador. |

Para gerar um segredo com o Node, rode localmente:

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run dev
```

Em um banco de teste vazio, execute `npm run seed` em `server/` antes de iniciar a API. Anote os PINs e as senhas de consulta exibidos uma única vez. No login de administrador, use as credenciais iniciais configuradas no ambiente. Na urna, escolha a Turma 01 e use o PIN no painel do mesário. No painel do aluno, selecione a Turma 12 e use sua senha para consultar a votação já encerrada.

O servidor cria o banco configurado se ele ainda não existir. Em um banco já inicializado, mudar as variáveis do administrador inicial não troca a senha existente. Use um banco separado para demonstrações e testes. O seed opcional, `npm run seed`, cria turmas fictícias em um banco vazio de turmas e exibe os PINs uma vez no terminal.

**Frontend**

```bash
cd web
npm ci
npm run dev
```

O Vite encaminha `/api` e `/uploads` ao servidor local. Acesse [a urna](http://localhost:5173/urna), [o painel do aluno](http://localhost:5173/aluno/login) ou [o login do admin](http://localhost:5173/admin/login).

### Conferir a conexão local

Com os dois serviços em execução e as portas padrão, rode em outro terminal:

```bash
curl -i http://localhost:3001/health
curl -i http://localhost:5173/api/health
curl -i http://localhost:3001/public/turmas
curl -i http://localhost:5173/api/public/turmas
```

As quatro consultas devem retornar HTTP 200. As duas primeiras retornam `{"ok":true}`. As duas últimas mostram a mesma lista de turmas, que será `[]` em um banco vazio. O Vite remove o prefixo `/api` antes de encaminhar a chamada ao Express e mantém o caminho de `/uploads` intacto.

## Docker

Na raiz, configure um `.env` privado com `JWT_SECRET`, `ADMIN_RESET_PIN` e, ao subir um banco vazio, `INITIAL_ADMIN_USERNAME` e `INITIAL_ADMIN_PASSWORD`. Em seguida:

```bash
docker compose up --build
```

Acesse `http://localhost:8080`. Os outros aparelhos da rede usam a mesma porta, com o endereço deste computador. A API só atende direto no próprio computador, na 3001. O Compose cria um volume local para o SQLite e os uploads. Faça backup desse volume antes de atualizar o ambiente ou zerar uma eleição.

## Fluxo da votação

1. O administrador cria a turma, cadastra as chapas e compartilha a senha de consulta com os alunos. O PIN de abertura é entregue somente ao mesário.
2. O mesário libera a turma na urna com o PIN. A partir daí, o aparelho mostra só as chapas e o botão de confirmar, em tela cheia. Cada eleitor escolhe uma chapa e confirma. O servidor aplica um intervalo entre votos por turma.
3. O mesário encerra a votação com o PIN. A consulta dos alunos mostra a apuração da turma encerrada. O administrador também pode exportar PDFs.
   Se nenhuma chapa recebeu votos, os painéis e os PDFs mostram **Sem votos**, mesmo com uma única chapa. Só há empate quando duas ou mais chapas dividem a liderança com pelo menos um voto cada.
4. Alterar informações da turma preserva o vínculo dos votos já registrados. Para evitar mudanças no resultado, o servidor bloqueia a alteração de chapas que já receberam votação.
5. Zerar é uma operação administrativa destrutiva. Ela exige confirmação, senha da conta e PIN administrativo configurado.

## Retomar a votação

Recarregar a página não tira a urna da votação. Para sair ou trocar de turma, use o botão **Mesário**, digite o PIN e escolha **Sair da votação**. Para voltar, abra o **Painel do mesário**, digite o PIN e escolha **Retomar votação**. Os votos e o intervalo desde o último voto são preservados. Uma turma encerrada só pode voltar a votar após **Reabrir votação** e **Iniciar votação**.

O PIN aparece uma vez só, quando a turma é criada ou quando a administração usa **Trocar PIN**. Trocar o PIN no meio da votação faz a urna aberta pedir o novo.

Se a conexão cair na hora de confirmar, a urna não tem como saber se o voto entrou. Antes de tentar de novo, o mesário confere o total com a administração.

O navegador não consegue bloquear tudo: a pessoa ainda pode fechar a aba. Para prender o aparelho de verdade, use o modo quiosque ou a fixação de tela do sistema.

## Build e verificação

Em `server` e `web`, rode `npm ci` seguido de `npm run build`. Em `web`, rode `npm run test:proxy` para conferir as regras do Vite. No servidor, `npm run test:smoke` testa o fluxo HTTP, os limites de tentativas e a troca de PIN com dados fictícios e um SQLite em memória.

Guarde arquivos `.env`, bancos SQLite, volumes e uploads fora do Git. O sistema foi pensado para uma eleição escolar acompanhada por um mesário. Para usar fora da rede local, configure HTTPS, faça backups e revise a política de acesso a dados dos alunos.

O [CI](https://github.com/tacyohenrique/EleicaoGil/actions/workflows/ci.yml) repete essas verificações em paralelo nos PRs para `main`, nos pushes para `main` e por acionamento manual. Para reproduzir a etapa do Compose na raiz, sem iniciar serviços, rode:

```bash
JWT_SECRET="$(openssl rand -hex 32)" ADMIN_RESET_PIN="$(openssl rand -hex 8)" docker compose config --quiet
```

### Testar a eleição no navegador

Na raiz do projeto, com Node.js 22, execute:

```bash
(cd server && npm ci && npm run build)
cd web
npm ci
npx playwright install --only-shell chromium
npm run test:e2e
```

Em Linux sem as bibliotecas do navegador, use `npx playwright install --with-deps --only-shell chromium` na etapa de instalação. Depois de mudar a API, rode o build do servidor novamente antes de repetir o teste. Para usar um Chromium já instalado, informe o caminho em `CHROMIUM_PATH`.

O `eleicao.test.mjs` usa três sessões independentes do Chromium. O administrador cria uma turma com duas chapas. O mesário abre a urna, registra um voto, sai e retoma a votação. O aluno só vê o resultado após o encerramento. Por fim, o administrador baixa o PDF geral e o da turma.

O `telas.test.mjs` confere a votação só com o teclado, a urna presa com dez chapas, a troca de PIN no meio da votação, o aviso de cada falha e a leitura por leitor de tela com o axe, em celular e computador.

A API e o Vite escutam apenas no computador local, em portas temporárias. O teste cria um banco SQLite em memória, credenciais fictícias e uma pasta temporária de uploads. Ao terminar, fecha os serviços e descarta os dados.

## Quem fez

[Tacyo Henrique](https://github.com/tacyohenrique) e [Erick Gustavo](https://github.com/erickgustavo2025).
[Trello público](https://trello.com/b/FvwmJyCc)
