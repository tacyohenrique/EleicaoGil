import { useEffect, useRef, useState } from "react";
import { api, ApiError, mensagemDeErro } from "../../api/client";
import { Situacao } from "../../components/Situacao";
import { contarChapas, nomeDoStatus } from "../../textos";
import type { Turma } from "../../types";
import { PainelMesario, type Acao } from "./PainelMesario";
import { guardarTurma, lerTurma, type SessaoDaUrna } from "./sessao";
import { Votacao } from "./Votacao";

type IniciarResp = { token: string; cooldownSeconds: number; remainingSeconds: number };

/** Tempo mínimo do "Voto registrado!", mesmo com a espera entre votos desligada */
const AVISO_MINIMO_SEGUNDOS = 2;

const ERROS_DO_MESARIO = {
  INVALID_PIN: "PIN incorreto. Confira o número da turma.",
  TURMA_ENCERRADA: "Esta turma já foi encerrada."
};

/** Impede o botão voltar de sair da votação. */
function usePrenderNaTela(presa: boolean) {
  useEffect(() => {
    if (!presa) return;
    const segurar = () => window.history.pushState(window.history.state, "");
    segurar();
    window.addEventListener("popstate", segurar);
    return () => window.removeEventListener("popstate", segurar);
  }, [presa]);
}

type Props = { sessao: SessaoDaUrna | null; onSessao: (sessao: SessaoDaUrna | null) => void };

