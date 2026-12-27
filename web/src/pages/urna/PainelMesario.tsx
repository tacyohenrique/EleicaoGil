import { useRef, useState, type FormEvent } from "react";
import { Campo } from "../../components/Campo";
import { Janela } from "../../components/Janela";
import type { Turma } from "../../types";

export type Acao = "iniciar" | "reiniciar" | "reabrir" | "encerrar";

const CONFIRMAR: Partial<Record<Acao, string>> = {
  reabrir: "Reabrir turma? Os votos já computados serão mantidos.",
  encerrar: "Encerrar votação? Não será mais possível votar."
};

type Props = {
  turma: Turma;
  /** A tela de votação está aberta nesta urna */
  presa: boolean;
  liberada: boolean;
  /** Devolve o texto do erro, ou null se deu certo */
  onAcao: (acao: Acao, pin: string) => Promise<string | null>;
  onFechar: () => void;
};

export function PainelMesario({ turma, presa, liberada, onAcao, onFechar }: Props) {
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  const encerrada = turma.status === "ENCERRADA";
  // Enter no PIN faz a ação principal. Encerrar fica só no botão.
  const principal: Acao = encerrada ? "reabrir" : liberada ? "reiniciar" : "iniciar";
  const nomes: Record<Acao, string> = {
    iniciar: turma.status === "ABERTA" ? "Retomar votação" : "Iniciar votação",
    reiniciar: "Sair da votação",
    reabrir: "Reabrir votação",
    encerrar: "Encerrar votação"
  };

  async function agir(acao: Acao) {
    if (ocupado) return;
    if (!pin.trim()) {
      setErro("Digite o PIN da turma.");
      campo.current?.focus();
      return;
    }
    const pergunta = CONFIRMAR[acao];
    if (pergunta && !window.confirm(pergunta)) return;

    setErro(null);
    setOcupado(true);
    const falha = await onAcao(acao, pin.trim());
    if (!falha) return;
    setOcupado(false);
    setErro(falha);
    campo.current?.select();
  }

  const botao = (acao: Acao, classe: string) => (
    <button type="button" className={`btn ${classe}`} aria-disabled={ocupado} onClick={() => agir(acao)}>
      {nomes[acao]}
    </button>
  );

  return (
    <Janela titulo="Painel do mesário" descricao={`${turma.nome} (${turma.periodo})`} onFechar={onFechar}>
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); void agir(principal); }}>
        <Campo
          rotulo="PIN da turma"
          inputRef={campo}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="000000"
          data-foco
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          aria-invalid={Boolean(erro)}
        />
        {erro && <div className="error" role="alert">{erro}</div>}
        <div className="acoes">
          <button type="submit" className="btn btn-primary" aria-disabled={ocupado}>
            {ocupado ? "Conferindo…" : nomes[principal]}
          </button>
          {presa && !liberada && !encerrada && botao("reiniciar", "btn-outline")}
          {!encerrada && botao("encerrar", "btn-danger")}
        </div>
      </form>
    </Janela>
  );
}
