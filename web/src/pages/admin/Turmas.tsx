import { useEffect, useState } from "react";
import { api, authHeader } from "../../api/client";
import type { Turma } from "../../types";

type NewChapa = { nome_chapa: string; representante: string; vice: string };

const emptyChapa = (): NewChapa => ({ nome_chapa: "", representante: "", vice: "" });

export default function AdminTurmas() {
  const [exclusao, setExclusao] = useState<Turma | null>(null);
  const [edicao, setEdicao] = useState<Turma | null>(null);
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [nome, setNome] = useState("");
  const [periodo, setPeriodo] = useState("2026");
  const [senhaAluno, setSenhaAluno] = useState("");
  const [chapas, setChapas] = useState<NewChapa[]>([emptyChapa()]);

  const updateChapa = (i: number, field: keyof NewChapa, value: string) =>
    setChapas((prev) => prev.map((c, idx) => (idx === i ? { ...c, [field]: value } : c)));

  const addChapa = () => setChapas((prev) => [...prev, emptyChapa()]);
  const removeChapa = (i: number) => setChapas((prev) => prev.filter((_, idx) => idx !== i));

  async function carregar() {
    setErr(null);
    try {
      const data = await api<Turma[]>("/admin/turmas", { method: "GET", headers: authHeader() });
      setTurmas(data);
    } catch {
      setErr("Falha ao carregar turmas (token expirado?).");
    }
  }

  useEffect(() => { carregar(); }, []);

  function editar(t: Turma) {
    setEdicao(t);
    setNome(t.nome);
    setPeriodo(t.periodo);
    setSenhaAluno("");
    setChapas(t.chapas.map(c => ({ ...c })));
    setErr(null);
    setMsg(null);
    window.scrollTo(0, 0);
  }

  function limpar() {
    setEdicao(null);
    setNome("");
    setPeriodo("2026");
    setSenhaAluno("");
    setChapas([emptyChapa()]);
  }

  async function criar() {
    setErr(null);
    setMsg(null);

    const chapasFilled = chapas.filter((c) => c.nome_chapa.trim());
    if (chapasFilled.length === 0) { setErr("Preencha ao menos uma chapa."); return; }
    if (!edicao && !senhaAluno.trim()) { setErr("Defina uma senha para os alunos."); return; }

    try {
      if (edicao) {
        await api(`/admin/turmas/${edicao.id}`, {
          method: "PUT", headers: authHeader(),
          body: JSON.stringify({ nome, periodo, status: edicao.status, senha_aluno: senhaAluno || undefined, chapas: chapasFilled })
        });
        limpar();
        setMsg("Turma atualizada.");
        await carregar();
        return;
      }
      const resp = await api<{ id: number; pin: string }>("/admin/turmas", {
        method: "POST",
        headers: authHeader(),
        body: JSON.stringify({ nome, periodo, senha_aluno: senhaAluno, chapas: chapasFilled })
      });
      setMsg(`Turma criada! PIN da urna (anote agora): ${resp.pin}`);
      setNome("");
      setSenhaAluno("");
      setChapas([emptyChapa()]);
      await carregar();
    } catch {
      setErr("Não foi possível criar. Verifique se os nomes das chapas são únicos e a senha tem pelo menos 3 caracteres.");
    }
  }

  async function regenPin(turmaId: number) {
    setErr(null);
    setMsg(null);
    try {
      const resp = await api<{ pin: string }>(`/admin/turmas/${turmaId}/regen-pin`, {
        method: "POST",
        headers: authHeader()
      });
      setMsg(`Novo PIN da urna (anote agora): ${resp.pin}`);
      await carregar();
    } catch {
      setErr("Falha ao regerar PIN.");
    }
  }

  async function encerrar(t: Turma) {
    if (!confirm(`Encerrar a votação de ${t.nome}?`)) return;
    try {
      await api(`/admin/turmas/${t.id}`, {
        method: "PUT", headers: authHeader(), body: JSON.stringify({ ...t, status: "ENCERRADA" })
      });
      await carregar();
    } catch { setErr("Não foi possível encerrar a turma."); }
  }

  async function deletar(t: Turma, nome?: string, senha?: string) {
    if (t.totalVotos && !senha) {
      setExclusao(t);
      return;
    }
    if (!t.totalVotos && !confirm("Excluir a turma e seus dados?")) return;
    try {
      await api(`/admin/turmas/${t.id}`, { method: "DELETE", headers: authHeader(), body: JSON.stringify({ nome, senha }) });
      setExclusao(null);
      await carregar();
    } catch { setErr("Não foi possível excluir. Confira o nome, a senha e a situação da turma."); }
  }

  const badge = (s: Turma["status"]) => {
    if (s === "ABERTA")    return <span className="badge badge-open">ABERTA</span>;
    if (s === "ENCERRADA") return <span className="badge badge-closed">ENCERRADA</span>;
    return <span className="badge badge-wait">NÃO INICIADA</span>;
  };

  return (
    <div className="container">
      {exclusao && <dialog open aria-labelledby="confirmar-exclusao">
        <form onSubmit={event => {
          event.preventDefault();
          const campos = new FormData(event.currentTarget);
          void deletar(exclusao, String(campos.get("nome")), String(campos.get("senha")));
        }}>
          <h2 id="confirmar-exclusao">Excluir turma com votos?</h2>
          <p>Esta ação apaga os votos. Digite o nome exato de {exclusao.nome} e sua senha de administração.</p>
          <label>Nome da turma<input className="input" name="nome" required /></label>
          <label>Senha de administração<input className="input" type="password" name="senha" required autoComplete="current-password" /></label>
          <button type="button" onClick={() => setExclusao(null)}>Cancelar</button>
          <button type="submit" className="btn btn-danger">Confirmar exclusão</button>
        </form>
      </dialog>}
      <div style={{ marginBottom: 20 }}>
        <p className="page-title">Turmas (Admin)</p>
        <p className="page-subtitle">
          Cada turma tem um <b>PIN da urna</b> (gerado automaticamente, só para o mesário) e uma
          <b> senha dos alunos</b> (você define, para consulta das chapas e resultado).
        </p>
      </div>

      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}
      {msg && <div className="success" style={{ marginBottom: 12 }}>{msg}</div>}

      {/* ── Formulário ── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginTop: 0, marginBottom: 16, color: "var(--blue-dark)" }}>Criar Turma</h3>

        <div className="grid" style={{ marginBottom: 16 }}>
          <div className="col-6">
            <label>Nome da Turma</label>
            <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: 2º DS A" />
          </div>
          <div className="col-6">
            <label>Período/Série</label>
            <input className="input" value={periodo} onChange={(e) => setPeriodo(e.target.value)} placeholder="Ex.: 2026" />
          </div>
          <div className="col-6">
            <label>Senha dos alunos</label>
            <input
              className="input"
              value={senhaAluno}
              onChange={(e) => setSenhaAluno(e.target.value)}
              placeholder="Ex.: turmaA2026"
              autoComplete="off"
            />
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
              Mín. 3 caracteres. Compartilhe com os alunos para acessar o painel de consulta.
            </div>
          </div>
        </div>

        <hr className="divider" />

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {edicao?.totalVotos ? <p>As chapas ficam bloqueadas após o primeiro voto para preservar a apuração.</p> : null}
          <fieldset disabled={Boolean(edicao?.totalVotos)} style={{ border: 0, padding: 0 }}>
          {chapas.map((c, i) => (
            <div key={i} className="chapa-section">
              <div className="chapa-section-header">
                <span className="chapa-section-title">Chapa {i + 1}</span>
                {chapas.length > 1 && (
                  <button className="btn btn-sm btn-danger" onClick={() => removeChapa(i)}>
                    Remover
                  </button>
                )}
              </div>
              <div className="grid">
                <div className="col-6">
                  <label>Nome da chapa</label>
                  <input className="input" value={c.nome_chapa}
                    onChange={(e) => updateChapa(i, "nome_chapa", e.target.value)}
                    placeholder="Ex.: Chapa União" />
                </div>
                <div className="col-6">
                  <label>Representante</label>
                  <input className="input" value={c.representante}
                    onChange={(e) => updateChapa(i, "representante", e.target.value)}
                    placeholder="Nome completo" />
                </div>
                <div className="col-6">
                  <label>Vice</label>
                  <input className="input" value={c.vice}
                    onChange={(e) => updateChapa(i, "vice", e.target.value)}
                    placeholder="Nome completo" />
                </div>
              </div>
            </div>
          ))}
          </fieldset>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
          {!edicao?.totalVotos && chapas.length < 10 && (
            <button className="btn btn-outline" onClick={addChapa}>+ Adicionar chapa</button>
          )}
          {edicao && <button className="btn btn-outline" onClick={limpar}>Cancelar edição</button>}
          <button className="btn btn-primary" onClick={criar} disabled={!nome || !periodo || (!edicao && !senhaAluno)}>
            {edicao ? "Salvar alterações" : "Criar turma e gerar PIN"}
          </button>
          <button className="btn btn-outline" onClick={carregar}>Recarregar</button>
        </div>
      </div>

      {/* ── Lista ── */}
      <div className="card">
        <div className="row" style={{ marginBottom: 14 }}>
          <h3 style={{ margin: 0, color: "var(--blue-dark)" }}>Turmas cadastradas</h3>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => { localStorage.removeItem("admin_token"); location.href = "/admin/login"; }}
          >
            Sair
          </button>
        </div>

        <div className="list">
          {turmas.length === 0 && (
            <div style={{ color: "var(--muted)", padding: "12px 0" }}>Nenhuma turma cadastrada.</div>
          )}
          {turmas.map((t) => (
            <div key={t.id} className="card" style={{ boxShadow: "none" }}>
              <div className="row">
                <div>
                  <div style={{ fontWeight: 800, color: "var(--blue-dark)", fontSize: 15 }}>
                    {t.nome} — {t.periodo}
                  </div>
                  <div style={{ marginTop: 6, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {badge(t.status)}
                    {!!t.reaberturas && <span role="alert">Atenção: turma reaberta após encerramento.</span>}
                    {t.pin_hint && <span className="badge">{t.pin_hint}</span>}
                    <span className="badge">{t.chapas.length} chapa(s)</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-outline btn-sm" onClick={() => editar(t)}>Editar</button>
                  {t.status === "ABERTA" && <button className="btn btn-outline btn-sm" onClick={() => encerrar(t)}>Encerrar</button>}
                  <button className="btn btn-outline btn-sm" onClick={() => regenPin(t.id)}>
                    Regerar PIN
                  </button>
                  <button className="btn btn-danger btn-sm" style={{ marginLeft: 24 }} disabled={t.status === "ABERTA"} onClick={() => deletar(t)}>
                    Excluir
                  </button>
                </div>
              </div>

              <div className="grid" style={{ marginTop: 12 }}>
                {t.chapas.map((c) => (
                  <div key={c.id} className="col-6">
                    <div className="card" style={{ boxShadow: "none", background: "var(--bg)" }}>
                      <div style={{ fontWeight: 700, color: "var(--blue-dark)" }}>{c.nome_chapa}</div>
                      <div style={{ color: "var(--muted)", marginTop: 4, fontSize: 13 }}>
                        <div><b>Rep:</b> {c.representante}</div>
                        <div><b>Vice:</b> {c.vice}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
