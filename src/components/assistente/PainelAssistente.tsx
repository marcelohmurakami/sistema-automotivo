import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  ChartNoAxesCombined,
  ClipboardList,
  FileText,
  LayoutGrid,
  PackageSearch,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAcesso } from "../../auth/contexto";
import { ramos } from "../../lib/ramos";
import type { Resposta } from "./acoes";
import { autorizado } from "./preparo";
import { prepararFormulario, type Previa } from "./preparo";
import type { Pedido } from "../../../supabase/functions/assistente-geral/contrato.ts";
import "./PainelAssistente.css";

type Turno = { pergunta: string; resultado?: Resposta; erro?: string; abriu?: boolean };
type Rapido = "financeiro" | "operacao" | "estoque";
const atalhos = [
  ["operacao", "Ver pendências", LayoutGrid],
  ["financeiro", "Resultado do mês", ChartNoAxesCombined],
  ["estoque", "O que repor?", PackageSearch],
] as const;
function memoria(turnos: Turno[]) {
  const textos: string[] = [];
  for (const t of turnos.slice(-4).reverse()) {
    if (!t.resultado) continue;
    const resposta = t.abriu
      ? "Formulário aberto para conferência."
      : (t.resultado.contexto ?? t.resultado.texto);
    const par = ["Usuário: " + t.pergunta, "Assistente: " + resposta.slice(0, 1700)];
    if ([...par, ...textos].join("").length > 4400) break;
    textos.unshift(...par);
  }
  return textos;
}

