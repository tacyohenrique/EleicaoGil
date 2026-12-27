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
    res.status(401).json({ error: "INVALID_PIN" });
    return null;
  }
  return atual;
}

urnaRouter.post("/iniciar", async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  if (turma.status === "ENCERRADA") return res.status(409).json({ error: "TURMA_ENCERRADA" });

  // Se ainda não iniciada, marca como aberta
  if (turma.status === "NAO_INICIADA") {
    db.prepare("UPDATE turmas SET status = 'ABERTA' WHERE id = ?").run(turma.id);
  }

  const token = signUrnaToken({ type: "urna", turmaId: turma.id, pin: marcaDoPin(turma.pin_hash) });
  return res.json({
    token,
    turmaId: turma.id,
    cooldownSeconds,
    remainingSeconds: segundosRestantes(turma.last_vote_at, Date.now())
  });
});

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

  const schema = z.object({ chapaId: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const turma = db.prepare("SELECT id, status, pin_hash, last_vote_at FROM turmas WHERE id = ?")
    .get(turmaId) as TurmaDaUrna | undefined;
  if (!turma) return res.status(404).json({ error: "NOT_FOUND" });
  if (sessao.pin !== marcaDoPin(turma.pin_hash)) return res.status(401).json({ error: "PIN_TROCADO" });
  if (turma.status === "ENCERRADA") return res.status(409).json({ error: "TURMA_ENCERRADA" });
  if (turma.status !== "ABERTA") return res.status(409).json({ error: "TURMA_NAO_ABERTA" });

  const now = Date.now();
  const remainingSeconds = segundosRestantes(turma.last_vote_at, now);
  if (remainingSeconds > 0) {
    return res.status(429).json({ error: "COOLDOWN", remainingSeconds, cooldownSeconds });
  }

  const { chapaId } = parsed.data;
  const chapa = db.prepare("SELECT id, turma_id FROM chapas WHERE id = ?").get(chapaId) as any;
  if (!chapa || chapa.turma_id !== turmaId) return res.status(400).json({ error: "INVALID_CHAPA" });

  const tx = db.transaction(() => {
    db.prepare("INSERT INTO votos (turma_id, chapa_id, created_at) VALUES (?,?,?)").run(turmaId, chapaId, nowIso());
    db.prepare("UPDATE turmas SET last_vote_at = ? WHERE id = ?").run(now, turmaId);
  });
  tx();

  return res.json({ ok: true, cooldownSeconds });
});

urnaRouter.post("/encerrar", async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  db.prepare("UPDATE turmas SET status = 'ENCERRADA' WHERE id = ?").run(turma.id);
  return res.json({ ok: true });
});

// Reabre uma turma encerrada (sem zerar votos). Protegido por PIN.
// Útil quando o encerramento foi feito por engano.
urnaRouter.post("/reabrir", async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  // Reabre SEM liberar imediatamente.
  // Motivo: no front o mesário precisa clicar em "Iniciar votação" para gerar um novo URNA_TOKEN.
  // Se colocarmos como ABERTA aqui, o front entende que já está em andamento e desabilita o botão.
  db.prepare("UPDATE turmas SET status = 'NAO_INICIADA', last_vote_at = NULL WHERE id = ?").run(turma.id);
  return res.json({ ok: true });
});

// Confere o PIN para o mesário sair da tela de votação. Não muda os votos.
urnaRouter.post("/reiniciar", async (req, res) => {
  const turma = await conferirMesario(req, res);
  if (!turma) return;
  return res.json({ ok: true });
});
