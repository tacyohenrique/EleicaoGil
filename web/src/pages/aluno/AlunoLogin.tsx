import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, mensagemDeErro } from "../../api/client";
import { Campo } from "../../components/Campo";
import type { Turma } from "../../types";

export default function AlunoLogin() {
  const nav = useNavigate();
  const aviso: string | undefined = useLocation().state?.aviso;
  const [turmas, setTurmas] = useState<Turma[] | null>(null);
  const [turmaId, setTurmaId] = useState<number | "">("");
  const [senha, setSenha] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function carregar() {
    try {
      setTurmas(await api<Turma[]>("/public/turmas"));
      setErroLista(null);
    } catch (e) {
      setErroLista(mensagemDeErro(e));
    }
  }

  useEffect(() => { void carregar(); }, []);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setErr(null);
    setLoading(true);
    try {
      const resp = await api<{ token: string }>("/aluno/entrar", {
        method: "POST",
        body: JSON.stringify({ turmaId, senha })
      });
      sessionStorage.setItem("aluno_token", resp.token);
      nav("/aluno/painel");
    } catch (e) {
      setErr(mensagemDeErro(e, {
        INVALID_SENHA: "Senha incorreta.",
        SENHA_NAO_CONFIGURADA: "Esta turma ainda não tem senha. Fale com a administração."
      }));
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <form className="card card-estreito pilha" onSubmit={entrar}>
        <div>
          <h1 className="page-title">Área do aluno</h1>
          <p className="page-subtitle">
            Selecione sua turma e informe a senha para ver as chapas e o resultado da votação.
          </p>
        </div>

        {aviso && !err && <div className="aviso" role="status">{aviso}</div>}
        {erroLista && (
          <div className="error row" role="alert">
            {erroLista}
            <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Tentar de novo</button>
          </div>
        )}

        <div>
          <label htmlFor="turma">Turma</label>
          <select id="turma" className="input" required value={turmaId}
            onChange={(e) => setTurmaId(Number(e.target.value) || "")}>
            <option value="">{turmas || erroLista ? "Selecione sua turma..." : "Carregando..."}</option>
            {turmas?.map((t) => <option key={t.id} value={t.id}>{t.nome} ({t.periodo})</option>)}
          </select>
        </div>

        <Campo rotulo="Senha da turma" type="password" placeholder="Informe a senha" autoComplete="off" required
          value={senha} onChange={(e) => setSenha(e.target.value)} />

        {err && <div className="error" role="alert">{err}</div>}

        <button type="submit" className="btn btn-primary" aria-disabled={loading}>
          {loading ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
