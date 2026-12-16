import { useEffect, useRef, useState } from "react";
import { Camera, Mic, Square } from "lucide-react";
import { erroPublico } from "../lib/supabase";
import { reduzirFoto } from "../lib/capturaAtendimento";
import "../pages/OficinaAgil.css";
type Reconhecimento = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
export function AtendimentoExpresso({
  aplicar,
  compacto = false,
  aoSelecionarFoto,
  aoPrepararFoto,
}: {
  aplicar: (relato: string) => void;
  compacto?: boolean;
  aoSelecionarFoto?: (imagem: string | null) => void;
  aoPrepararFoto?: (preparando: boolean) => void;
}) {
  const [texto, setTexto] = useState(""),
    [foto, setFoto] = useState(""),
    [erro, setErro] = useState(""),
    [gravando, setGravando] = useState(false),
    [aviso, setAviso] = useState("");
  const voz = useRef<Reconhecimento | null>(null);
  const fotoAtual = useRef(0);
  useEffect(() => () => voz.current?.abort(), []);
  function ditar() {
    setErro("");
    if (gravando) {
      voz.current?.stop();
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => Reconhecimento;
      webkitSpeechRecognition?: new () => Reconhecimento;
    };
    const C = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!C) {
      setErro(
        "Ditado indisponível neste navegador. Use o microfone do teclado do celular ou digite abaixo.",
      );
      return;
    }
    const r = new C();
    voz.current = r;
    r.lang = "pt-BR";
    r.continuous = false;
    r.interimResults = false;
    r.onresult = (e) =>
      setTexto((t) =>
        (t + " " + Array.from(e.results, (x) => x[0].transcript).join(" "))
          .trim()
          .slice(0, 3000),
      );
    r.onerror = () => {
      setErro(
        "Não foi possível ouvir. Confira a permissão do microfone ou use o teclado.",
      );
      setGravando(false);
    };
    r.onend = () => setGravando(false);
    try {
      r.start();
      setGravando(true);
    } catch {
      setErro("Não foi possível iniciar o ditado.");
    }
  }
  return (
    <details
      className={`agil-detalhes ${compacto ? "atendimento-expresso-compacto" : ""}`}
    >
      <summary>Ditar ou digitar relato</summary>
      <label>
        Relato rápido
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={3000}
          rows={3}
          placeholder="Ex.: cliente relata barulho ao frear; conferir pastilhas dianteiras…"
        />
      </label>
      <div className="agil-acoes">
        <button type="button" className="botao-secundario" onClick={ditar}>
          {gravando ? <Square size={16} /> : <Mic size={16} />}{" "}
          {gravando ? "Parar ditado" : "Ditar relato"}
        </button>
        <button
          type="button"
          className="botao-secundario"
          disabled={!texto.trim()}
          onClick={() => {
            aplicar(texto);
            setAviso("Relato incluído. Confira os dados abaixo.");
          }}
        >
          Usar relato
        </button>
      </div>
      <small>
        O ditado pode usar o serviço de voz do navegador. Você inicia e para a gravação.
      </small>
      {aoSelecionarFoto && (
        <label>
          <span>
            <Camera size={16} /> Foto do atendimento
          </span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const versaoFoto = ++fotoAtual.current;
              aoPrepararFoto?.(true);
              setErro("");
              try {
                const reduzida = await reduzirFoto(f);
                if (versaoFoto !== fotoAtual.current) return;
                setFoto(reduzida);
                aoSelecionarFoto?.(reduzida);
              } catch (e) {
                if (versaoFoto === fotoAtual.current) setErro(erroPublico(e));
              } finally {
                if (versaoFoto === fotoAtual.current) {
                  aoPrepararFoto?.(false);
                }
              }
            }}
          />
        </label>
      )}
      {foto && (
        <div className="agil-fotos">
          <img src={foto} alt="Foto selecionada para conferência" />
          <button
            type="button"
            className="botao-secundario"
            onClick={() => {
              fotoAtual.current++;
              setFoto("");
              aoSelecionarFoto?.(null);
              aoPrepararFoto?.(false);
            }}
          >
            Remover foto
          </button>
          {aoSelecionarFoto && <small>Esta foto será anexada à OS ao salvar.</small>}
        </div>
      )}
      {erro && (
        <p role="alert" className="agil-alerta">
          {erro}
        </p>
      )}
      {aviso && <p role="status">{aviso}</p>}
    </details>
  );
}
