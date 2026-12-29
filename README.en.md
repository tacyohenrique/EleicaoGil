# EleicaoGil

[Português](README.md) · **English**

School elections for class representatives and deputies. Administrators register candidate lists, generate polling officer PINs and export results as PDFs. Students vote in person and see their class results once voting closes.

## Local development

Use Node.js 22 and npm in two terminals.

**Server**

```bash
cd server
npm ci
```

Copy `.env.example` to `.env` inside `server` and set local values:

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET` | Session signing secret, at least 32 bytes |
| `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD` | First administrator on an empty database |
| `ADMIN_RESET_PIN` | Dedicated PIN required to reset votes |
| `VOTE_COOLDOWN_SECONDS` | Per-class interval in whole seconds. Default 10, zero disables it. Invalid or negative values use the default |
| `DATABASE_PATH`, `UPLOADS_PATH` | Local database and upload paths |
| `HOST`, `CORS_ORIGIN` | API bind address and allowed browser origin |

Generate a secret locally and start the server:

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm run dev
```

Run `npm run seed` in `server/` on an empty test database before starting the API. Save the PINs and student passwords printed once. Use the configured initial credentials for admin login. In the ballot, choose Turma 01 and enter the PIN in the polling officer panel. In the student panel, choose Turma 12 and enter its password to see the completed election.

The server creates the database if missing. Changing initial administrator variables does not reset an existing password. Use a separate database for tests. Optional `npm run seed` creates fictional classes when none exist and prints PINs once.

**Frontend**

```bash
cd web
npm ci
npm run dev
```

Vite proxies `/api` and `/uploads`. Open the [ballot](http://localhost:5173/urna), [student panel](http://localhost:5173/aluno/login) or [admin login](http://localhost:5173/admin/login).

### Check connectivity

```bash
curl -i http://localhost:3001/health
curl -i http://localhost:5173/api/health
curl -i http://localhost:3001/public/turmas
curl -i http://localhost:5173/api/public/turmas
```

Expect HTTP 200 from all four requests. The first two return `{"ok":true}`, and the others return the same class list, empty on a fresh database. Vite strips `/api` and keeps `/uploads` intact.

## Docker

Set `JWT_SECRET` and `ADMIN_RESET_PIN` in a private root `.env`. For a fresh database also set `INITIAL_ADMIN_USERNAME` and `INITIAL_ADMIN_PASSWORD`.

```bash
docker compose up --build
```

Open `http://localhost:8080`. Back up the SQLite and uploads volume before upgrades or resets.

## Voting

1. Create a class and candidate lists. Share the results password with students and the opening PIN only with the polling officer.
2. The officer opens voting. Each student selects a list and confirms. The server enforces the interval per class.
3. The officer closes voting with the PIN. Students can then see results and administrators can export PDFs. Zero votes display **Sem votos** even for a single list. A tie requires at least two leading lists with at least one vote each.
4. Editing class details preserves votes. Candidate lists with votes are locked.
5. Resetting votes is destructive and requires confirmation, account password and the configured admin PIN.

## Resume voting

After a refresh or **Reiniciar sessão**, select the open class, open **Painel do mesário**, enter the PIN and select **Retomar votação**. Votes and the cooldown persist. To restart a closed election use **Reabrir votação** and **Iniciar votação**.

## Build and checks

Run `npm ci` and `npm run build` in both directories. Run `npm run test:proxy` in `web` and `npm run test:smoke` in `server` for HTTP tests with synthetic data and in-memory SQLite.

Keep secrets, databases, volumes and uploads out of Git. For supervised use outside the local network, configure HTTPS, backups and student data access controls.

[CI](https://github.com/tacyohenrique/EleicaoGil/actions/workflows/ci.yml) runs these checks on PRs and pushes to main and on demand. Check Compose locally without starting services:

```bash
JWT_SECRET="$(openssl rand -hex 32)" ADMIN_RESET_PIN="$(openssl rand -hex 8)" docker compose config --quiet
```

### Browser test

Run at the root with Node.js 22:

```bash
(cd server && npm ci && npm run build)
cd web
npm ci
npx playwright install --only-shell chromium
npm run test:e2e
```

On Linux, use `npx playwright install --with-deps --only-shell chromium` if libraries are missing. Rebuild the server after API changes.

Three Chromium sessions cover creating a class with two lists, voting, resuming after refresh, checking results after closing and downloading both PDFs. Local services use temporary ports, in-memory SQLite, fictional credentials and temporary uploads. The test removes its data and stops services.

[Public Trello board](https://trello.com/b/FvwmJyCc)
