import { useEffect, useState } from "react";
import { api, authHeader, downloadWithAuth } from "../../api/client";
import { Situacao } from "../../components/Situacao";
import { contarVotos } from "../../textos";
import type { Turma } from "../../types";
import { useSessaoAdmin } from "./sessao";

function resultado(t: Turma) {
  if (t.status !== "ENCERRADA") return `Parcial: ${contarVotos(t.totalVotos ?? 0)}`;
  if (t.semVotos) return "Sem votos";
  return t.empate ? "Empate" : `Vencedora: ${t.vencedor ?? "-"}`;
}

export default function AdminApuracao() {
  const { explicar } = useSessaoAdmin();
  const [data, setData] = useState<Turma[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function carregar() {
    try {
      setData(await api<Turma[]>("/admin/apuracao", { headers: authHeader() }));
      setErr(null);
    } catch (e) {
      setErr(explicar(e));
    }
  }

  useEffect(() => { void carregar(); }, []);

  async function baixar(path: string, fallback: string) {
    try {
      await downloadWithAuth(path, fallback);
      setErr(null);
    } catch (e) {
      setErr(explicar(e));
    }
  }

  return (
    <main className="container pilha">
      <div className="row">
        <div>
          <h1 className="page-title">Apuração</h1>
          <p className="page-subtitle">Os alunos só veem o resultado da própria turma, depois do encerramento.</p>
        </div>
        <div className="marcas">
          <button type="button" className="btn btn-outline" onClick={carregar}>Atualizar</button>
          <button type="button" className="btn btn-primary" onClick={() => baixar("/admin/apuracao/pdf", "apuracao-geral.pdf")}>
            Baixar PDF Geral
          </button>
        </div>
      </div>

      {err && <div className="error" role="alert">{err}</div>}
      {!data && !err && <p className="page-subtitle">Carregando...</p>}
      {data?.length === 0 && <p className="page-subtitle">Nenhuma turma cadastrada.</p>}

      {data?.map((t) => (
        <article key={t.id} className="card">
          <div className="row">
            <div>
              <h2 className="nome-turma">{t.nome} ({t.periodo})</h2>
              <div className="marcas">
                <Situacao status={t.status} />
                <span className="badge">{resultado(t)}</span>
              </div>
            </div>
            <button type="button" className="btn btn-outline" aria-label={`PDF da Turma ${t.nome}`}
              onClick={() => baixar(`/admin/turmas/${t.id}/resultado.pdf`, `resultado-turma-${t.id}.pdf`)}>
              PDF da Turma
            </button>
          </div>

          <div className="grid">
            {t.chapas.map((c) => (
              <div key={c.id} className="col-6 card card-plano">
                <b>{c.nome_chapa}</b>
                <div className="page-subtitle"><b>Representante:</b> {c.representante}</div>
                <div className="page-subtitle"><b>Vice:</b> {c.vice}</div>
                <div className="votos">{contarVotos(c.votos ?? 0)}</div>
              </div>
            ))}
          </div>
        </article>
      ))}
    </main>
  );
}
