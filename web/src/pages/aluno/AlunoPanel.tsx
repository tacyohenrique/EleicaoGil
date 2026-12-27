import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, mensagemDeErro } from "../../api/client";
import { Situacao } from "../../components/Situacao";
import { contarVotos } from "../../textos";
import type { Turma } from "../../types";

type TurmaAluno = Turma & {
  resultado: { vencedor: string | null; empate: boolean; semVotos: boolean } | null;
};

export default function AlunoPanel() {
  const nav = useNavigate();
  const [turma, setTurma] = useState<TurmaAluno | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function sair(aviso?: string) {
    sessionStorage.removeItem("aluno_token");
    nav("/aluno/login", { replace: true, state: aviso ? { aviso } : null });
  }

  async function carregar() {
    try {
      const token = sessionStorage.getItem("aluno_token");
      setTurma(await api<TurmaAluno>("/aluno/minha-turma", { headers: { Authorization: `Bearer ${token}` } }));
      setErr(null);
    } catch (e) {
      // Só sai quando o servidor recusou a sessão. Queda de internet mantém a pessoa aqui.
      const codigo = e instanceof ApiError ? e.codigo : "";
      if (codigo === "UNAUTHENTICATED") sair("Sua sessão venceu. Entre de novo.");
      else if (codigo === "NOT_FOUND") sair("Esta turma não existe mais.");
      else setErr(mensagemDeErro(e));
    }
  }

  useEffect(() => {
    if (sessionStorage.getItem("aluno_token")) void carregar();
    else sair();
  }, []);

  if (!turma) {
    return (
      <main className="container">
        {err ? (
          <div className="error row" role="alert">
            {err}
            <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Tentar de novo</button>
          </div>
        ) : <p className="page-subtitle">Carregando...</p>}
      </main>
    );
  }

  const encerrada = turma.status === "ENCERRADA";
  const { resultado } = turma;

  return (
    <main className="container pilha">
      <div className="card row">
        <div>
          <h1 className="page-title">{turma.nome}</h1>
          <div className="marcas">
            <Situacao status={turma.status} />
            <span className="page-subtitle">{turma.periodo}</span>
          </div>
        </div>
        <div className="marcas">
          <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Atualizar</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => sair()}>Sair</button>
        </div>
      </div>

      {err && <div className="error" role="alert">{err}</div>}

      {encerrada && resultado && (
        <section className={`card resultado ${resultado.empate ? "resultado-empate" : ""}`}>
          <h2 className="titulo-secao">Resultado Final</h2>
          <strong>
            {resultado.semVotos
              ? "Sem votos"
              : resultado.empate
                ? "Empate! Nenhuma chapa venceu."
                : `Vencedora: ${resultado.vencedor}`}
          </strong>
        </section>
      )}

      <div className="grid">
        {turma.chapas.map((c) => (
          <article key={c.id} className="col-6 card">
            <h2 className="titulo-secao">{c.nome_chapa}</h2>
            <div className="page-subtitle"><b>Representante:</b> {c.representante}</div>
            <div className="page-subtitle"><b>Vice:</b> {c.vice}</div>
            {encerrada && c.votos !== undefined
              ? <div className="votos">{contarVotos(c.votos)}</div>
              : <p className="ajuda">Votos visíveis após encerramento</p>}
          </article>
        ))}
      </div>

      {!encerrada && (
        <p className="page-subtitle">O resultado será exibido quando a votação for encerrada pelo mesário.</p>
      )}
    </main>
  );
}
