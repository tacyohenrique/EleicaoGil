import { asyncRoute } from "../utils/asyncRoute.js";
import { apurar, textoResultado } from "../utils/apuracao.js";
import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import multer from "multer";
import sharp from "sharp";
import fs from "fs";
import path from "path";
import { db } from "../db.js";
import { requireAdmin, type AuthedRequest } from "../auth/middleware.js";
import { contarVotos, nomeDoStatus } from "../utils/textos.js";
import { nowIso } from "../utils/time.js";
import { generatePin6, hashPin } from "../utils/pin.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { createPdf, header as pdfHeader, section, line, setPdfHeaders } from "../pdf/pdf.js";

export const adminRouter = Router();

adminRouter.use(requireAdmin);

function audit(req: AuthedRequest, acao: string, detalhes?: string) {
  db.prepare(
    "INSERT INTO auditoria (admin_id, acao, detalhes, created_at, ip, user_agent) VALUES (?,?,?,?,?,?)"
  ).run(
    req.admin?.adminId || null,
    acao,
    detalhes || null,
    nowIso(),
    req.ip || null,
    req.header("user-agent") || null
  );
}

adminRouter.get("/turmas", (_req, res) => {
  const turmas = db
    .prepare("SELECT id, nome, periodo, status, pin_hint, (SELECT COUNT(*) FROM votos WHERE turma_id = turmas.id) AS totalVotos, (SELECT COUNT(*) FROM auditoria WHERE acao = 'URNA_REABRIR' AND detalhes LIKE 'turmaId=' || turmas.id || ';%') AS reaberturas FROM turmas ORDER BY id")
    .all() as any[];
  const chapas = db
    .prepare("SELECT id, turma_id, nome_chapa, representante, vice, avatar_url FROM chapas ORDER BY turma_id, id")
    .all() as any[];
  const map = new Map<number, any[]>();
  for (const c of chapas) {
    if (!map.has(c.turma_id)) map.set(c.turma_id, []);
    map.get(c.turma_id)!.push(c);
  }
  res.json(turmas.map((t) => ({ ...t, chapas: map.get(t.id) || [] })));
});

const chapaSchema = z.object({
  nome_chapa:    z.string().min(1),
  representante: z.string().min(1),
  vice:          z.string().min(1),
  avatar_url:    z.string().url().optional().nullable()
});

