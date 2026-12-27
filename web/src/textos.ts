import type { Turma } from "./types";

const NOME_DO_STATUS: Record<Turma["status"], string> = {
  NAO_INICIADA: "Não iniciada",
  ABERTA: "Aberta",
  ENCERRADA: "Encerrada"
};

export const nomeDoStatus = (status: Turma["status"]) => NOME_DO_STATUS[status];

const contar = (total: number, nome: string) => `${total} ${nome}${total === 1 ? "" : "s"}`;
export const contarVotos = (total: number) => contar(total, "voto");
export const contarChapas = (total: number) => contar(total, "chapa");
