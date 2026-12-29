/** Urna liberada nesta aba. Sem `token`, continua presa na votação e espera o PIN do mesário. */
export type SessaoDaUrna = { turmaId: number; token: string | null };

const SESSAO = "urna_sessao";
const TURMA = "urna_turma";

export function lerSessao(): SessaoDaUrna | null {
  try {
    const sessao = JSON.parse(sessionStorage.getItem(SESSAO) ?? "null");
    return Number.isInteger(sessao?.turmaId) ? sessao : null;
  } catch {
    return null;
  }
}

export function guardarSessao(sessao: SessaoDaUrna | null) {
  if (sessao) sessionStorage.setItem(SESSAO, JSON.stringify(sessao));
  else sessionStorage.removeItem(SESSAO);
}

export const lerTurma = () => Number(localStorage.getItem(TURMA)) || null;

export function guardarTurma(turmaId: number | null) {
  if (turmaId) localStorage.setItem(TURMA, String(turmaId));
  else localStorage.removeItem(TURMA);
}
