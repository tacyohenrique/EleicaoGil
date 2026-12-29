import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type Props = { titulo: string; descricao?: string; onFechar: () => void; children: ReactNode };

/**
 * O <dialog> do navegador prende o foco, fecha com Esc e devolve o foco a quem abriu.
 * Quem tiver `data-foco` começa focado. O autoFocus do React roda antes de a janela abrir.
 */
export function Janela({ titulo, descricao, onFechar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const dialogo = ref.current!;
    dialogo.showModal();
    dialogo.querySelector<HTMLElement>("[data-foco]")?.focus();
    return () => dialogo.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={id}
      aria-describedby={descricao ? `${id}-descricao` : undefined}
      onClose={() => { if (ref.current && !ref.current.open) onFechar(); }}
    >
      <div className="row modal-topo">
        <h2 id={id}>{titulo}</h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={onFechar}>Fechar</button>
      </div>
      {descricao && <p className="page-subtitle" id={`${id}-descricao`}>{descricao}</p>}
      {children}
    </dialog>
  );
}
