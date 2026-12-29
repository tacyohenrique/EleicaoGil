import { useState, type FormEvent } from "react";
import { api, authHeader } from "../../api/client";
import { Campo } from "../../components/Campo";
import { useSessaoAdmin } from "./sessao";

const CONFIRMACAO = "ZERAR ELEICAO";

export default function AdminZerar() {
  const { explicar } = useSessaoAdmin();
  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [adminResetPin, setAdminResetPin] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function zerar(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setErr(null);
    setMsg(null);

    if (confirmText !== CONFIRMACAO) {
      setErr(`Digite exatamente: ${CONFIRMACAO}`);
      return;
    }
    if (!confirm("CONFIRMAÇÃO 1/2: Você tem certeza que deseja ZERAR TODOS OS VOTOS?")) return;
    if (!confirm("CONFIRMAÇÃO 2/2: Esta ação é irreversível. Confirmar novamente?")) return;

    setLoading(true);
    try {
      await api<{ ok: true }>("/admin/zerar", {
        method: "POST",
        headers: authHeader(),
        body: JSON.stringify({ confirmText, password, adminResetPin })
      });
      setMsg("Eleição zerada. Os votos foram apagados e as turmas voltaram para “Não iniciada”.");
      setPassword("");
      setAdminResetPin("");
      setConfirmText("");
    } catch (e) {
      setErr(explicar(e, {
        RESET_NOT_CONFIGURED: "O PIN administrativo ainda não foi definido na configuração do servidor (ADMIN_RESET_PIN). Nada foi apagado.",
        RESET_PIN_INVALID: "PIN administrativo incorreto. Nada foi apagado.",
        PASSWORD_INVALID: "Senha incorreta. Nada foi apagado."
      }));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <form className="card card-perigo pilha" onSubmit={zerar}>
        <div>
          <h1 className="page-title">Zerar eleição</h1>
          <p className="page-subtitle">
            Apaga todos os votos e volta as turmas para “Não iniciada”. Turmas e chapas continuam.
            Fica registrado quem zerou e quando.
          </p>
        </div>

        <Campo rotulo={`Digite ${CONFIRMACAO}`} autoComplete="off" required
          value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
        <Campo rotulo="PIN administrativo" type="password" inputMode="numeric" autoComplete="off" required
          ajuda="É o PIN definido na configuração do servidor, e não o da urna."
          value={adminResetPin} onChange={(e) => setAdminResetPin(e.target.value)} />
        <Campo rotulo="Sua senha de administração" type="password" autoComplete="current-password" required
          value={password} onChange={(e) => setPassword(e.target.value)} />

        {err && <div className="error" role="alert">{err}</div>}
        {msg && <div className="success" role="status">{msg}</div>}

        <button type="submit" className="btn btn-danger" aria-disabled={loading}>
          {loading ? "Zerando…" : "Zerar eleição"}
        </button>
      </form>
    </main>
  );
}
