import { useEffect, useState, type FormEvent } from "react";
import { api, authHeader } from "../../api/client";
import { Campo } from "../../components/Campo";
import { Situacao } from "../../components/Situacao";
import { contarChapas } from "../../textos";
import type { Turma } from "../../types";
import { JanelaPin } from "./JanelaPin";
import { useSessaoAdmin } from "./sessao";

type NewChapa = { nome_chapa: string; representante: string; vice: string };
type PinNovo = { titulo: string; turma: string; pin: string };

const emptyChapa = (): NewChapa => ({ nome_chapa: "", representante: "", vice: "" });

const CAMPOS: [keyof NewChapa, string][] = [
  ["nome_chapa", "nome da chapa"],
  ["representante", "representante"],
  ["vice", "vice"]
];

/** Diz o que falta para criar a turma, ou null se está tudo certo. */
function conferir(chapas: NewChapa[], senha: string) {
  if (senha.trim().length < 3) return "A senha dos alunos precisa ter pelo menos 3 caracteres.";
  for (const [i, chapa] of chapas.entries()) {
    const faltam = CAMPOS.filter(([campo]) => !chapa[campo].trim()).map(([, nome]) => nome);
    if (faltam.length) return `Falta preencher na Chapa ${i + 1}: ${faltam.join(", ")}.`;
  }
  return null;
}