export default function Urna({ sessao, onSessao }: Props) {
  const [turmas, setTurmas] = useState<Turma[] | null>(null);
  const [turmaId, setTurmaId] = useState(() => sessao?.turmaId ?? lerTurma());
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [painelAberto, setPainelAberto] = useState(false);

  const votoPendente = useRef<{ chapaId: number; codigo: string } | null>(null);
  const [escolhida, setEscolhida] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [votoConfirmado, setVotoConfirmado] = useState(false);
  const [espera, setEspera] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [fim, setFim] = useState(0);
  const som = useRef<HTMLAudioElement | null>(null);

  const turma = turmas?.find((t) => t.id === turmaId);
  usePrenderNaTela(Boolean(sessao));

  useEffect(() => {
    som.current = new Audio("/sounds/confirma-urna.mp3");
    void carregar();
  }, []);

  function tocarSom() {
    if (!som.current) return;
    som.current.currentTime = 0;
    som.current.play().catch(() => {});
  }

  async function carregar() {
    try {
      const lista = await api<Turma[]>("/public/turmas");
      setTurmas(lista);
      setErro(null);
      if (!sessao) return;
      const atual = lista.find((t) => t.id === sessao.turmaId);
      if (!atual || atual.status === "ENCERRADA") sair("A votação desta turma foi encerrada.");
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }

  function aguardar(total: number, segundos = total) {
    setDuracao(total);
    setEspera(segundos);
    setFim(segundos > 0 ? Date.now() + segundos * 1000 : 0);
  }

  useEffect(() => {
    if (!fim) return;
    const timer = window.setInterval(() => {
      const segundos = Math.max(0, Math.ceil((fim - Date.now()) / 1000));
      setEspera(segundos);
      if (!segundos) {
        setVotoConfirmado(false);
        setFim(0);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [fim]);

  function limparVotacao() {
    votoPendente.current = null;
    setEscolhida(null);
    setVotoConfirmado(false);
    aguardar(0);
  }

  function sair(aviso: string) {
    limparVotacao();
    onSessao(null);
    setErro(null);
    setMsg(aviso);
    if (document.fullscreenElement) void document.exitFullscreen();
  }

  /** A pessoa continua na tela de votação, mas só o mesário consegue seguir. */
  function pedirPin(aviso: string) {
    limparVotacao();
    if (sessao) onSessao({ ...sessao, token: null });
    setErro(aviso);
  }

  async function agir(acao: Acao, pin: string) {
    if (!turmaId) return null;
    try {
      const resp = await api<IniciarResp>(`/urna/${acao}`, {
        method: "POST",
        body: JSON.stringify({ turmaId, pin })
      });
      setPainelAberto(false);
      setMsg(null);
      setErro(null);
      if (acao === "iniciar") {
        limparVotacao();
        onSessao({ turmaId, token: resp.token });
        aguardar(resp.cooldownSeconds, resp.remainingSeconds);
        // Nem todo navegador deixa. A tela de votação funciona do mesmo jeito.
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
      if (acao === "reiniciar") sair("Votação pausada. Para continuar, abra o painel e digite o PIN.");
      if (acao === "encerrar") sair("Votação encerrada.");
      if (acao === "reabrir") setMsg("Turma reaberta. Abra o painel e inicie a votação para liberar a urna.");
      void atualizarTurmas();
      return null;
    } catch (e) {
      void atualizarTurmas();
      return mensagemDeErro(e, ERROS_DO_MESARIO);
    }
  }

  /** Atualiza a situação sem mostrar erro: a ação que veio antes já deu certo ou já explicou a falha. */
  async function atualizarTurmas() {
    await api<Turma[]>("/public/turmas").then(setTurmas, () => {});
  }

  async function confirmarVoto() {
    if (enviando || !sessao?.token || espera > 0 || !escolhida) return;
    setErro(null);
    setEnviando(true);
    try {
      votoPendente.current ??= { chapaId: escolhida, codigo: codigoDoVoto() };
      const voto = await api<{ cooldownSeconds: number; remainingSeconds: number }>("/urna/votar", {
        method: "POST",
        headers: { Authorization: `Bearer ${sessao.token}` },
        body: JSON.stringify(votoPendente.current)
      });
      votoPendente.current = null;
      tocarSom();
      setEscolhida(null);
      setVotoConfirmado(true);
      aguardar(Math.max(voto.cooldownSeconds, AVISO_MINIMO_SEGUNDOS), Math.max(voto.remainingSeconds ?? voto.cooldownSeconds, AVISO_MINIMO_SEGUNDOS));
    } catch (e) {
      tratarFalhaDoVoto(e);
    } finally {
      setEnviando(false);
    }
  }

  function tratarFalhaDoVoto(e: unknown) {
    const { codigo = "", dados = {} } = e instanceof ApiError ? e : {};
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) votoPendente.current = null;
    switch (codigo) {
      case "COOLDOWN":
        setEscolhida(null);
        return aguardar(dados.cooldownSeconds ?? 1, dados.remainingSeconds ?? 1);
      case "PIN_TROCADO":
        return pedirPin("O PIN desta turma mudou. O voto não foi registrado.");
      case "UNAUTHENTICATED":
        return pedirPin("O tempo da urna acabou. O voto não foi registrado.");
      case "TURMA_NAO_ABERTA":
        return pedirPin("A votação foi pausada. O voto não foi registrado.");
      case "TURMA_ENCERRADA":
      case "NOT_FOUND":
        void atualizarTurmas();
        return sair("A votação desta turma foi encerrada. O último voto não foi registrado.");
      case "INVALID_CHAPA":
        setEscolhida(null);
        void atualizarTurmas();
        return setErro("As chapas mudaram. Escolha de novo.");
      default:
        return setErro("Confira a conexão e toque em Confirmar voto novamente. O mesmo voto só será contado uma vez.");
    }
  }

  function escolherTurma(id: number | null) {
    setTurmaId(id);
    guardarTurma(id);
    setMsg(null);
    setErro(null);
  }

  const painel = painelAberto && turma && (
    <PainelMesario
      turma={turma}
      presa={Boolean(sessao)}
      liberada={Boolean(sessao?.token)}
      onAcao={agir}
      onFechar={() => setPainelAberto(false)}
    />
  );

  if (sessao && turma) {
    return (
      <>
        <Votacao
          turma={turma}
          liberada={Boolean(sessao.token)}
          escolhida={escolhida}
          onEscolher={id => { if (!votoPendente.current) setEscolhida(id); }}
          onConfirmar={confirmarVoto}
          enviando={enviando}
          votoConfirmado={votoConfirmado}
          espera={espera}
          duracao={duracao}
          erro={erro}
          onMesario={() => setPainelAberto(true)}
        />
        {painel}
      </>
    );
  }

  if (sessao) {
    return (
      <main className="container">
        {erro ? (
          <div className="error row" role="alert">
            {erro}
            <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Tentar de novo</button>
          </div>
        ) : <p className="page-subtitle">Abrindo a votação...</p>}
      </main>
    );
  }

  return (
    <main className="container">
      <div className="card pilha">
        <div className="row">
          <div>
            <h1 className="page-title">Urna</h1>
            <p className="page-subtitle">Mesário: escolha a turma e libere a votação com o PIN.</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={carregar}>Atualizar</button>
        </div>

        {erro && <div className="error" role="alert">{erro}</div>}
        {msg && <div className="success" role="status">{msg}</div>}

        <div>
          <label htmlFor="turma">Turma</label>
          <select id="turma" className="input" value={turma ? turma.id : ""}
            onChange={(e) => escolherTurma(Number(e.target.value) || null)}>
            <option value="">{turmas || erro ? "Selecione..." : "Carregando..."}</option>
            {turmas?.map((t) => (
              <option key={t.id} value={t.id}>{t.nome} ({t.periodo}): {nomeDoStatus(t.status)}</option>
            ))}
          </select>
        </div>

        <div className="row">
          {turma ? (
            <div className="marcas">
              <Situacao status={turma.status} />
              <span className="page-subtitle">{contarChapas(turma.chapas.length)}</span>
            </div>
          ) : (
            <span className="page-subtitle">Nenhuma turma selecionada.</span>
          )}
          <button type="button" className="btn btn-primary" onClick={() => setPainelAberto(true)} disabled={!turma}>
            Painel do mesário
          </button>
        </div>

        {turma && (
          <ul className="conferir-chapas">
            {turma.chapas.map((c) => (
              <li key={c.id}><b>{c.nome_chapa}</b>: {c.representante} e {c.vice}</li>
            ))}
          </ul>
        )}
      </div>
      {painel}
    </main>
  );
}

function codigoDoVoto() {
  // A urna também roda em HTTP na rede local, onde randomUUID pode não estar disponível.
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
