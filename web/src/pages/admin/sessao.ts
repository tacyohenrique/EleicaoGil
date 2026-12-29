import { useNavigate } from "react-router-dom";
import { ApiError, mensagemDeErro } from "../../api/client";

const CHAVE = "admin_token";

export const adminEntrou = () => Boolean(localStorage.getItem(CHAVE));
export const guardarAdmin = (token: string) => localStorage.setItem(CHAVE, token);

export function useSessaoAdmin() {
  const nav = useNavigate();

  function sair(aviso?: string) {
    localStorage.removeItem(CHAVE);
    nav("/admin/login", { replace: true, state: aviso ? { aviso } : null });
  }

  /** Texto para mostrar na tela. Se a sessão venceu, leva ao login e devolve null. */
  function explicar(erro: unknown, textos?: Record<string, string>) {
    if (erro instanceof ApiError && erro.codigo === "UNAUTHENTICATED") {
      sair("Sua sessão venceu. Entre de novo.");
      return null;
    }
    return mensagemDeErro(erro, textos);
  }

  return { sair, explicar };
}
