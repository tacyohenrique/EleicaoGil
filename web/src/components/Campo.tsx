import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  rotulo: string;
  ajuda?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
};

/** Campo com o nome ligado a ele, para o clique no texto e para o leitor de tela. */
export function Campo({ rotulo, ajuda, inputRef, ...input }: Props) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>{rotulo}</label>
      <input ref={inputRef} className="input" id={id} aria-describedby={ajuda ? `${id}-ajuda` : undefined} {...input} />
      {ajuda && <div className="ajuda" id={`${id}-ajuda`}>{ajuda}</div>}
    </div>
  );
}
