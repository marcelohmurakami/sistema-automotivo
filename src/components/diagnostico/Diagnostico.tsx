import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ArrowRightCircle,
  CircleCheck,
  LockKeyhole,
  MessageCircleQuestion,
  Send,
  Check,
  ChevronDown,
  Clipboard,
  Pencil,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { Dialogo } from "../Dialogo";
import { supabase } from "../../lib/supabase";
import { especialidades } from "../../lib/especialidades";
import type { Ramo } from "../../lib/ramos";
import type { ContextoOS } from "./AtalhoDiagnostico";
import { AnexosDiagnostico, type Midias } from "./AnexosDiagnostico";
import "./Diagnostico.css";

type Hipotese = { causa: string; indicio: string; verificar: string; correcao: string };
type Resultado = {
  estado: "verificar" | "parar" | "perguntar" | "orientar" | "concluido";
  trechoDecisivo?: string;
  resumo: string;
  primeiroPasso: string;
  hipoteses: Hipotese[];
  perguntas: string[];
};
type Conversa = {
  especialidade?: string;
  equipamento: string;
  sintomas: string;
  diagnostico: Resultado;
  turnos: {
    conclusaoAnterior?: string;
    evidencia?: string;
    perguntas: string[];
    resposta: string;
    equipamento?: string;
    sintomas?: string;
  }[];
};
type Estado = { versao: number; conversa: Conversa | null };
type Props = ContextoOS & {
  oficina: string;
  especialidade: string;
  ramo: Ramo;
  aberto: boolean;
  fechar: () => void;
};
const rotulos = {
  automotivo: "Veículo e modelo",
  assistencia_tecnica: "Equipamento e modelo",
  manutencao_campo: "Equipamento ou instalação",
  limpeza: "Material ou superfície",
};

// Exemplos apenas na interface, sem envio ao modelo.
const exemplos: Record<string, string> = {
  mecanica: "Falha na partida a frio. Código P0301.",
  retifica: "O motor voltou a consumir óleo após a montagem.",
  autoeletrica: "A bateria descarrega após dois dias parado.",
  autocenter: "O volante vibra desde a troca dos pneus.",
  borracharia: "O pneu traseiro direito perde pressão durante a noite.",
  estetica: "Ficaram marcas circulares visíveis ao sol.",
  lava_rapido: "Surgiram marcas brancas no capô depois da secagem.",
  troca_oleo: "Apareceram gotas de óleo após a revisão.",
  acessorios: "A câmera de ré fica sem imagem às vezes.",
  funilaria: "A porta ficou desalinhada após o reparo.",
  assistencia_geral: "O aparelho liga, mas desliga após dez minutos.",
  assistencia_celulares: "A tela não acende ao terminar a chamada.",
  assistencia_informatica:
    "O notebook liga e o monitor externo funciona, mas a tela fica preta.",
  assistencia_eletrodomesticos:
    "A lavadora para antes da centrifugação e fica cheia de água.",
  assistencia_eletronica: "A TV tem som, mas não mostra nem o menu.",
  manutencao_climatizacao: "O ar sai forte, mas o ambiente não esfria.",
  manutencao_eletrica: "As luzes de uma sala piscam no fim da tarde.",
  manutencao_hidraulica: "A vazão caiu só nas torneiras do andar superior.",
  manutencao_equipamentos: "A esteira para sob carga após alguns minutos.",
  manutencao_geral: "O equipamento só falha no turno da tarde.",
  limpeza_residencial: "O piso ficou pegajoso depois de secar.",
  limpeza_comercial: "Surgiram faixas opacas nas áreas de passagem.",
  limpeza_pos_obra: "O porcelanato ficou com uma névoa branca após a obra.",
  limpeza_estofados: "A mancha reapareceu quando o sofá secou.",
  limpeza_vidros: "O vidro ficou com marcas verticais após secar.",
  limpeza_geral: "Surgiu uma mancha circular após a secagem.",
};

function focoSalvo(c: Conversa | null | undefined, ramo: Ramo, padrao: string) {
  const id = c?.especialidade;
  return id && especialidades[id]?.ramo === ramo ? id : padrao;
}

