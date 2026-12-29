import { nomeDoStatus } from "../textos";
import type { Turma } from "../types";

const CLASSE: Record<Turma["status"], string> = {
  NAO_INICIADA: "badge-wait",
  ABERTA: "badge-open",
  ENCERRADA: "badge-closed"
};

export function Situacao({ status }: { status: Turma["status"] }) {
  return <span className={`badge ${CLASSE[status]}`}>{nomeDoStatus(status)}</span>;
}
