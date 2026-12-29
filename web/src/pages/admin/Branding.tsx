import { useEffect, useState } from "react";

export default function AdminBranding() {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/public/branding").then(r => r.json()).then(b => setLogoUrl(b.logoUrl)).catch(() => setErro("Falha ao consultar a logo."));
  }, []);

  async function remover() {
    setBusy(true);
    setErro(null);
    try {
      const resp = await fetch("/api/admin/branding/logo", { method: "DELETE",
        headers: { Authorization: `Bearer ${localStorage.getItem("admin_token")}` } });
      if (!resp.ok) throw new Error();
      setLogoUrl(null);
      window.dispatchEvent(new CustomEvent("logo-atualizada", { detail: null }));
      setMsg("Logo removida.");
    } catch { setErro("Falha ao remover a logo."); }
    finally { setBusy(false); }
  }

  async function enviar(file: File) {
    setErro(null);
    setMsg(null);
    setBusy(true);
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error("A logo deve ter no máximo 3 MB.");
      const fd = new FormData();
      fd.append("file", file);

      const token = localStorage.getItem("admin_token") || "";
      const resp = await fetch(`/api/admin/branding/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd
      });

      if (!resp.ok) {
        const j = await resp.json().catch(() => ({}));
        throw new Error(JSON.stringify(j || { error: "UPLOAD_FAILED" }));
      }

      setMsg("Logo atualizada com sucesso.");
      const { logoUrl } = await resp.json();
      setLogoUrl(logoUrl);
      window.dispatchEvent(new CustomEvent("logo-atualizada", { detail: logoUrl }));
    } catch (e: any) {
      setErro(parseApiError(e?.message || "Falha ao enviar logo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Logo (Admin)</h2>
        <div style={{ color: "var(--muted)", fontSize: 13 }}>
          Envie uma imagem PNG, JPG ou WEBP de até 3 MB.
        </div>

        {erro ? (
          <div className="error" style={{ marginTop: 10 }}>
            {erro}
          </div>
        ) : null}
        {msg ? (
          <div className="success" style={{ marginTop: 10 }}>
            {msg}
          </div>
        ) : null}

        <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
          <div
            style={{
              width: 90,
              height: 90,
              border: "1px solid var(--border)",
              borderRadius: 12,
              overflow: "hidden",
              background: "#fff"
            }}
          >
            {logoUrl && <img src={logoUrl} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
          </div>

          <div style={{ flex: 1, minWidth: 260 }}>
            {logoUrl && <button disabled={busy} onClick={remover}>Remover logo</button>}
            <label>Selecionar arquivo</label>
            <input
              className="input"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void enviar(f);
              }}
            />
            <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 6 }}>
              Dica: use uma imagem quadrada (ex.: 512x512) para melhor resultado.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function parseApiError(raw: string) {
  try {
    const j = JSON.parse(raw);
    if (j?.error === "NO_FILE") return "Nenhum arquivo foi enviado.";
    if (j?.error === "INVALID_FILE_TYPE") return "Tipo de arquivo inválido. Envie PNG/JPG/WEBP.";
    return j?.error || raw;
  } catch {
    return raw;
  }
}
