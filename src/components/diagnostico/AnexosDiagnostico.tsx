import { useEffect, useRef, useState } from "react";
import { ImagePlus, Mic, FileAudio, Square, X } from "lucide-react";
import { reduzirFoto } from "../../lib/capturaAtendimento";
import { maxSegundos, prepararAudio } from "./audioDiagnostico";

export type Midias = { foto?: string; audio?: string };
type Props = {
  valor: Midias;
  alterar: (novo: Midias) => void;
  processando: (v: boolean) => void;
  bloqueado: boolean;
};
export function AnexosDiagnostico({ valor, alterar, processando, bloqueado }: Props) {
  const foto = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLInputElement>(null);
  const tarefa = useRef<AbortController | null>(null);
  const gravador = useRef<MediaRecorder | null>(null);
  const [segundos, marcar] = useState<number | null>(null);
  const [pendente, aguardar] = useState(false);
  const [erro, avisar] = useState("");
  const indisponivel = bloqueado || pendente;
  useEffect(
    () => () => {
      tarefa.current?.abort();
      tarefa.current = null;
      processando(false);
    },
    [processando],
  );

  async function executar(
    tipo: keyof Midias,
    criar: (s: AbortSignal) => Promise<string>,
  ) {
    if (tarefa.current || bloqueado) return;
    const controle = new AbortController();
    tarefa.current = controle;
    avisar("");
    processando(true);
    aguardar(true);
    try {
      const url = await criar(controle.signal);
      if (!controle.signal.aborted) alterar({ ...valor, [tipo]: url });
    } catch (e) {
      if (!controle.signal.aborted)
        avisar(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : "Não foi possível abrir o arquivo. Tente outro.",
        );
    } finally {
      if (tarefa.current === controle) {
        tarefa.current = null;
        marcar(null);
        processando(false);
        aguardar(false);
      }
    }
  }

  async function gravar(sinal: AbortSignal) {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
      throw Error(
        "Gravação indisponível neste navegador. Escolha um arquivo de áudio.",
      );
    let fluxo: MediaStream;
    try {
      fluxo = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      throw Error(
        "Não foi possível acessar o microfone. Confira a permissão ou escolha um áudio.",
      );
    }
    const liberar = () => fluxo.getTracks().forEach((t) => t.stop());
    let arquivo: Blob;
    try {
      sinal.throwIfAborted();
      const rec = new MediaRecorder(fluxo);
      gravador.current = rec;
      arquivo = await new Promise<Blob>((resolve, reject) => {
        const partes: Blob[] = [];
        const fim = () => {
          if (rec.state !== "inactive") rec.stop();
          liberar();
        };
        const limpar = () => {
          clearTimeout(limite);
          clearInterval(relogio);
          sinal.removeEventListener("abort", fim);
        };
        rec.ondataavailable = (e) => partes.push(e.data);
        rec.onstop = () => {
          limpar();
          resolve(new Blob(partes, { type: rec.mimeType }));
        };
        rec.onerror = () => {
          limpar();
          reject(Error("A gravação falhou. Tente novamente."));
        };
        rec.start();
        marcar(0);
        const limite = setTimeout(fim, maxSegundos * 1000);
        const relogio = setInterval(
          () => marcar((t) => (t === null ? null : Math.min(t + 1, maxSegundos))),
          1000,
        );
        sinal.addEventListener("abort", fim, { once: true });
      });
    } finally {
      liberar();
      gravador.current = null;
      if (!sinal.aborted) marcar(null);
    }
    sinal.throwIfAborted();
    return prepararAudio(arquivo, true);
  }
  function escolher(input: HTMLInputElement, tipo: keyof Midias) {
    const arquivo = input.files?.[0];
    input.value = "";
    if (arquivo)
      void executar(tipo, () =>
        tipo === "foto" ? reduzirFoto(arquivo, "diagnostico") : prepararAudio(arquivo),
      );
  }
  function remover(tipo: keyof Midias) {
    avisar("");
    const novo = { ...valor };
    delete novo[tipo];
    alterar(novo);
  }
  return (
    <div className="diag-midias">
      <input
        ref={foto}
        hidden
        type="file"
        accept="image/*"
        aria-label="Arquivo de imagem"
        onChange={(e) => escolher(e.currentTarget, "foto")}
      />
      <input
        ref={audio}
        hidden
        type="file"
        accept="audio/*"
        aria-label="Arquivo de áudio"
        onChange={(e) => escolher(e.currentTarget, "audio")}
      />
      {valor.foto && (
        <div className="diag-previa">
          <img src={valor.foto} alt="Foto selecionada" />
          <button
            type="button"
            aria-label="Remover foto"
            disabled={indisponivel}
            onClick={() => remover("foto")}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {valor.audio && (
        <div className="diag-previa">
          <audio
            controls
            preload="metadata"
            src={valor.audio}
            aria-label="Ouvir áudio selecionado"
          />
          <button
            type="button"
            aria-label="Remover áudio"
            disabled={indisponivel}
            onClick={() => remover("audio")}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {segundos !== null ? (
        <button
          type="button"
          className="botao-secundario diag-gravando"
          onClick={() => {
            if (gravador.current?.state === "recording") gravador.current.stop();
          }}
        >
          <Square size={15} fill="currentColor" aria-hidden /> Parar gravação ·{" "}
          {segundos}s / {maxSegundos}s
        </button>
      ) : pendente ? (
        <small role="status">Preparando anexo…</small>
      ) : (
        <div className="diag-anexar">
          {!valor.foto && (
            <button
              type="button"
              disabled={indisponivel}
              onClick={() => foto.current?.click()}
            >
              <ImagePlus size={17} aria-hidden />
              Foto
            </button>
          )}
          {!valor.audio && (
            <>
              <button
                type="button"
                disabled={indisponivel}
                onClick={() => audio.current?.click()}
              >
                <FileAudio size={17} aria-hidden />
                Áudio
              </button>
              <button
                type="button"
                disabled={indisponivel}
                title="Gravar até 15 segundos"
                onClick={() => void executar("audio", gravar)}
              >
                <Mic size={17} aria-hidden />
                Gravar
              </button>
            </>
          )}
        </div>
      )}
      {erro && <p role="alert">{erro}</p>}
      {(valor.audio || valor.foto) && (
        <small>
          A OpenAI recebe os anexos. Na conversa fica só o resumo. Evite dados pessoais.
        </small>
      )}
    </div>
  );
}
