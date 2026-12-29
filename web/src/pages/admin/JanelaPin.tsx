import { useRef, useState } from "react";
import { Janela } from "../../components/Janela";

type Props = { titulo: string; turma: string; pin: string; onFechar: () => void };

/** O PIN só aparece uma vez, por isso fica na tela até a pessoa fechar. */
export function JanelaPin({ titulo, turma, pin, onFechar }: Props) {
  const [aviso, setAviso] = useState("");
  const campo = useRef<HTMLInputElement>(null);

  async function copiar() {
    let copiou = false;
    try {
      await navigator.clipboard.writeText(pin);
      copiou = true;
    } catch {
      // Na rede da escola o endereço é http, e aí o navegador só aceita o jeito antigo
      campo.current?.select();
      copiou = document.execCommand("copy");
    }
    setAviso(copiou ? "PIN copiado." : "Não deu para copiar. Anote o número.");
  }

  return (
    <Janela titulo={titulo} descricao={`${turma}. Anote agora: ele não aparece de novo.`} onFechar={onFechar}>
      <div className="pin-novo">
        <input ref={campo} className="input" readOnly value={pin} aria-label="PIN da urna"
          onFocus={(e) => e.target.select()} />
        <button type="button" className="btn btn-primary" data-foco onClick={copiar}>Copiar PIN</button>
      </div>
      <p className="ajuda" role="status">{aviso}</p>
    </Janela>
  );
}