export default function AdminTurmas() {
  const { sair, explicar } = useSessaoAdmin();
  const [turmas, setTurmas] = useState<Turma[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pinNovo, setPinNovo] = useState<PinNovo | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const [nome, setNome] = useState("");
  const [periodo, setPeriodo] = useState("2026");
  const [senhaAluno, setSenhaAluno] = useState("");
  const [chapas, setChapas] = useState<NewChapa[]>([emptyChapa()]);

  const updateChapa = (i: number, field: keyof NewChapa, value: string) =>
    setChapas((prev) => prev.map((c, idx) => (idx === i ? { ...c, [field]: value } : c)));

  const addChapa = () => setChapas((prev) => [...prev, emptyChapa()]);
  const removeChapa = (i: number) => setChapas((prev) => prev.filter((_, idx) => idx !== i));

  async function carregar() {
    try {
      setTurmas(await api<Turma[]>("/admin/turmas", { headers: authHeader() }));
      setErroLista(null);
    } catch (e) {
      setErroLista(explicar(e));
    }
  }

  useEffect(() => { void carregar(); }, []);

  async function criar(e: FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    setMsg(null);
    const falta = conferir(chapas, senhaAluno);
    setErr(falta);
    if (falta) return;

    setOcupado(true);
    try {
      const resp = await api<{ id: number; pin: string }>("/admin/turmas", {
        method: "POST",
        headers: authHeader(),
        body: JSON.stringify({ nome, periodo, senha_aluno: senhaAluno, chapas })
      });
      setPinNovo({ titulo: "Turma criada", turma: `${nome} (${periodo})`, pin: resp.pin });
      setNome("");
      setSenhaAluno("");
      setChapas([emptyChapa()]);
      await carregar();
    } catch (e) {
      setErr(explicar(e, {
        CHAPAS_DUPLICADAS: "Duas chapas estão com o mesmo nome. Troque um deles.",
        INVALID_BODY: "Confira os campos. A senha dos alunos vai de 3 a 40 caracteres."
      }));
    } finally {
      setOcupado(false);
    }
  }

  async function regenPin(turma: Turma) {
    if (ocupado) return;
    if (!confirm(`Trocar o PIN de ${turma.nome}? O PIN antigo para de valer, e a urna aberta com ele vai pedir o novo.`)) return;
    setErr(null);
    setMsg(null);
    setOcupado(true);
    try {
      const resp = await api<{ pin: string }>(`/admin/turmas/${turma.id}/regen-pin`, {
        method: "POST",
        headers: authHeader()
      });
      setPinNovo({ titulo: "Novo PIN da urna", turma: `${turma.nome} (${turma.periodo})`, pin: resp.pin });
    } catch (e) {
      setErroLista(explicar(e));
    } finally {
      setOcupado(false);
    }
  }

  async function deletar(turma: Turma) {
    if (!confirm(`Excluir ${turma.nome} e as chapas? Os votos também serão removidos.`)) return;
    setErr(null);
    setMsg(null);
    try {
      await api<{ ok: true }>(`/admin/turmas/${turma.id}`, { method: "DELETE", headers: authHeader() });
      setMsg(`${turma.nome} foi excluída.`);
      await carregar();
    } catch (e) {
      setErroLista(explicar(e));
    }
  }

  return (
    <main className="container pilha">
      <div>
        <h1 className="page-title">Turmas</h1>
        <p className="page-subtitle">
          Cada turma tem um <b>PIN da urna</b> (gerado automaticamente, só para o mesário) e uma
          <b> senha dos alunos</b> (você define, para consulta das chapas e resultado).
        </p>
      </div>

      <form className="card" onSubmit={criar}>
        <h2 className="titulo-secao">Criar turma</h2>

        <div className="grid">
          <div className="col-6">
            <Campo rotulo="Nome da turma" value={nome} onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: 2º DS A" required />
          </div>
          <div className="col-6">
            <Campo rotulo="Período ou série" value={periodo} onChange={(e) => setPeriodo(e.target.value)}
              placeholder="Ex.: 2026" required />
          </div>
          <div className="col-6">
            <Campo rotulo="Senha dos alunos" value={senhaAluno} onChange={(e) => setSenhaAluno(e.target.value)}
              placeholder="Ex.: turmaA2026" autoComplete="off" maxLength={40} required
              ajuda="Mínimo de 3 caracteres. Compartilhe com a turma para abrir o painel de consulta." />
          </div>
        </div>

        <hr className="divider" />

        <div className="list">
          {chapas.map((c, i) => (
            <fieldset key={i} className="chapa-section">
              <legend className="so-leitor">Chapa {i + 1}</legend>
              <div className="chapa-section-header">
                <span className="chapa-section-title" aria-hidden>Chapa {i + 1}</span>
                {chapas.length > 1 && (
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => removeChapa(i)}
                    aria-label={`Remover a chapa ${i + 1}`}>
                    Remover
                  </button>
                )}
              </div>
              <div className="grid">
                <div className="col-6">
                  <Campo rotulo="Nome da chapa" value={c.nome_chapa} placeholder="Ex.: Chapa União"
                    onChange={(e) => updateChapa(i, "nome_chapa", e.target.value)} />
                </div>
                <div className="col-6">
                  <Campo rotulo="Representante" value={c.representante} placeholder="Nome completo"
                    onChange={(e) => updateChapa(i, "representante", e.target.value)} />
                </div>
                <div className="col-6">
                  <Campo rotulo="Vice" value={c.vice} placeholder="Nome completo"
                    onChange={(e) => updateChapa(i, "vice", e.target.value)} />
                </div>
              </div>
            </fieldset>
          ))}
        </div>

        {err && <div className="error" role="alert">{err}</div>}

        <div className="acoes">
          {chapas.length < 10 && (
            <button type="button" className="btn btn-outline" onClick={addChapa}>+ Adicionar chapa</button>
          )}
          <button type="submit" className="btn btn-primary" aria-disabled={ocupado}>
            Criar turma e gerar PIN
          </button>
        </div>
      </form>

      <section className="card">
        <div className="row">
          <h2 className="titulo-secao">Turmas cadastradas</h2>
          <div className="marcas">
            <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Atualizar</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => sair()}>Sair</button>
          </div>
        </div>

        {erroLista && <div className="error" role="alert">{erroLista}</div>}
        {msg && <div className="success" role="status">{msg}</div>}
        {!turmas && !erroLista && <p className="page-subtitle">Carregando...</p>}
        {turmas?.length === 0 && <p className="page-subtitle">Nenhuma turma cadastrada.</p>}

        <div className="list">
          {turmas?.map((t) => (
            <article key={t.id} className="card card-plano">
              <div className="row">
                <div>
                  <h3 className="nome-turma">{t.nome} ({t.periodo})</h3>
                  <div className="marcas">
                    <Situacao status={t.status} />
                    <span className="badge">{contarChapas(t.chapas.length)}</span>
                  </div>
                </div>
                <div className="marcas">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => regenPin(t)}
                    aria-label={`Trocar PIN de ${t.nome}`}>
                    Trocar PIN
                  </button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => deletar(t)}
                    aria-label={`Excluir ${t.nome}`}>
                    Excluir
                  </button>
                </div>
              </div>

              <div className="grid">
                {t.chapas.map((c) => (
                  <div key={c.id} className="col-6 card card-plano">
                    <b>{c.nome_chapa}</b>
                    <div className="page-subtitle"><b>Representante:</b> {c.representante}</div>
                    <div className="page-subtitle"><b>Vice:</b> {c.vice}</div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {pinNovo && <JanelaPin {...pinNovo} onFechar={() => setPinNovo(null)} />}
    </main>
  );
}
