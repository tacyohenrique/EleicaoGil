import { asyncRoute } from "../utils/asyncRoute.js";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { marcaDoPin, verifyPin } from "../utils/pin.js";
import { conferirComLimite, responderEspera } from "../utils/rateLimit.js";
import { signUrnaToken, verifyToken, type UrnaTokenPayload } from "../auth/jwt.js";
import { nowIso } from "../utils/time.js";

export const urnaRouter = Router();

const max = Number(process.env.PIN_RATE_LIMIT_MAX || 5);
const windowSeconds = Number(process.env.PIN_RATE_LIMIT_WINDOW_SECONDS || 60);
const intervalo = Number(process.env.VOTE_COOLDOWN_SECONDS?.trim() || 10);
const cooldownSeconds = Number.isSafeInteger(intervalo) && intervalo >= 0 ? intervalo : 10;

function segundosRestantes(ultimoVoto: number | null, agora: number) {
  if (!ultimoVoto) return 0;
  const decorrido = Math.max(0, agora - ultimoVoto);
  return Math.max(0, cooldownSeconds - Math.floor(decorrido / 1000));
}

function registrarAcao(turmaId: number, acao: string) {
  const { total } = db.prepare("SELECT COUNT(*) AS total FROM votos WHERE turma_id=?").get(turmaId) as { total: number };
  db.prepare("INSERT INTO auditoria (acao, detalhes, created_at) VALUES (?,?,?)")
    .run(acao, `turmaId=${turmaId};totalVotos=${total}`, nowIso());
}

type TurmaDaUrna = { id: number; status: string; pin_hash: string; last_vote_at: number | null };

/** Confere o PIN enviado pelo mesário. Quando não vale, já responde e devolve null. */
async function conferirMesario(req: Request, res: Response): Promise<TurmaDaUrna | null> {
  const schema = z.object({ turmaId: z.number().int().positive(), pin: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "INVALID_BODY" });
    return null;
  }

  const { turmaId, pin } = parsed.data;
  const buscar = () => db.prepare("SELECT id, status, pin_hash, last_vote_at FROM turmas WHERE id = ?")
    .get(turmaId) as TurmaDaUrna | undefined;
  const turma = buscar();
  if (!turma) {
    res.status(404).json({ error: "NOT_FOUND" });
    return null;
  }

  const { ok, esperarSegundos } = await conferirComLimite(`pin:${req.ip || ""}:${turmaId}`, max, windowSeconds, () =>
    verifyPin(pin, turma.pin_hash)
  );
  if (esperarSegundos) {
    responderEspera(res, esperarSegundos);
    return null;
  }
  // A turma pode ter mudado enquanto o PIN era conferido
  const atual = buscar();
  if (!ok || atual?.pin_hash !== turma.pin_hash) {
    registrarAcao(turmaId, "URNA_PIN_INVALIDO");
    res.status(401).json({ error: "INVALID_PIN" });
    return null;
  }
  return atual;
}

urnaRouter.post("/iniciar", asyncRoute(async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  if (turma.status === "ENCERRADA") return res.status(409).json({ error: "TURMA_ENCERRADA" });

  db.transaction(() => {
    if (turma.status === "NAO_INICIADA") {
      db.prepare("UPDATE turmas SET status = 'ABERTA' WHERE id = ?").run(turma.id);
    }
    registrarAcao(turma.id, turma.status === "NAO_INICIADA" ? "URNA_ABRIR" : "URNA_RETOMAR");
  }).immediate();

  const token = signUrnaToken({ type: "urna", turmaId: turma.id, pin: marcaDoPin(turma.pin_hash) });
  return res.json({
    token,
    turmaId: turma.id,
    cooldownSeconds,
    remainingSeconds: segundosRestantes(turma.last_vote_at, Date.now())
  });
}));

