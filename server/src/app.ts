import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import { db } from "./db.js";
import cors from "cors";
import helmet from "helmet";
import fs from "node:fs";
import path from "node:path";
import { authRouter } from "./routes/auth.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { alunoRouter } from "./routes/aluno.routes.js";
import { publicRouter } from "./routes/public.routes.js";
import { urnaRouter } from "./routes/urna.routes.js";

export function createApp() {
  const app = express();
  // Atrás do nginx, req.ip vem do cabeçalho que ele envia. Sem proxy, o cabeçalho é ignorado.
  app.set("trust proxy", Number(process.env.PROXIES_CONFIAVEIS) || 0);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173" }));
  app.use(express.json({ limit: "1mb" }));

  const uploadsDir = path.resolve(process.env.UPLOADS_PATH || "./uploads");
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use("/uploads", express.static(uploadsDir));

  app.get("/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ ok: true });
  });
  app.use("/auth", authRouter);
  app.use("/public", publicRouter);
  app.use("/urna", urnaRouter);
  app.use("/admin", adminRouter);
  app.use("/aluno", alunoRouter);

  const tratarErro: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.code === "SQLITE_BUSY" || error.code === "SQLITE_LOCKED") {
      res.status(503).json({ error: "Banco ocupado. Tente novamente em instantes." });
      return;
    }
    if (error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: "A logo deve ter no máximo 3 MB." });
      return;
    }
    if (error.status === 400 || error.status === 413) {
      res.status(error.status).json({ error: "Requisição inválida ou muito grande." });
      return;
    }
    console.error("Erro na API:", error.code ?? error.name);
    res.status(500).json({ error: "Não foi possível concluir a operação. Tente novamente." });
  };
  app.use(tratarErro);
  return app;
}
