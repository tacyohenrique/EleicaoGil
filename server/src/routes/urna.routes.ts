import { asyncRoute } from "../utils/asyncRoute.js";
import { Router, type Response } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { verifyPin } from "../utils/pin.js";
import { checkRateLimit } from "../utils/rateLimit.js";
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

function permitirTentativaPin(ip: string, turmaId: number, res: Response) {
  const limit = checkRateLimit(`pin:${ip}:${turmaId}`, max, windowSeconds);
  if (limit.ok) return true;
  const retryAfterSeconds = Math.max(0, Math.ceil((limit.resetAt - Date.now()) / 1000));
  res.set("Retry-After", String(retryAfterSeconds));
  res.status(429).json({ error: "TOO_MANY_ATTEMPTS", retryAfterSeconds });
  return false;
}

urnaRouter.post("/iniciar", asyncRoute(async (req, res) => {
  const schema = z.object({ turmaId: z.number().int().positive(), pin: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { turmaId, pin } = parsed.data;
  if (!permitirTentativaPin(req.ip || "", turmaId, res)) return;

  const turma = db.prepare("SELECT id, status, pin_hash FROM turmas WHERE id = ?").get(turmaId) as any;
  if (!turma) return res.status(404).json({ error: "NOT_FOUND" });
  if (turma.status === "ENCERRADA") return res.status(409).json({ error: "TURMA_ENCERRADA" });

  const ok = await verifyPin(pin, turma.pin_hash);
  if (!ok) {
    registrarAcao(turmaId, "URNA_PIN_INVALIDO");
    return res.status(401).json({ error: "INVALID_PIN" });
  }

  const atual = db.prepare("SELECT status, pin_hash FROM turmas WHERE id=?").get(turmaId) as typeof turma;
  if (!atual || atual.pin_hash !== turma.pin_hash) return res.status(401).json({ error: "INVALID_PIN" });
  if (atual.status === "ENCERRADA") return res.status(409).json({ error: "TURMA_ENCERRADA" });
  db.transaction(() => {
    if (atual.status === "NAO_INICIADA") {
      db.prepare("UPDATE turmas SET status = 'ABERTA' WHERE id = ?").run(turmaId);
    }
    registrarAcao(turmaId, atual.status === "NAO_INICIADA" ? "URNA_ABRIR" : "URNA_RETOMAR");
  }).immediate();

  const token = signUrnaToken({ type: "urna", turmaId });
  const { last_vote_at } = db.prepare("SELECT last_vote_at FROM turmas WHERE id = ?")
    .get(turmaId) as { last_vote_at: number | null };
  return res.json({ token, turmaId, cooldownSeconds, remainingSeconds: segundosRestantes(last_vote_at, Date.now()) });
}));

function getTurmaIdFromUrnaToken(req: any): number | null {
  const auth = req.header("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.substring(7) : "";
  if (!token) return null;
  try {
    const payload = verifyToken<UrnaTokenPayload>(token);
    if (payload.type !== "urna") return null;
    return payload.turmaId;
  } catch {
    return null;
  }
}

urnaRouter.post("/votar", (req, res) => {
  const turmaId = getTurmaIdFromUrnaToken(req);
  if (!turmaId) return res.status(401).json({ error: "UNAUTHENTICATED" });

  const schema = z.object({ chapaId: z.number().int().positive(), codigo: z.string().uuid() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { chapaId, codigo } = parsed.data;
  const registrar = db.transaction(() => {
    const turma = db.prepare("SELECT status, last_vote_at FROM turmas WHERE id = ?").get(turmaId) as
      { status: string; last_vote_at: number | null } | undefined;
    if (!turma) return { status: 404, error: "NOT_FOUND" };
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
  const schema = z.object({ turmaId: z.number().int().positive(), pin: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });
  const { turmaId, pin } = parsed.data;
  if (!permitirTentativaPin(req.ip || "", turmaId, res)) return;

  const turma = db.prepare("SELECT id, status, pin_hash FROM turmas WHERE id = ?").get(turmaId) as any;
  if (!turma) return res.status(404).json({ error: "NOT_FOUND" });

  const ok = await verifyPin(pin, turma.pin_hash);
  if (!ok) {
    registrarAcao(turmaId, "URNA_PIN_INVALIDO");
    return res.status(401).json({ error: "INVALID_PIN" });
  }

  const mudou = db.transaction(() => {
    const result = db.prepare("UPDATE turmas SET status = 'ENCERRADA', last_vote_at = NULL WHERE id = ? AND status = 'ABERTA' AND pin_hash = ?").run(turmaId, turma.pin_hash);
    if (result.changes) registrarAcao(turmaId, "URNA_ENCERRAR");
    return result.changes;
  }).immediate();
  if (!mudou) return res.status(409).json({ error: "ESTADO_INVALIDO" });
  return res.json({ ok: true });
}));

// Reabre uma turma encerrada (sem zerar votos). Protegido por PIN.
// Útil quando o encerramento foi feito por engano.
urnaRouter.post("/reabrir", asyncRoute(async (req, res) => {
  const schema = z.object({ turmaId: z.number().int().positive(), pin: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });
  const { turmaId, pin } = parsed.data;
  if (!permitirTentativaPin(req.ip || "", turmaId, res)) return;

  const turma = db.prepare("SELECT id, status, pin_hash FROM turmas WHERE id = ?").get(turmaId) as any;
  if (!turma) return res.status(404).json({ error: "NOT_FOUND" });

  const ok = await verifyPin(pin, turma.pin_hash);
  if (!ok) {
    registrarAcao(turmaId, "URNA_PIN_INVALIDO");
    return res.status(401).json({ error: "INVALID_PIN" });
  }

  // Reabre SEM liberar imediatamente.
  // Motivo: no front o mesário precisa clicar em "Iniciar votação" para gerar um novo URNA_TOKEN.
  // Se colocarmos como ABERTA aqui, o front entende que já está em andamento e desabilita o botão.
  const mudou = db.transaction(() => {
    const result = db.prepare("UPDATE turmas SET status = 'NAO_INICIADA', last_vote_at = NULL WHERE id = ? AND status = 'ENCERRADA' AND pin_hash = ?").run(turmaId, turma.pin_hash);
    if (result.changes) registrarAcao(turmaId, "URNA_REABRIR");
    return result.changes;
  }).immediate();
  if (!mudou) return res.status(409).json({ error: "ESTADO_INVALIDO" });
  return res.json({ ok: true });
}));

urnaRouter.post("/reiniciar", asyncRoute(async (req, res) => {
  const schema = z.object({ turmaId: z.number().int().positive(), pin: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });
  const { turmaId, pin } = parsed.data;
  if (!permitirTentativaPin(req.ip || "", turmaId, res)) return;

  const turma = db.prepare("SELECT id, pin_hash FROM turmas WHERE id = ?").get(turmaId) as any;
  if (!turma) return res.status(404).json({ error: "NOT_FOUND" });

  const ok = await verifyPin(pin, turma.pin_hash);
  if (!ok) {
    registrarAcao(turmaId, "URNA_PIN_INVALIDO");
    return res.status(401).json({ error: "INVALID_PIN" });
  }

  // não zera votos, apenas sinaliza para UI
  return res.json({ ok: true });
}));