adminRouter.post("/turmas", asyncRoute(async (req: AuthedRequest, res) => {
  const schema = z.object({
    nome:        z.string().min(1),
    periodo:     z.string().min(1),
    senha_aluno: z.string().min(3).max(40),
    chapas:      z.array(chapaSchema).min(1).max(10)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { nome, periodo, senha_aluno, chapas } = parsed.data;

  const names = chapas.map((c) => c.nome_chapa.trim().toLowerCase());
  if (new Set(names).size !== names.length)
    return res.status(400).json({ error: "CHAPAS_DUPLICADAS" });

  const pin = generatePin6();
  const pinHash = await hashPin(pin);
  const senhaHash = await hashPassword(senha_aluno);

  const tx = db.transaction(() => {
    const info = db
      .prepare(
        "INSERT INTO turmas (nome, periodo, status, pin_hash, pin_hint, senha_aluno_hash, created_at) VALUES (?,?,?,?,?,?,?)"
      )
      .run(nome, periodo, "NAO_INICIADA", pinHash, null, senhaHash, nowIso());
    const turmaId = Number(info.lastInsertRowid);
    const stmt = db.prepare(
      "INSERT INTO chapas (turma_id, nome_chapa, representante, vice, avatar_url, created_at) VALUES (?,?,?,?,?,?)"
    );
    for (const c of chapas) {
      stmt.run(turmaId, c.nome_chapa, c.representante, c.vice, c.avatar_url ?? null, nowIso());
    }
    return turmaId;
  });

  const turmaId = tx();
  audit(req, "CRIAR_TURMA", `turmaId=${turmaId}`);
  return res.status(201).json({ id: turmaId, pin });
}));

adminRouter.put("/turmas/:id", asyncRoute(async (req: AuthedRequest, res) => {
  const turmaId = Number(req.params.id);
  if (!Number.isFinite(turmaId)) return res.status(400).json({ error: "INVALID_ID" });

  const schema = z.object({
    nome:        z.string().min(1),
    periodo:     z.string().min(1),
    status:      z.enum(["NAO_INICIADA", "ABERTA", "ENCERRADA"]),
    senha_aluno: z.string().min(3).max(40).optional(),
    chapas:      z.array(chapaSchema).min(1).max(10)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });
  const { nome, periodo, status, senha_aluno, chapas } = parsed.data;

  const names = chapas.map((c) => c.nome_chapa.trim().toLowerCase());
  if (new Set(names).size !== names.length)
    return res.status(400).json({ error: "CHAPAS_DUPLICADAS" });

  const senhaHash = senha_aluno ? await hashPassword(senha_aluno) : null;

  const tx = db.transaction(() => {
    const turma = db.prepare("SELECT id, status FROM turmas WHERE id=?").get(turmaId) as { id: number; status: string } | undefined;
    if (!turma) return "NOT_FOUND";
    if (turma.status !== status && !(turma.status === "ABERTA" && status === "ENCERRADA")) return "ESTADO_INVALIDO";

    const temVotos = Boolean(db.prepare("SELECT 1 FROM votos WHERE turma_id=? LIMIT 1").get(turmaId));
    if (temVotos) {
      const atuais = db.prepare(
        "SELECT nome_chapa, representante, vice, avatar_url FROM chapas WHERE turma_id=?"
      ).all(turmaId) as Array<z.infer<typeof chapaSchema>>;
      const mesmasChapas = atuais.length === chapas.length && chapas.every((chapa) =>
        atuais.some((atual) => atual.nome_chapa === chapa.nome_chapa &&
          atual.representante === chapa.representante && atual.vice === chapa.vice &&
          atual.avatar_url === (chapa.avatar_url ?? null))
      );
      if (!mesmasChapas) return "CHAPAS_COM_VOTOS";
    }

    if (senhaHash) {
      db.prepare("UPDATE turmas SET nome=?, periodo=?, status=?, senha_aluno_hash=? WHERE id=?")
        .run(nome, periodo, status, senhaHash, turmaId);
    } else {
      db.prepare("UPDATE turmas SET nome=?, periodo=?, status=? WHERE id=?")
        .run(nome, periodo, status, turmaId);
    }

    if (!temVotos) {
      db.prepare("DELETE FROM chapas WHERE turma_id=?").run(turmaId);
      const stmt = db.prepare(
        "INSERT INTO chapas (turma_id, nome_chapa, representante, vice, avatar_url, created_at) VALUES (?,?,?,?,?,?)"
      );
      for (const c of chapas) {
        stmt.run(turmaId, c.nome_chapa, c.representante, c.vice, c.avatar_url ?? null, nowIso());
      }
    }
    return "OK";
  });

  const result = tx.immediate();
  if (result === "NOT_FOUND") return res.status(404).json({ error: result });
  if (result === "ESTADO_INVALIDO") return res.status(409).json({ error: result });
  if (result === "CHAPAS_COM_VOTOS") return res.status(409).json({ error: result });
  audit(req, "ATUALIZAR_TURMA", `turmaId=${turmaId}`);
  res.json({ ok: true });
}));

adminRouter.delete("/turmas/:id", asyncRoute(async (req: AuthedRequest, res) => {
  const turmaId = Number(req.params.id);
  if (!Number.isSafeInteger(turmaId) || turmaId < 1) return res.status(400).json({ error: "INVALID_ID" });
  const admin = db.prepare("SELECT password_hash FROM admins WHERE id=?").get(req.admin!.adminId) as { password_hash: string };
  const senha = req.body?.senha;
  const autorizada = typeof senha === "string" && await verifyPassword(senha, admin.password_hash);
  const excluir = db.transaction(() => {
    const turma = db.prepare("SELECT nome, status FROM turmas WHERE id=?").get(turmaId) as { nome: string; status: string } | undefined;
    if (!turma) return 404;
    if (turma.status === "ABERTA") return 409;
    if (db.prepare("SELECT 1 FROM votos WHERE turma_id=? LIMIT 1").get(turmaId)
      && (!autorizada || req.body?.nome !== turma.nome)) return 403;
    db.prepare("DELETE FROM turmas WHERE id=?").run(turmaId);
    audit(req, "DELETAR_TURMA", `turmaId=${turmaId}`);
    return 200;
  });
  const status = excluir.immediate();
  if (status !== 200) return res.status(status).json({ error: status === 409 ? "TURMA_ABERTA" : status === 404 ? "NOT_FOUND" : "CONFIRMACAO_INVALIDA" });
  res.json({ ok: true });
}));

adminRouter.post("/turmas/:id/regen-pin", asyncRoute(async (req: AuthedRequest, res) => {
  const turmaId = Number(req.params.id);
  if (!Number.isFinite(turmaId)) return res.status(400).json({ error: "INVALID_ID" });
  const pin = generatePin6();
  const pinHash = await hashPin(pin);
  const { changes } = db.prepare("UPDATE turmas SET pin_hash=?, pin_hint=NULL WHERE id=?").run(pinHash, turmaId);
  if (changes === 0) return res.status(404).json({ error: "NOT_FOUND" });
  audit(req, "REGERAR_PIN", `turmaId=${turmaId}`);
  res.json({ pin });
}));

function apuracaoData() {
  const turmas = db.prepare("SELECT id, nome, periodo, status FROM turmas ORDER BY id").all() as any[];
  const chapas = db
    .prepare("SELECT id, turma_id, nome_chapa, representante, vice FROM chapas ORDER BY turma_id, id")
    .all() as any[];
  const counts = db
    .prepare("SELECT turma_id, chapa_id, COUNT(*) as votos FROM votos GROUP BY turma_id, chapa_id")
    .all() as any[];

  const countMap = new Map<string, number>();
  for (const c of counts) countMap.set(`${c.turma_id}:${c.chapa_id}`, Number(c.votos));

  const chapasByTurma = new Map<number, any[]>();
  for (const c of chapas) {
    const votos = countMap.get(`${c.turma_id}:${c.id}`) || 0;
    if (!chapasByTurma.has(c.turma_id)) chapasByTurma.set(c.turma_id, []);
    chapasByTurma.get(c.turma_id)!.push({ ...c, votos });
  }

  return turmas.map((t) => {
    const cs = chapasByTurma.get(t.id) || [];
    const totalVotos = cs.reduce((sum, c) => sum + c.votos, 0);
    if (t.status !== "ENCERRADA") return { ...t, totalVotos, chapas: [] };
    return { ...t, totalVotos, chapas: cs, ...apurar(cs) };
  });
}

adminRouter.get("/apuracao", (_req, res) => res.json(apuracaoData()));

adminRouter.get("/apuracao/pdf", (req: AuthedRequest, res) => {
  const data = apuracaoData();
  setPdfHeaders(res, "apuracao-geral.pdf");
  const doc = createPdf();
  doc.pipe(res);
  pdfHeader(doc, "Apuração Geral");
  for (const t of data) {
    section(doc, `${t.nome} — ${t.periodo} (${nomeDoStatus(t.status)})`);
    if (t.status !== "ENCERRADA") {
      doc.fontSize(11).text(`PARCIAL — Total de votos: ${t.totalVotos}`);
      line(doc);
      continue;
    }
    for (const c of t.chapas) doc.fontSize(11).text(`${c.nome_chapa}: ${contarVotos(c.votos)}`);
    doc.fontSize(11).text(textoResultado(t));
    line(doc);
  }
  doc.end();
  audit(req, "GERAR_PDF_APURACAO_GERAL");
});

adminRouter.get("/turmas/:id/resultado.pdf", (req: AuthedRequest, res) => {
  const turmaId = Number(req.params.id);
  const data = apuracaoData().find((t: any) => t.id === turmaId);
  if (!data) return res.status(404).json({ error: "NOT_FOUND" });

  setPdfHeaders(res, `resultado-turma-${turmaId}.pdf`);
  const doc = createPdf();
  doc.pipe(res);
  pdfHeader(doc, `Resultado — ${data.nome}`);
  doc.fontSize(11).text(`Período: ${data.periodo}`);
  doc.text(`Status: ${nomeDoStatus(data.status)}`);
  line(doc);
  if (data.status !== "ENCERRADA") {
    doc.fontSize(12).text(`PARCIAL — Total de votos: ${data.totalVotos}`);
    doc.end();
    audit(req, "GERAR_PDF_TURMA", `turmaId=${turmaId}`);
    return;
  }
  section(doc, "Votos por Chapa");
  for (const c of data.chapas)
    doc.fontSize(11).text(`${c.nome_chapa} (${c.representante} / ${c.vice}): ${contarVotos(c.votos)}`);
  line(doc);
  doc.fontSize(12).text(textoResultado(data));
  doc.end();
  audit(req, "GERAR_PDF_TURMA", `turmaId=${turmaId}`);
});

adminRouter.post("/zerar", asyncRoute(async (req: AuthedRequest, res) => {
  const schema = z.object({
    confirmText:   z.string().min(1),
    password:      z.string().min(1),
    adminResetPin: z.string().min(1)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { confirmText, password, adminResetPin } = parsed.data;
  if (confirmText !== "ZERAR ELEICAO") return res.status(400).json({ error: "CONFIRM_TEXT_INVALID" });

  const requiredPin = process.env.ADMIN_RESET_PIN;
  if (!requiredPin?.trim()) return res.status(503).json({ error: "RESET_NOT_CONFIGURED" });
  if (adminResetPin !== requiredPin) return res.status(401).json({ error: "RESET_PIN_INVALID" });

  const adminRow = db.prepare("SELECT password_hash FROM admins WHERE id = ?").get(req.admin!.adminId) as any;
  if (!adminRow) return res.status(401).json({ error: "UNAUTHENTICATED" });
  const okPwd = await verifyPassword(password, adminRow.password_hash);
  if (!okPwd) return res.status(401).json({ error: "PASSWORD_INVALID" });

  db.transaction(() => {
    db.prepare("DELETE FROM votos").run();
    db.prepare("UPDATE turmas SET status='NAO_INICIADA', last_vote_at=NULL").run();
  })();

  audit(req, "ZERAR_ELEICAO", "Todos os votos zerados; turmas resetadas.");
  res.json({ ok: true });
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });

function receberLogo(req: AuthedRequest, res: Response, next: NextFunction) {
  upload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE")
      return res.status(413).json({ error: "FILE_TOO_LARGE" });
    return error ? next(error) : next();
  });
}

const logoPath = path.resolve(process.env.UPLOADS_PATH || "./uploads", "logo.png");

adminRouter.post("/branding/logo", receberLogo, asyncRoute(async (req: AuthedRequest, res) => {
  const f = req.file;
  if (!f) return res.status(400).json({ error: "NO_FILE" });
  const formats: Record<string, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };
  let png: Buffer;
  try {
    const image = sharp(f.buffer, { limitInputPixels: 16000000, failOn: "error" });
    const { format } = await image.metadata();
    if (!format || formats[f.mimetype] !== format) return res.status(400).json({ error: "INVALID_FILE_TYPE" });
    png = await image.rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return res.status(400).json({ error: "INVALID_FILE_TYPE" });
  }
  fs.mkdirSync(path.dirname(logoPath), { recursive: true });
  fs.writeFileSync(logoPath, png);
  audit(req, "ATUALIZAR_LOGO", `size=${f.size};mime=${f.mimetype}`);
  res.json({ ok: true, logoUrl: `/uploads/logo.png?t=${Date.now()}` });
}));

adminRouter.delete("/branding/logo", (req: AuthedRequest, res) => {
  if (fs.existsSync(logoPath)) fs.unlinkSync(logoPath);
  audit(req, "REMOVER_LOGO");
  res.json({ ok: true, logoUrl: null });
});
