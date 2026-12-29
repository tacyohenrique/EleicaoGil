import { asyncRoute } from "../utils/asyncRoute.js";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db.js";
import { verifyPassword } from "../auth/password.js";
import { signAdminToken } from "../auth/jwt.js";
import { conferirComLimite, responderEspera } from "../utils/rateLimit.js";

export const authRouter = Router();

authRouter.post("/login", asyncRoute(async (req, res) => {
  const schema = z.object({ username: z.string().min(1), password: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "INVALID_BODY" });

  const { username, password } = parsed.data;
  const admin = db.prepare("SELECT id, username, password_hash FROM admins WHERE username = ?").get(username) as any;

  const { ok, esperarSegundos } = await conferirComLimite(`admin-login:${req.ip || ""}`, 10, 60, async () =>
    Boolean(admin) && verifyPassword(password, admin.password_hash)
  );
  if (esperarSegundos) return responderEspera(res, esperarSegundos);
  if (!ok) return res.status(401).json({ error: "INVALID_CREDENTIALS" });

  const token = signAdminToken({ type: "admin", adminId: admin.id, username: admin.username });
  return res.json({ token, admin: { id: admin.id, username: admin.username } });
}));
