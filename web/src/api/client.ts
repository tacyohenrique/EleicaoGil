export const API_BASE = import.meta.env.VITE_API_URL || "/api";

/** Falha de um pedido. `codigo` diz o motivo e `status` é 0 quando o servidor nem respondeu. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    readonly dados: { retryAfterSeconds?: number; remainingSeconds?: number; cooldownSeconds?: number } = {}
  ) {
    super(codigo);
  }
}

async function pedir(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new ApiError(0, "SEM_CONEXAO");
  }
  if (res.ok) return res;
  // Quando a API cai, quem responde é o nginx, em HTML
  const dados = await res.json().catch(() => null);
  throw new ApiError(res.status, dados?.error ?? (res.status === 413 ? "FILE_TOO_LARGE" : "SERVIDOR_FORA"), dados ?? {});
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string") headers.set("Content-Type", "application/json");
  const res = await pedir(path, { ...init, headers });
  return (await res.json().catch(() => {
    throw new ApiError(res.status, "SERVIDOR_FORA");
  })) as T;
}

const TEXTOS: Record<string, string> = {
  SEM_CONEXAO: "Sem conexão com o servidor. Confira a rede e tente de novo.",
  UNAUTHENTICATED: "Sua sessão venceu. Entre de novo.",
  FILE_TOO_LARGE: "Arquivo grande demais.",
  NOT_FOUND: "Esta turma não existe mais. Atualize a página."
};

/** Explica a falha para a pessoa. `textos` troca ou completa os motivos de cada tela. */
export function mensagemDeErro(erro: unknown, textos: Record<string, string> = {}) {
  const foraDoAr = "O servidor não conseguiu responder. Tente de novo em instantes.";
  if (!(erro instanceof ApiError)) return foraDoAr;
  if (erro.codigo === "TOO_MANY_ATTEMPTS") {
    return `Muitas tentativas erradas. Espere ${erro.dados.retryAfterSeconds ?? 60} segundos e tente de novo.`;
  }
  return (
    textos[erro.codigo] ??
    TEXTOS[erro.codigo] ??
    (erro.status >= 400 && erro.status < 500 ? "Não deu certo. Confira os dados e tente de novo." : foraDoAr)
  );
}

export function authHeader(): Record<string, string> {
  const token = localStorage.getItem("admin_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function parseFilenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  // content-disposition: attachment; filename="file.pdf"
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(disposition);
  const raw = (m?.[1] || m?.[2] || "").trim();
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// Download (ex.: PDF) mantendo Authorization (window.open não envia header).
export async function downloadWithAuth(path: string, fallbackFilename: string) {
  const res = await pedir(path, { headers: authHeader() });
  const blob = await res.blob();
  const filename = parseFilenameFromDisposition(res.headers.get("content-disposition")) || fallbackFilename;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
