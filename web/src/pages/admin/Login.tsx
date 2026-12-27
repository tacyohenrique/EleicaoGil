import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { api, mensagemDeErro } from "../../api/client";
import { Campo } from "../../components/Campo";
import { adminEntrou, guardarAdmin } from "./sessao";

export default function AdminLogin() {
  const nav = useNavigate();
  const aviso: string | undefined = useLocation().state?.aviso;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (adminEntrou()) return <Navigate to="/admin/turmas" replace />;

  async function login(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setErr(null);
    setLoading(true);
    try {
      const resp = await api<{ token: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password })
      });
      guardarAdmin(resp.token);
      nav("/admin/turmas", { replace: true });
    } catch (e) {
      setErr(mensagemDeErro(e, { INVALID_CREDENTIALS: "Usuário ou senha incorretos." }));
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <form className="card card-estreito pilha" onSubmit={login}>
        <div>
          <h1 className="page-title">Login administrativo</h1>
          <p className="page-subtitle">Use a conta administrativa configurada para esta instalação.</p>
        </div>

        {aviso && !err && <div className="aviso" role="status">{aviso}</div>}

        <Campo rotulo="Usuário" autoComplete="username" required
          value={username} onChange={(e) => setUsername(e.target.value)} />
        <Campo rotulo="Senha" type="password" autoComplete="current-password" required
          value={password} onChange={(e) => setPassword(e.target.value)} />

        {err && <div className="error" role="alert">{err}</div>}

        <button type="submit" className="btn btn-primary" aria-disabled={loading}>
          {loading ? "Entrando…" : "Entrar"}
        </button>
        <Link className="btn btn-outline" to="/urna">Voltar para a urna</Link>
      </form>
    </main>
  );
}