function relatorio(d: Resultado) {
  if (d.estado === "concluido")
    return [
      "Diagnóstico final da IA",
      d.resumo,
      "Evidência relatada\n" + d.trechoDecisivo,
      "Próximo passo\n" + d.primeiroPasso,
      "Para validação do profissional responsável.",
    ].join("\n\n");
  return [
    "Hipóteses da IA para conferência profissional",
    d.resumo,
    d.primeiroPasso,
    ...d.hipoteses.map((h, i) =>
      [
        i + 1 + ". " + h.causa,
        h.indicio,
        "Verificar • " + h.verificar,
        "Se confirmado • " + h.correcao,
      ].join("\n"),
    ),
    ...d.perguntas,
  ].join("\n\n");
}

export default function Diagnostico(p: Props) {
  const [equipamento, equipar] = useState(p.equipamento.slice(0, 180));
  const [sintomas, descrever] = useState(p.sintomas.slice(0, 1200));
  const [testes, registrar] = useState("");
  const [midias, anexar] = useState<Midias>({});
  const [preparando, preparar] = useState(false);
  const temMidia = !!(midias.foto || midias.audio);
  const [estado, guardar] = useState<Estado>();
  const [carregando, carregar] = useState(true);
  const [conflito, desatualizado] = useState(false);
  const [confirmando, confirmar] = useState(false);
  const conversa = estado?.conversa;
  const analise = conversa?.diagnostico;
  const concluido = analise?.estado === "concluido";
  const limite = (conversa?.turnos.length ?? 0) >= 50;
  const [retomando, retomar] = useState(false);
  const [editar, edicao] = useState(true);
  const [ocupado, ocupar] = useState(false);
  const [erro, avisar] = useState("");
  const [copia, copiar] = useState("");
  const atual = useRef<AbortController | null>(null);
  const rascunho = useRef(false);
  const corpo = useRef<HTMLDivElement>(null);
  const formularioResposta = useRef<HTMLFormElement>(null);
  const perguntaId = useId();
  const temPergunta = !!analise?.perguntas.length;
  const [setor, selecionarSetor] = useState(p.especialidade);
  const salvo = focoSalvo(conversa, p.ramo, p.especialidade);
  const rotulo = rotulos[p.ramo];
  const exemplo = "Ex. " + exemplos[setor];
  const fatos = {
    equipamento: equipamento.trim(),
    sintomas: sintomas.trim(),
    testes: testes.trim(),
  };
  const dadosIguais =
    !!conversa &&
    setor === salvo &&
    fatos.equipamento === conversa.equipamento &&
    fatos.sintomas === conversa.sintomas;
  const aplicar = useCallback(
    (novo: Estado, manterResposta = false) => {
      const c = novo.conversa;
      rascunho.current = manterResposta;
      guardar(novo);
      equipar(c?.equipamento ?? p.equipamento.slice(0, 180));
      descrever(c?.sintomas ?? p.sintomas.slice(0, 1200));
      selecionarSetor(focoSalvo(c, p.ramo, p.especialidade));
      if (!manterResposta) {
        registrar("");
        anexar({});
      }
      edicao(!c);
      retomar(manterResposta);
      confirmar(false);
      desatualizado(false);
      avisar("");
      copiar("");
    },
    [p.equipamento, p.sintomas, p.especialidade, p.ramo],
  );

  const recuperar = useCallback(
    async (limparVersao?: number, manterResposta = false) => {
      if (atual.current) return;
      const controlador = new AbortController();
      atual.current = controlador;
      const tempo = window.setTimeout(() => controlador.abort(), 15000);
      carregar(true);
      avisar("");
      try {
        if (!supabase || !navigator.onLine) throw Error();
        const { data, error } = await supabase
          .rpc("conversa_diagnostico_os", {
            p_oficina: p.oficina,
            p_documento: p.documento,
            p_limpar_versao: limparVersao ?? null,
          })
          .abortSignal(controlador.signal);
        if (atual.current !== controlador) return;
        if (error || !data || !Number.isSafeInteger(data.versao)) {
          if (error?.code === "42501") guardar(undefined);
          if (error?.code === "PT409") desatualizado(true);
          throw Error();
        }
        aplicar(data, manterResposta);
      } catch {
        if (atual.current !== controlador) return;
        avisar(
          limparVersao
            ? "Não foi possível confirmar a limpeza. Atualize a conversa."
            : "Não foi possível abrir a conversa. Confira sua conexão e seu acesso à OS.",
        );
        desatualizado(true);
      } finally {
        window.clearTimeout(tempo);
        if (atual.current === controlador) {
          atual.current = null;
          carregar(false);
        }
      }
    },
    [p.oficina, p.documento, aplicar],
  );

  // Consultar a memória somente ao abrir o auxiliar. Preservar rascunhos locais.
  useEffect(() => {
    if (p.aberto && !rascunho.current) void recuperar();
  }, [p.aberto, recuperar]);
  useEffect(
    () => () => {
      atual.current?.abort();
      atual.current = null;
    },
    [],
  );
  // Só acompanha a troca de análise. Digitar, abrir uma causa ou consultar
  // o histórico não deve reposicionar a conversa nem a OS que está por trás.
  useEffect(() => {
    if (!p.aberto || carregando) return;
    const dialogo = corpo.current?.closest("dialog");
    if (!dialogo?.open) return;
    const form = formularioResposta.current;
    const campo = form?.querySelector("textarea");
    const tela = window.visualViewport;
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = suave ? "smooth" : "instant";
    if (!form || !campo) {
      // Na conclusão, mostrar o resultado em vez de procurar o campo de resposta.
      dialogo.scrollTo({ top: 0, behavior });
      return;
    }

    const acompanhar = () => {
      const fundo =
        Math.min(
          dialogo.getBoundingClientRect().bottom,
          tela ? tela.offsetTop + tela.height : window.innerHeight,
        ) - 12;
      const cabecalho = dialogo.querySelector(".dialogo-cabecalho");
      const topo =
        Math.max(
          cabecalho?.getBoundingClientRect().bottom ??
            dialogo.getBoundingClientRect().top,
          tela?.offsetTop ?? 0,
        ) + 8;
      const caixa = form.getBoundingClientRect();
      const fim = caixa.bottom - fundo;
      // Se a tela for curta, prioriza a pergunta e o campo sobre os anexos.
      const minimo = campo.getBoundingClientRect().bottom - fundo;
      const deslocamento = erro
        ? fim
        : Math.min(fim, Math.max(minimo, caixa.top - topo));
      dialogo.scrollBy({ top: deslocamento, behavior });
    };
    const quadro = requestAnimationFrame(() => {
      if (!erro && !conflito && window.matchMedia("(pointer: fine)").matches)
        campo.focus({ preventScroll: true });
      acompanhar();
    });
    const ajustarTeclado = () => {
      if (campo === document.activeElement) acompanhar();
    };
    tela?.addEventListener("resize", ajustarTeclado);
    return () => {
      cancelAnimationFrame(quadro);
      tela?.removeEventListener("resize", ajustarTeclado);
    };
  }, [p.aberto, carregando, analise, editar, retomando, erro, conflito]);
  async function analisar() {
    if (atual.current) return;
    if (!estado || conflito || preparando || limite) return;
    if (dadosIguais && (editar || (!fatos.testes && !temMidia))) return;
    if (!navigator.onLine || !supabase) {
      avisar("Conecte-se à internet para analisar. Os campos continuam preenchidos.");
      return;
    }
    const controlador = new AbortController();
    atual.current = controlador;
    const tempo = window.setTimeout(() => controlador.abort(), 70000);
    ocupar(true);
    avisar("");
    copiar("");
    try {
      const { data, error } = await supabase.functions.invoke("auxiliar-diagnostico", {
        body: {
          oficina: p.oficina,
          documento: p.documento,
          chave: crypto.randomUUID(),
          versao: estado.versao,
          especialidade: setor,
          ...fatos,
          ...(temMidia && { anexos: midias }),
        },
        signal: controlador.signal,
      });
      if (error) {
        if (error.context?.status === 409) desatualizado(true);
        const msg =
          error.context instanceof Response
            ? (await error.context.json().catch(() => null))?.erro
            : "";
        throw Error(
          typeof msg === "string" && msg
            ? msg
            : "Sem resposta da IA. Confira sua conexão e tente de novo.",
        );
      }
      const d = data?.diagnostico as Resultado;
      if (
        !Number.isSafeInteger(data?.versao) ||
        !data?.conversa?.diagnostico ||
        !d?.primeiroPasso ||
        !d.resumo ||
        !Array.isArray(d.hipoteses) ||
        !Array.isArray(d.perguntas)
      )
        throw Error("Resposta incompleta. Revise os dados e tente novamente.");
      aplicar(data);
    } catch (e) {
      avisar(
        controlador.signal.aborted
          ? "A consulta demorou demais. Confira a conexão."
          : e instanceof Error
            ? e.message
            : "Não foi possível concluir a análise.",
      );
    } finally {
      window.clearTimeout(tempo);
      atual.current = null;
      ocupar(false);
    }
  }
  const anexos = p.aberto && (
    <AnexosDiagnostico
      valor={midias}
      alterar={(novo) => {
        rascunho.current = !!(novo.foto || novo.audio || testes || editar);
        anexar(novo);
      }}
      processando={preparar}
      bloqueado={ocupado || conflito}
    />
  );
  const aviso = (
    <>
      {erro && <p role="alert">{erro}</p>}
      {(conflito || !estado) && (
        <button
          type="button"
          className="botao-secundario"
          onClick={() => void recuperar(undefined, !!testes.trim() || temMidia)}
        >
          Atualizar conversa
        </button>
      )}
    </>
  );
  const respostaAtiva =
    !editar &&
    analise &&
    analise.estado !== "parar" &&
    !limite &&
    (!concluido || retomando);
  const resposta = respostaAtiva && (
    <form
      ref={formularioResposta}
      className={
        temPergunta ? "diag-form diag-resposta com-pergunta" : "diag-form diag-resposta"
      }
      onSubmit={(e) => {
        e.preventDefault();
        void analisar();
      }}
    >
      {!temPergunta && !concluido && (
        <p className="diag-pendente" role="status">
          {analise.estado === "verificar"
            ? "Aguardando verificação da causa"
            : "Análise em aberto"}
        </p>
      )}
      {temPergunta && (
        <div key={estado?.versao} className="diag-pergunta" aria-live="polite">
          <span>
            <MessageCircleQuestion size={19} aria-hidden /> Pergunta da IA
          </span>
          <h3 id={perguntaId}>{analise.perguntas.join(" ")}</h3>
        </div>
      )}
      <label>
        {!temPergunta && "Resultado do teste ou nova informação"}
        <textarea
          aria-label={temPergunta ? "Sua resposta" : undefined}
          aria-describedby={temPergunta ? perguntaId : undefined}
          rows={2}
          required={!temMidia}
          maxLength={1000}
          placeholder={
            temPergunta
              ? "Digite sua resposta aqui…"
              : "O que você observou? Informe o resultado para continuar."
          }
          value={testes}
          onChange={(e) => {
            rascunho.current = !!e.target.value || temMidia;
            registrar(e.target.value);
          }}
          disabled={ocupado}
        />
      </label>
      {anexos}
      {aviso}
      <button
        type="submit"
        className="botao-primario"
        aria-busy={ocupado}
        disabled={ocupado || preparando || conflito || (!fatos.testes && !temMidia)}
      >
        <Send size={17} aria-hidden />
        <span aria-live="polite">
          {ocupado
            ? "Analisando…"
            : temPergunta
              ? "Enviar resposta"
              : "Reavaliar diagnóstico"}
        </span>
      </button>
    </form>
  );
  function fechar() {
    confirmar(false);
    p.fechar();
  }
  return (
    <Dialogo
      aberto={p.aberto}
      fechar={fechar}
      classe="diagnostico-os"
      titulo="Diagnóstico com IA"
    >
      <div className="diag-corpo" ref={corpo}>
        <div className="diag-setor">
          {editar && estado && !carregando ? (
            <select
              aria-label="Especialidade do diagnóstico"
              title="Altera apenas o foco da análise"
              value={setor}
              disabled={ocupado || conflito || preparando}
              onChange={(e) => {
                rascunho.current = true;
                selecionarSetor(e.target.value);
              }}
            >
              {Object.entries(especialidades)
                .filter(([, item]) => item.ramo === p.ramo)
                .map(([id, item]) => (
                  <option key={id} value={id}>
                    {item.nome}
                  </option>
                ))}
            </select>
          ) : (
            <span>{especialidades[salvo]?.nome}</span>
          )}
          <span>GPT-6.3 Astra</span>
        </div>
        {carregando ? (
          <p role="status">Abrindo conversa…</p>
        ) : (
          <>
            {!respostaAtiva && aviso}
            {conversa && (
              <details
                key={estado?.versao}
                className="diag-historico"
                onToggle={(e) => {
                  if (!e.currentTarget.open) confirmar(false);
                }}
              >
                <summary>
                  <LockKeyhole size={15} aria-hidden />
                  <span>
                    Relato salvo e histórico · {conversa.turnos.length}{" "}
                    {conversa.turnos.length === 1 ? "análise" : "análises"}
                  </span>
                  <ChevronDown size={17} aria-hidden />
                </summary>
                <ol>
                  {conversa.turnos.map((t, i) => (
                    <li key={i}>
                      {t.conclusaoAnterior && (
                        <p>
                          <strong>Conclusão anterior da IA</strong>
                          <br />
                          {t.conclusaoAnterior}
                        </p>
                      )}
                      {t.perguntas.map((q, j) => (
                        <strong key={j}>{q}</strong>
                      ))}
                      {t.equipamento && <p>{t.equipamento}</p>}
                      {t.sintomas && <p>{t.sintomas}</p>}
                      {t.resposta && <p>{t.resposta}</p>}
                      {t.evidencia && <p>{t.evidencia}</p>}
                    </li>
                  ))}
                </ol>
                {confirmando ? (
                  <>
                    <p>
                      Apagar as respostas e a análise salva desta OS para seu usuário?
                    </p>
                    <div className="diag-acoes">
                      <button
                        type="button"
                        className="botao-secundario"
                        onClick={() => confirmar(false)}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={ocupado || conflito || preparando}
                        className="botao-secundario"
                        onClick={() => void recuperar(estado?.versao)}
                      >
                        Sim, apagar conversa
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={ocupado || conflito || preparando}
                    onClick={() => confirmar(true)}
                  >
                    Limpar conversa
                  </button>
                )}
              </details>
            )}
            {estado &&
              (editar || !analise ? (
                <form
                  className="diag-form"
                  onChange={() => {
                    rascunho.current = true;
                  }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void analisar();
                  }}
                >
                  <label>
                    {rotulo} <small>(opcional)</small>
                    <input
                      maxLength={180}
                      value={equipamento}
                      onChange={(e) => equipar(e.target.value)}
                      disabled={ocupado}
                      autoComplete="off"
                    />
                  </label>
                  <label>
                    {analise ? "Corrigir relato" : "O que está acontecendo?"}
                    <textarea
                      placeholder={exemplo}
                      rows={3}
                      required={!temMidia}
                      minLength={temMidia ? undefined : 8}
                      maxLength={1200}
                      value={sintomas}
                      onChange={(e) => descrever(e.target.value)}
                      disabled={ocupado}
                    />
                  </label>
                  {!analise ? (
                    <label>
                      Testes e resultados <small>(opcional)</small>
                      <textarea
                        rows={2}
                        placeholder="O que já verificou? Quais foram as leituras?"
                        maxLength={1000}
                        value={testes}
                        onChange={(e) => registrar(e.target.value)}
                        disabled={ocupado}
                      />
                    </label>
                  ) : (
                    fatos.testes && (
                      <p>
                        <strong>Resposta em rascunho</strong>
                        <br />
                        {testes}
                      </p>
                    )
                  )}
                  {(!analise || temMidia) && anexos}
                  {!temMidia && (
                    <p className="diag-aviso">
                      Conversa salva para você nesta OS. Remova dados pessoais e senhas
                      antes de enviar à OpenAI.
                    </p>
                  )}
                  {!dadosIguais && (
                    <button
                      type="submit"
                      className="botao-primario"
                      aria-busy={ocupado}
                      disabled={
                        ocupado ||
                        preparando ||
                        conflito ||
                        (!temMidia && fatos.sintomas.length < 8)
                      }
                    >
                      <Sparkles size={17} aria-hidden />
                      <span aria-live="polite">
                        {ocupado
                          ? "Analisando sintomas…"
                          : !analise
                            ? "Analisar sintomas"
                            : fatos.testes || temMidia
                              ? "Enviar correções e resposta"
                              : "Reavaliar diagnóstico"}
                      </span>
                    </button>
                  )}
                  {analise && !ocupado && (
                    <button
                      type="button"
                      className="botao-secundario"
                      onClick={() => {
                        equipar(conversa.equipamento);
                        descrever(conversa.sintomas);
                        selecionarSetor(salvo);
                        rascunho.current = !!testes || temMidia;
                        edicao(false);
                        avisar("");
                      }}
                    >
                      {dadosIguais ? "Voltar à análise" : "Cancelar correções"}
                    </button>
                  )}
                </form>
              ) : (
                <section className="diag-resultado" aria-label="Resultado da análise">
                  <article
                    key={estado.versao}
                    className={"diag-primeiro " + analise.estado}
                  >
                    {concluido ? (
                      <>
                        <div className="diag-passo" role="status">
                          <h3>
                            <CircleCheck size={23} aria-hidden /> Diagnóstico final da
                            IA
                          </h3>
                          <p>{analise.resumo}</p>
                          <small>Conclusão salva nesta OS para sua validação.</small>
                        </div>
                        <div className="diag-conclusao">
                          <h4>Evidência relatada</h4>
                          <blockquote>{analise.trechoDecisivo}</blockquote>
                          <h4>Próximo passo</h4>
                          <p>{analise.primeiroPasso}</p>
                        </div>
                      </>
                    ) : (
                      <div className="diag-passo" role="status">
                        <h3>
                          {analise.estado === "parar" ? (
                            <>
                              <ShieldAlert size={19} aria-hidden /> Análise interrompida
                            </>
                          ) : analise.estado === "perguntar" ? (
                            "Antes de concluir"
                          ) : (
                            <>
                              <ArrowRightCircle size={19} aria-hidden /> Próximo passo
                            </>
                          )}
                        </h3>
                        <p>{analise.primeiroPasso}</p>
                        <small>{analise.resumo}</small>
                      </div>
                    )}
                    {analise.hipoteses.length > 0 && (
                      <div className="diag-lista">
                        <h3>Possíveis causas</h3>
                        {analise.hipoteses.map((h, i) => (
                          <details key={i}>
                            <summary>
                              <span>{i + 1}</span>
                              {h.causa}
                              <ChevronDown size={17} aria-hidden />
                            </summary>
                            <div>
                              <p>{h.indicio}</p>
                              <h4>O que verificar</h4>
                              <p>{h.verificar}</p>
                              <h4>Se a hipótese se confirmar</h4>
                              <p>{h.correcao}</p>
                            </div>
                          </details>
                        ))}
                      </div>
                    )}
                  </article>
                  {limite && analise.estado !== "parar" && (
                    <p className="diag-aviso" role="status">
                      Esta conversa atingiu 50 análises. Para recomeçar, copie a análise
                      e use “Limpar conversa” em “Relato salvo e histórico”.
                    </p>
                  )}
                  {concluido && !respostaAtiva && (
                    <div className="diag-acoes">
                      <button className="botao-primario" type="button" onClick={fechar}>
                        Voltar à OS
                      </button>
                      {!limite && (
                        <button
                          className="botao-secundario"
                          type="button"
                          disabled={conflito}
                          onClick={() => retomar(true)}
                        >
                          Continuar investigação
                        </button>
                      )}
                    </div>
                  )}
                  {resposta}
                  {!concluido && analise.estado !== "parar" && (
                    <p className="diag-aviso">
                      Confirme as hipóteses com o procedimento do fabricante antes de
                      intervir.
                    </p>
                  )}
                  <div className="diag-acoes">
                    {!limite && (
                      <button
                        type="button"
                        className="botao-secundario"
                        disabled={ocupado || conflito || preparando}
                        onClick={() => {
                          edicao(true);
                          avisar("");
                        }}
                      >
                        <Pencil size={16} /> Revisar dados
                      </button>
                    )}
                    {analise.estado !== "parar" && (
                      <button
                        type="button"
                        className="botao-secundario"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(relatorio(analise));
                            copiar("Copiado");
                          } catch {
                            copiar("Selecione o texto para copiar");
                          }
                        }}
                      >
                        {copia === "Copiado" ? (
                          <Check size={17} />
                        ) : (
                          <Clipboard size={17} />
                        )}{" "}
                        {copia || (concluido ? "Copiar diagnóstico" : "Copiar análise")}
                      </button>
                    )}
                  </div>
                </section>
              ))}
          </>
        )}
      </div>
    </Dialogo>
  );
}
