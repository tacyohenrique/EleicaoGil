const NOME_DO_STATUS: Record<string, string> = {
  NAO_INICIADA: "Não iniciada",
  ABERTA: "Aberta",
  ENCERRADA: "Encerrada"
};

export const nomeDoStatus = (status: string) => NOME_DO_STATUS[status] ?? status;

export const contarVotos = (votos: number) => `${votos} ${votos === 1 ? "voto" : "votos"}`;