export default function PainelAssistente({
  aberto,
  fechar,
}: {
  aberto: boolean;
  fechar: () => void;
}) {
  const a = useAcesso(),
    o = a.oficina!;
  const navegar = useNavigate();
  const cache = useQueryClient();
  const gravando = useRef(false);
  const [salvando, salvar] = useState(false);
  const [falha, avisar] = useState("");
  const dialogo = useRef<HTMLDialogElement>(null),
    lista = useRef<HTMLDivElement>(null),
    campo = useRef<HTMLTextAreaElement>(null);
  const atual = useRef<AbortController | null>(null);
  const [mensagem, digitar] = useState(""),
    [turnos, mostrar] = useState<Turno[]>([]);
  const ocupado =
    salvando || (!!turnos.length && !turnos.at(-1)?.resultado && !turnos.at(-1)?.erro);
  const ramo = o.ramo || "automotivo";
  const exemplo = {
    automotivo: "Gol, troca de óleo por R$ 120",
    assistencia_tecnica: "celular, troca da tela por R$ 250",
    manutencao_campo: "ar-condicionado, revisão por R$ 180",
    limpeza: "escritório, limpeza por R$ 150",
  }[ramo];
  useEffect(() => {
    const d = dialogo.current!;
    if (!aberto) {
      d.close();
      return;
    }
    d.showModal();
    // A janela já está disponível mesmo se a rede demorar a trazer as consultas.
    void import("./acoes").catch(() => {});
    if (!matchMedia("(pointer:coarse)").matches) campo.current?.focus();
    const v = window.visualViewport;
    const ajustar = () => {
      if (!v) return;
      d.style.setProperty("--altura-ia", v.height + "px");
      d.style.setProperty("--topo-ia", v.offsetTop + "px");
      if (lista.current) lista.current.scrollTop = lista.current.scrollHeight;
    };
    ajustar();
    v?.addEventListener("resize", ajustar);
    return () => {
      v?.removeEventListener("resize", ajustar);
      d.close();
    };
  }, [aberto]);
  useEffect(() => () => atual.current?.abort(), []);
  useEffect(() => {
    if (!aberto || !lista.current) return;
    lista.current.scrollTop = lista.current.scrollHeight;
  }, [aberto, turnos, falha]);
  async function gravar(p: Previa) {
    if (gravando.current || atual.current) return;
    gravando.current = true;
    salvar(true);
    avisar("");
    try {
      const { confirmar } = await import("./confirmar");
      const resultado = await confirmar(a, p);
      mostrar((lista) =>
        lista.map((t) =>
          t.resultado?.previa?.chave === p.chave
            ? { ...t, resultado: { ...resultado, linhas: t.resultado.linhas } }
            : t,
        ),
      );
      for (const key of ["os", "orcamentos", "mapa-oficina", "servicos"]) {
        void cache.invalidateQueries({ queryKey: [key] });
      }
    } catch {
      avisar(
        "Não consegui confirmar a gravação. Consulte a lista antes de tentar novamente. Se o veículo já tiver uma OS aberta, use a existente.",
      );
    } finally {
      gravando.current = false;
      salvar(false);
    }
  }
  function sugerir(texto: string) {
    digitar(texto);
    campo.current?.focus();
  }
  async function enviar(texto: string, rapido?: Rapido) {
    const pergunta = texto.trim();
    if (!pergunta || atual.current || gravando.current) return;
    avisar("");
    const controle = new AbortController();
    atual.current = controle;
    const anteriores = turnos.slice(-29);
    mostrar([...anteriores, { pergunta }]);
    digitar("");
    try {
      const { interpretar, atender } = await import("./acoes");
      if (controle.signal.aborted) return;
      const p: Pedido = rapido
        ? {
            acao: rapido,
            resposta: "",
            busca: "",
            periodo: "mes",
            cliente: "",
            bem: "",
            motor: "",
            observacao: "",
            desconto: 0,
            percentual: false,
            itens: [],
          }
        : await interpretar(o.id, pergunta, memoria(anteriores), controle.signal);
      const resultado = await atender(a, p, controle.signal);
      if (!controle.signal.aborted) mostrar([...anteriores, { pergunta, resultado }]);
    } catch (e) {
      if (!controle.signal.aborted)
        mostrar([
          ...anteriores,
          {
            pergunta,
            erro:
              e instanceof Error &&
              /^(IA |Não |A |Este |Resposta |Saldo |Assistente |Conecte|Mensagem |Confira |Preciso |Sessão |Entre )/.test(
                e.message,
              )
                ? e.message
                : "Não consegui atender agora. Confira o acesso e tente novamente.",
          },
        ]);
    } finally {
      if (atual.current === controle) atual.current = null;
    }
  }
  function limpar() {
    if (gravando.current) return;
    avisar("");
    atual.current?.abort();
    atual.current = null;
    mostrar([]);
    sugerir("");
  }
  function ir(rota: string) {
    fechar();
    navegar(rota);
  }
  function submeter(e: FormEvent) {
    e.preventDefault();
    void enviar(mensagem);
  }
  return (
    <dialog
      className="patio-chat"
      ref={dialogo}
      aria-labelledby="patio-ia-titulo"
      onCancel={(e) => {
        e.preventDefault();
        fechar();
      }}
      onClick={(e) => {
        if (e.target === dialogo.current) fechar();
      }}
    >
      <div className="ia-cabeca">
        <span className="ia-marca">
          <Sparkles size={22} aria-hidden />
        </span>
        <div>
          <strong id="patio-ia-titulo">Assistente Pátio</strong>
          <small>{o.nome}</small>
        </div>
        {!!turnos.length && (
          <button
            type="button"
            aria-label="Nova conversa"
            disabled={salvando}
            title="Nova conversa"
            onClick={limpar}
          >
            <Plus size={20} />
          </button>
        )}
        <button type="button" aria-label="Fechar assistente" onClick={fechar}>
          <X size={21} />
        </button>
      </div>
      <div
        className="ia-historico"
        ref={lista}
        role="log"
        aria-label="Conversa com o assistente"
        aria-live="polite"
      >
        {!turnos.length && (
          <section className="ia-inicio">
            <h2>Como posso ajudar?</h2>
            <p>Peça uma tarefa ou consulte os dados da empresa.</p>
            <div className="ia-sugestoes">
              {autorizado(a, "orcamento") && (
                <button
                  type="button"
                  onClick={() => sugerir("Crie um orçamento para ")}
                >
                  <FileText />
                  Criar orçamento
                  <ArrowUpRight />
                </button>
              )}
              {autorizado(a, "os") && (
                <button type="button" onClick={() => sugerir("Abra uma OS para ")}>
                  <ClipboardList />
                  Abrir {ramos[ramo].atendimento.toLowerCase()}
                  <ArrowUpRight />
                </button>
              )}
              {atalhos.map(
                ([acao, label, Icon]) =>
                  autorizado(a, acao) && (
                    <button
                      type="button"
                      key={acao}
                      onClick={() => void enviar(label, acao)}
                    >
                      <Icon />
                      {label}
                      <ArrowUpRight />
                    </button>
                  ),
              )}
            </div>
            <div className="ia-exemplo">
              {autorizado(a, "orcamento") ? (
                <>
                  <small>Exemplo de pedido</small>“Orçamento para Ana, {exemplo} e 5% de
                  desconto.”
                </>
              ) : (
                "Experimente perguntar como organizar os próximos atendimentos."
              )}
            </div>
          </section>
        )}
        {turnos.map(({ pergunta, resultado: r, erro, abriu }, i) => (
          <div key={i} className="ia-turno">
            <div className="ia-usuario">{pergunta}</div>
            {!r && !erro ? (
              <span role="status" className="ia-espera">
                <Sparkles size={16} /> Trabalhando…
              </span>
            ) : erro ? (
              <div role="alert" className="ia-retorno">
                {erro}
                <button type="button" onClick={() => sugerir(pergunta)}>
                  Rever pedido
                </button>
              </div>
            ) : (
              r && (
                <div className="ia-retorno">
                  {r.titulo && <strong>{r.titulo}</strong>}
                  {r.linhas && (
                    <dl>
                      {r.linhas.map(([k, v], j) => (
                        <div key={j}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {abriu ? "Formulário aberto para conferência." : r.texto}
                  {r.links?.map((l) => (
                    <button key={l.rota} type="button" onClick={() => ir(l.rota)}>
                      {l.texto}
                      <ArrowUpRight size={17} />
                    </button>
                  ))}
                  {r.previa && !abriu && i === turnos.length - 1 && (
                    <>
                      {falha && <span role="alert">{falha}</span>}
                      {r.previa.completa && (
                        <button
                          className="ia-confirmar"
                          type="button"
                          disabled={salvando}
                          onClick={() => void gravar(r.previa!)}
                        >
                          {salvando
                            ? "Salvando…"
                            : r.previa.tipo === "os"
                              ? "Confirmar e abrir OS"
                              : "Confirmar e salvar orçamento"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={salvando || !!falha}
                        className={r.previa.completa ? "" : "ia-confirmar"}
                        onClick={() => {
                          const rota = prepararFormulario(a, r.previa!);
                          mostrar(
                            turnos.map((t, j) => (i === j ? { ...t, abriu: true } : t)),
                          );
                          ir(rota);
                        }}
                      >
                        Revisar {r.previa.tipo === "os" ? "OS" : "orçamento"}
                        <ArrowUpRight size={18} />
                      </button>
                    </>
                  )}
                </div>
              )
            )}
          </div>
        ))}
      </div>
      <form className="ia-redator" onSubmit={submeter}>
        <div>
          <textarea
            rows={2}
            maxLength={1600}
            ref={campo}
            aria-label="Pedido ao assistente"
            placeholder="O que você precisa?"
            value={mensagem}
            onChange={(e) => digitar(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                !matchMedia("(pointer:coarse)").matches
              ) {
                e.preventDefault();
                void enviar(mensagem);
              }
            }}
          />
          <button
            type="submit"
            disabled={ocupado || !mensagem.trim()}
            aria-label="Enviar pedido"
          >
            <ArrowUp size={21} />
          </button>
        </div>
        <small>Revise antes de salvar. Evite enviar dados sensíveis.</small>
      </form>
    </dialog>
  );
}
