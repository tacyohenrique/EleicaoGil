import { useState } from "react";
import { api, authHeader } from "../../api/client";
import { Campo } from "../../components/Campo";
import { useSessaoAdmin } from "./sessao";

// O número no fim obriga o navegador a buscar a logo nova
const enderecoDaLogo = () => `/uploads/logo.png?t=${Date.now()}`;

export default function AdminBranding() {
  const { explicar } = useSessaoAdmin();
  const [logoUrl, setLogoUrl] = useState<string | null>(enderecoDaLogo);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function remover() {
    setBusy(true);
    setErro(null);
    try {
      await api("/admin/branding/logo", { method: "DELETE", headers: authHeader() });
      setLogoUrl(null);
      window.dispatchEvent(new CustomEvent("logo-atualizada", { detail: null }));
      setMsg("Logo removida.");
    } catch (e) { setErro(explicar(e)); }
    finally { setBusy(false); }
  }

  async function enviar(file: File) {
    setErro(null);
    setMsg(null);
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      await api("/admin/branding/logo", { method: "POST", headers: authHeader(), body });
      setMsg("Logo atualizada.");
      const url = enderecoDaLogo();
      setLogoUrl(url);
      window.dispatchEvent(new CustomEvent("logo-atualizada", { detail: url }));
    } catch (e) {
      setErro(explicar(e, {
        FILE_TOO_LARGE: "A imagem passa de 3 MB. Escolha uma menor.",
        INVALID_FILE_TYPE: "Tipo de arquivo inválido. Envie PNG, JPG ou WEBP."
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container">
      <div className="card pilha">
        <div>
          <h1 className="page-title">Logo</h1>
          <p className="page-subtitle">Ela aparece no topo do site.</p>
        </div>

        {erro && <div className="error" role="alert">{erro}</div>}
        {msg && <div className="success" role="status">{msg}</div>}

        <div className="logo-atual">
          {logoUrl
            ? <img src={logoUrl} alt="Logo atual" onError={() => setLogoUrl(null)} />
            : <span className="page-subtitle">Sem logo</span>}
        </div>

        {logoUrl && <button type="button" disabled={busy} onClick={remover}>Remover logo</button>}
        <Campo rotulo="Escolher imagem" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
          ajuda="PNG, JPG ou WEBP de até 3 MB. Imagem quadrada, como 512x512, fica melhor."
          onChange={(e) => {
            const arquivo = e.target.files?.[0];
            e.target.value = "";
            if (arquivo) void enviar(arquivo);
          }} />
      </div>
    </main>
  );
}