function lerTokenDaUrna(req: Request): UrnaTokenPayload | null {
  const auth = req.header("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.substring(7) : "";
  if (!token) return null;
  try {
    const payload = verifyToken<UrnaTokenPayload>(token);
    if (payload.type !== "urna") return null;
    return payload;
  } catch {
    return null;
  }
}

urnaRouter.post("/votar", (req, res) => {
  const sessao = lerTokenDaUrna(req);
  if (!sessao) return res.status(401).json({ error: "UNAUTHENTICATED" });
  const { turmaId } = sessao;

  const schema = z.object({ chapaId: z.number().int().positive(), codigo: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { chapaId, codigo } = parsed.data;
  const registrar = db.transaction(() => {
    const turma = db.prepare("SELECT status, pin_hash, last_vote_at FROM turmas WHERE id = ?").get(turmaId) as
      { status: string; pin_hash: string; last_vote_at: number | null } | undefined;
    if (!turma) return { status: 404, error: "NOT_FOUND" };
    if (sessao.pin !== marcaDoPin(turma.pin_hash)) return { status: 401, error: "PIN_TROCADO" };
    const existente = db.prepare("SELECT chapa_id FROM votos WHERE turma_id = ? AND codigo = ?")
      .get(turmaId, codigo) as { chapa_id: number } | undefined;
    const now = Date.now();
    const remainingSeconds = segundosRestantes(turma.last_vote_at, now);
    if (existente) {
      if (existente.chapa_id !== chapaId) return { status: 409, error: "CODIGO_EM_USO" };
      return { status: 200, remainingSeconds };
    }
    if (turma.status === "ENCERRADA") return { status: 409, error: "TURMA_ENCERRADA" };
    if (turma.status !== "ABERTA") return { status: 409, error: "TURMA_NAO_ABERTA" };
    if (remainingSeconds > 0) return { status: 429, error: "COOLDOWN", remainingSeconds, cooldownSeconds };
    const chapa = db.prepare("SELECT id FROM chapas WHERE id = ? AND turma_id = ?").get(chapaId, turmaId);
    if (!chapa) return { status: 400, error: "INVALID_CHAPA" };
    db.prepare("INSERT INTO votos (turma_id, chapa_id, created_at, codigo) VALUES (?,?,?,?)")
      .run(turmaId, chapaId, nowIso(), codigo);
    db.prepare("UPDATE turmas SET last_vote_at = ? WHERE id = ?").run(now, turmaId);
    return { status: 200, remainingSeconds: cooldownSeconds };
  });
  const { status, ...result } = registrar.immediate();
  if (status !== 200) return res.status(status).json(result);
  return res.json({ ok: true, cooldownSeconds, remainingSeconds: result.remainingSeconds });
});

urnaRouter.post("/encerrar", asyncRoute(async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  const mudou = db.transaction(() => {
    const result = db.prepare("UPDATE turmas SET status = 'ENCERRADA', last_vote_at = NULL WHERE id = ? AND status = 'ABERTA' AND pin_hash = ?").run(turma.id, turma.pin_hash);
    if (result.changes) registrarAcao(turma.id, "URNA_ENCERRAR");
    return result.changes;
  }).immediate();
  if (!mudou) return res.status(409).json({ error: "ESTADO_INVALIDO" });
  return res.json({ ok: true });
}));

// Reabre uma turma encerrada (sem zerar votos). Protegido por PIN.
// Útil quando o encerramento foi feito por engano.
urnaRouter.post("/reabrir", asyncRoute(async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  // Reabre SEM liberar imediatamente.
  // Motivo: no front o mesário precisa clicar em "Iniciar votação" para gerar um novo URNA_TOKEN.
  // Se colocarmos como ABERTA aqui, o front entende que já está em andamento e desabilita o botão.
  const mudou = db.transaction(() => {
    const result = db.prepare("UPDATE turmas SET status = 'NAO_INICIADA', last_vote_at = NULL WHERE id = ? AND status = 'ENCERRADA' AND pin_hash = ?").run(turma.id, turma.pin_hash);
    if (result.changes) registrarAcao(turma.id, "URNA_REABRIR");
    return result.changes;
  }).immediate();
  if (!mudou) return res.status(409).json({ error: "ESTADO_INVALIDO" });
  return res.json({ ok: true });
}));

// Confere o PIN para o mesário sair da tela de votação. Não muda os votos.
urnaRouter.post("/reiniciar", asyncRoute(async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  return res.json({ ok: true });
}));
