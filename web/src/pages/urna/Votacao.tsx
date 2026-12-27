import { useEffect, useRef } from "react";
import type { Turma } from "../../types";

type Props = {
  turma: Turma;
  liberada: boolean;
  escolhida: number | null;
  onEscolher: (chapaId: number) => void;
  onConfirmar: () => void;
  enviando: boolean;
  votoConfirmado: boolean;
  /** Segundos até a próxima pessoa poder votar */
  espera: number;
  duracao: number;
  erro: string | null;
  onMesario: () => void;
};

/** Tela que a pessoa vê para votar: só as chapas, o botão e a saída do mesário. */
export function Votacao(props: Props) {
  const { turma, liberada, escolhida, enviando, votoConfirmado, espera, duracao, erro } = props;
  const titulo = useRef<HTMLHeadingElement>(null);
  const esperando = espera > 0;
  const nomeEscolhida = turma.chapas.find((c) => c.id === escolhida)?.nome_chapa;

  // A tela troca inteira a cada voto. Sem isto, o teclado perderia o lugar.
  useEffect(() => titulo.current?.focus(), [esperando, liberada]);

  let chamada = "Escolha uma chapa";
  if (!liberada) chamada = "Chame o mesário";
  else if (votoConfirmado) chamada = "Voto registrado!";
  else if (esperando) chamada = "Aguarde o próximo voto";

  return (
    <main className="votacao">
      <header className="votacao-topo">
        <strong>{turma.nome}</strong>
        <button type="button" className="btn btn-outline btn-sm" onClick={props.onMesario} disabled={enviando}>
          Mesário
        </button>
      </header>

      <div className={`votacao-corpo ${esperando || !liberada ? "votacao-aviso" : ""}`}>
        {votoConfirmado && <div className="votacao-certo" aria-hidden>✓</div>}
        <h1 ref={titulo} tabIndex={-1}>{chamada}</h1>
        {/* Fica sempre na página, para o leitor de tela perceber a troca */}
        <p role="status" className="so-leitor">
          {votoConfirmado ? "Voto registrado!" : liberada && !esperando ? "Urna liberada para votar." : ""}
        </p>
        {erro && <div className="error" role="alert">{erro}</div>}

        {!liberada && <p>A urna precisa do PIN da turma para continuar.</p>}

        {liberada && esperando && (
          <>
            <p>Próxima pessoa em {espera}s</p>
            <div className="votacao-barra" aria-hidden>
              <div style={{ width: `${Math.min(100, (espera / Math.max(1, duracao)) * 100)}%` }} />
            </div>
          </>
        )}

        {liberada && !esperando && (
          <fieldset className="chapas" disabled={enviando}>
            <legend className="so-leitor">Chapas</legend>
            {turma.chapas.map((c) => (
              <label key={c.id} className={`urna-chapa ${escolhida === c.id ? "selected" : ""}`}>
                <input
                  type="radio"
                  name="chapa"
                  checked={escolhida === c.id}
                  onChange={() => props.onEscolher(c.id)}
                  aria-labelledby={`chapa-${c.id}`}
                  aria-describedby={`chapa-${c.id}-nomes`}
                />
                <span className="urna-chapa-title" id={`chapa-${c.id}`}>{c.nome_chapa}</span>
                <span id={`chapa-${c.id}-nomes`}>
                  <span className="urna-cargo">Representante</span>{" "}
                  <span className="urna-nome">{c.representante}</span>{" "}
                  <span className="urna-cargo">Vice</span>{" "}
                  <span className="urna-nome">{c.vice}</span>
                </span>
                <span className="urna-hint" aria-hidden>
                  {escolhida === c.id ? "✓ Selecionada" : "Toque para selecionar"}
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </div>

      {liberada && !esperando && (
        <footer className="votacao-confirmar">
          <span>{nomeEscolhida ?? "Nenhuma chapa selecionada"}</span>
          <button
            type="button"
            className="btn btn-primary big"
            onClick={props.onConfirmar}
            disabled={!escolhida}
            aria-disabled={enviando}
          >
            {enviando ? "Registrando…" : "Confirmar voto"}
          </button>
        </footer>
      )}
    </main>
  );
}
