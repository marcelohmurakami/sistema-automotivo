import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Search, Wallet } from "lucide-react";
import { useAcesso } from "../auth/contexto";
import { Dialogo } from "../components/Dialogo";
import { ContaFichaCliente } from "../components/ContaFichaCliente";
import { dinheiro } from "../lib/formatacao";
import { erroPublico } from "../lib/supabase";
import { novoId } from "../lib/uuid";
import { useBuscaDebounced } from "../lib/useBuscaDebounced";
import { useContasBancarias } from "../lib/useContasBancarias";
import { atualizarIntegracoes } from "../lib/atualizarIntegracoes";
import {
  preverAbatimento,
  valorConta,
  type ContaCliente,
  type EntradaConta,
  type RecebimentoConta,
} from "../lib/contaCorrenteCliente";
import {
  consultarContaCliente,
  listarContasClientes,
  receberContaCliente,
  estornarRecebimentoCliente,
} from "../services/contaCorrenteCliente";
import { formas, hoje } from "../services/financeiro";
import "./ContasClientes.css";
const dataBR = (data: string) => data.slice(0, 10).split("-").reverse().join("/");

export function ContasClientes() {
  const a = useAcesso();
  const [params, setParams] = useSearchParams();
  const cliente = params.get("cliente");
  if (a.oficina?.perfil === "staff")
    return <p>Seu acesso não permite consultar contas.</p>;
  return (
    <main className="contas-clientes">
      {cliente ? (
        <>
          <button className="botao-texto" onClick={() => setParams({})}>
            <ArrowLeft size={18} /> Todas as contas
          </button>
          <DetalheConta key={`${a.oficina?.id}:${cliente}`} cliente={cliente} />
        </>
      ) : (
        <ListaContas abrir={(id) => setParams({ cliente: id })} />
      )}
    </main>
  );
}
function ListaContas({ abrir }: { abrir: (id: string) => void }) {
  const a = useAcesso();
  const [busca, setBusca] = useState(""),
    [filtro, setFiltro] = useState("saldo"),
    [pagina, setPagina] = useState(0);
  const termo = useBuscaDebounced(busca);
  const q = useQuery({
    queryKey: ["contas-clientes", a.demo, a.oficina!.id, termo, filtro, pagina],
    queryFn: ({ signal }) =>
      listarContasClientes(a, termo, termo ? "todas" : filtro, pagina, signal),
    staleTime: 15000,
  });
  return (
    <>
      <header>
        <h1>Contas dos clientes</h1>
        <p>Receba um valor e abata nas cobranças do cliente.</p>
      </header>
      <section className="conta-painel">
        <div className="conta-filtros">
          <label className="conta-busca">
            <span>Buscar cliente</span>
            <span>
              <Search size={19} />
              <input
                value={busca}
                maxLength={120}
                placeholder="Nome ou telefone"
                onChange={(e) => {
                  setBusca(e.target.value);
                  setPagina(0);
                }}
              />
            </span>
          </label>
          <label>
            Exibir
            <select
              value={filtro}
              onChange={(e) => {
                setFiltro(e.target.value);
                setPagina(0);
              }}
            >
              <option value="saldo">Com saldo ou crédito</option>
              <option value="abertas">Falta receber</option>
              <option value="credito">Com crédito</option>
              <option value="todas">Todos os clientes</option>
            </select>
          </label>
        </div>
        {q.isPending ? (
          <p role="status">Consultando contas…</p>
        ) : q.isError ? (
          <Erro erro={q.error} repetir={() => void q.refetch()} />
        ) : (
          <>
            <div className="conta-lista">
              {q.data.itens.map((c) => (
                <button key={c.id} className="conta-linha" onClick={() => abrir(c.id)}>
                  <span>
                    <strong>{c.nome}</strong>
                    <small>
                      {c.documentos
                        ? `${c.documentos} cobrança${c.documentos === 1 ? "" : "s"} em aberto`
                        : "Sem cobranças em aberto"}
                    </small>
                  </span>
                  <span>
                    <small>Falta receber</small>
                    <strong>{dinheiro(c.aberto_centavos)}</strong>
                  </span>
                  {c.credito_centavos > 0 && (
                    <span className="conta-credito">
                      <small>Crédito</small>
                      <strong>{dinheiro(c.credito_centavos)}</strong>
                    </span>
                  )}
                  <ArrowRight size={19} />
                </button>
              ))}
            </div>
            {!q.data.itens.length && (
              <p>
                Nenhuma conta encontrada. Busque um cliente para registrar um
                recebimento.
              </p>
            )}
            {q.data.total > 30 && (
              <nav className="conta-paginacao" aria-label="Páginas das contas">
                <button
                  className="botao-secundario"
                  disabled={!pagina}
                  onClick={() => setPagina((p) => p - 1)}
                >
                  Anterior
                </button>
                <span>
                  Página {pagina + 1} de {Math.ceil(q.data.total / 30)}
                </span>
                <button
                  className="botao-secundario"
                  disabled={(pagina + 1) * 30 >= q.data.total}
                  onClick={() => setPagina((p) => p + 1)}
                >
                  Próxima
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </>
  );
}
function Erro({ erro, repetir }: { erro: unknown; repetir: () => void }) {
  return (
    <div role="alert">
      <p>{erroPublico(erro)}</p>
      <button className="botao-secundario" onClick={repetir}>
        Tentar novamente
      </button>
    </div>
  );
}

function DetalheConta({ cliente }: { cliente: string }) {
  const a = useAcesso(),
    qc = useQueryClient();
  const [receber, setReceber] = useState(false),
    [pdf, setPdf] = useState(false),
    [estorno, setEstorno] = useState<RecebimentoConta | null>(null),
    [aviso, setAviso] = useState("");
  const key = ["conta-cliente", a.demo, a.oficina!.id, cliente];
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => consultarContaCliente(a, cliente, signal),
    staleTime: 0,
  });
  const { contas } = useContasBancarias();
  if (q.isPending) return <p role="status">Abrindo conta…</p>;
  if (q.isError) return <Erro erro={q.error} repetir={() => void q.refetch()} />;
  const conta = q.data;
  const atualizou = (dados?: ContaCliente) => {
    if (dados) qc.setQueryData(key, dados);
    void atualizarIntegracoes(qc);
  };
  return (
    <>
      <header className="conta-cabecalho">
        <div>
          <span>Conta do cliente</span>
          <h1>{conta.cliente.nome}</h1>
          <Link to={`/clientes?cliente=${encodeURIComponent(cliente)}`}>
            Ver cadastro
          </Link>
        </div>
        <button className="botao-primario" onClick={() => setReceber(true)}>
          <Wallet size={19} /> Registrar recebimento
        </button>
      </header>
      {aviso && (
        <p className="conta-sucesso" role="status">
          <CheckCircle2 size={18} />
          {aviso}
        </p>
      )}
      <div className="conta-saldos">
        <div>
          <span>Falta receber</span>
          <strong>{dinheiro(conta.aberto_centavos)}</strong>
        </div>
        <div className="conta-credito">
          <span>Crédito disponível</span>
          <strong>{dinheiro(conta.credito_centavos)}</strong>
          <small>Usado automaticamente nas cobranças mais antigas.</small>
        </div>
      </div>
      <section className="conta-painel">
        <header className="conta-secao">
          <h2>Cobranças</h2>
          {conta.aberto_centavos > 0 && (
            <button className="botao-secundario" onClick={() => setPdf(true)}>
              Gerar conta em PDF
            </button>
          )}
        </header>
        <div className="conta-documentos">
          {conta.documentos.map((d) => (
            <div className="conta-documento" key={d.id}>
              <div>
                <strong>OS #{d.numero}</strong>
                <small>
                  {dataBR(d.data)}
                  {d.descricao && ` · ${d.descricao}`}
                </small>
              </div>
              <dl>
                <div>
                  <dt>Total</dt>
                  <dd>{dinheiro(d.total_centavos)}</dd>
                </div>
                <div>
                  <dt>Pago</dt>
                  <dd>{dinheiro(d.pago_centavos)}</dd>
                </div>
                <div>
                  <dt>{d.aberto_centavos ? "Em aberto" : "Quitada"}</dt>
                  <dd className={d.aberto_centavos ? "" : "conta-credito"}>
                    {d.aberto_centavos ? (
                      dinheiro(d.aberto_centavos)
                    ) : (
                      <CheckCircle2 size={19} />
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
        {!conta.documentos.length && (
          <p>
            Nenhuma cobrança nesta conta. Você pode receber um adiantamento para os
            próximos serviços.
          </p>
        )}
      </section>
      <section className="conta-painel">
        <h2>Recebimentos pela conta</h2>
        {conta.recebimentos.length >= 100 && (
          <p>Exibindo os 100 recebimentos mais recentes.</p>
        )}
        {!conta.recebimentos.length ? (
          <p>
            Nenhum recebimento pela conta. Os pagamentos feitos diretamente nas OS já
            estão incluídos nos valores acima.
          </p>
        ) : (
          conta.recebimentos.map((r) => (
            <details key={r.id} className="conta-recebimento">
              <summary>
                <span>
                  <strong>{dinheiro(r.valor_centavos)}</strong>
                  <small>
                    {dataBR(r.data)} · {formas[r.forma] || r.forma} ·{" "}
                    {contas[r.conta] || r.conta}
                  </small>
                </span>
                <span>
                  {r.estornado_em
                    ? "Estornado"
                    : r.valor_centavos > r.aplicado_centavos
                      ? `${dinheiro(r.valor_centavos - r.aplicado_centavos)} em crédito`
                      : "Aplicado"}
                </span>
              </summary>
              <div>
                {r.observacao && <p>{r.observacao}</p>}
                {r.aplicacoes.map((x, i) => (
                  <p key={i}>
                    {x.descricao} · <strong>{dinheiro(x.valor_centavos)}</strong>
                    {x.estornado_em ? " · Estornado" : ""}
                  </p>
                ))}
                {r.estornado_em ? (
                  <p>Estorno: {r.motivo_estorno}</p>
                ) : (
                  <button className="botao-texto" onClick={() => setEstorno(r)}>
                    Estornar recebimento
                  </button>
                )}
              </div>
            </details>
          ))
        )}
      </section>
      {receber && (
        <ReceberConta
          conta={conta}
          fechar={() => setReceber(false)}
          atualizar={() => q.refetch()}
          concluir={(r) => {
            atualizou(r);
            setReceber(false);
            setAviso(
              "Recebimento registrado. A conta e as cobranças foram atualizadas.",
            );
          }}
        />
      )}
      {estorno && (
        <EstornarConta
          recebimento={estorno}
          fechar={() => setEstorno(null)}
          concluir={() => {
            atualizou();
            setEstorno(null);
            setAviso("Recebimento estornado e cobranças atualizadas.");
          }}
        />
      )}
      {pdf && (
        <ContaFichaCliente
          cliente={cliente}
          nome={conta.cliente.nome}
          fechar={() => setPdf(false)}
        />
      )}
    </>
  );
}

function ReceberConta({
  conta,
  fechar,
  concluir,
  atualizar,
}: {
  conta: ContaCliente;
  fechar: () => void;
  concluir: (r: ContaCliente) => void;
  atualizar: () => Promise<unknown>;
}) {
  const a = useAcesso(),
    { ativas } = useContasBancarias();
  const [valor, setValor] = useState(""),
    [usarCredito, setUsarCredito] = useState(false),
    [escolher, setEscolher] = useState(false),
    [ids, setIds] = useState<string[]>([]);
  const [forma, setForma] = useState("pix"),
    [banco, setBanco] = useState("banco"),
    [data, setData] = useState(hoje),
    [taxa, setTaxa] = useState("0"),
    [obs, setObs] = useState("");
  const [busy, setBusy] = useState(false),
    [erro, setErro] = useState(""),
    [confirmacao, setConfirmacao] = useState<EntradaConta | null>(null);
  const trava = useRef(false),
    envio = useRef<{ assinatura: string; chave: string } | null>(null);
  const centavos = usarCredito ? 0 : valorConta(valor),
    cartao = ["credito", "debito"].includes(forma);
  const previo = preverAbatimento(
    conta,
    Number.isFinite(centavos) ? centavos : 0,
    escolher ? ids : null,
  );
  function preparar(e: FormEvent) {
    e.preventDefault();
    setErro("");
    const fee = cartao ? valorConta(taxa) : 0;
    if (
      !Number.isFinite(centavos) ||
      (!usarCredito && centavos <= 0) ||
      !Number.isFinite(fee) ||
      fee < 0 ||
      (centavos > 0 && fee >= centavos) ||
      (!centavos && fee) ||
      (escolher && !ids.length)
    ) {
      setErro("Confira o valor recebido, a taxa e as cobranças selecionadas.");
      return;
    }
    const campos = {
      valor: centavos,
      data,
      conta: banco,
      forma,
      taxa: fee,
      observacao: obs,
      selecionados: escolher ? ids : null,
      assinatura: conta.assinatura,
    };
    const assinatura = JSON.stringify(campos);
    if (envio.current?.assinatura !== assinatura)
      envio.current = { assinatura, chave: novoId() };
    setConfirmacao({ ...campos, chave: envio.current.chave });
  }
  async function salvar() {
    if (trava.current || !confirmacao) return;
    trava.current = true;
    setBusy(true);
    setErro("");
    try {
      concluir(await receberContaCliente(a, conta.cliente.id, confirmacao));
    } catch (e) {
      setErro(erroPublico(e));
      if ((e as { code?: string }).code === "PT409") {
        setConfirmacao(null);
        await atualizar();
      }
    } finally {
      trava.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialogo
      aberto
      titulo={confirmacao ? "Conferir recebimento" : `Receber de ${conta.cliente.nome}`}
      fechar={() => {
        if (!busy) fechar();
      }}
      classe="conta-receber-dialogo"
    >
      <form
        className="conta-receber"
        onSubmit={
          confirmacao
            ? (e) => {
                e.preventDefault();
                void salvar();
              }
            : preparar
        }
      >
        <fieldset disabled={busy}>
          {!confirmacao && (
            <>
              <label>
                Quanto o cliente pagou?
                <input
                  autoFocus
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0,00"
                  value={valor}
                  disabled={usarCredito}
                  onChange={(e) => setValor(e.target.value)}
                />
              </label>
              {conta.credito_centavos > 0 && (
                <label className="conta-checkbox">
                  <input
                    type="checkbox"
                    checked={usarCredito}
                    onChange={(e) => setUsarCredito(e.target.checked)}
                  />{" "}
                  Usar só o crédito disponível ({dinheiro(conta.credito_centavos)})
                </label>
              )}
              {!usarCredito && (
                <div className="conta-form-grid">
                  <label>
                    Forma
                    <select value={forma} onChange={(e) => setForma(e.target.value)}>
                      {Object.entries(formas).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Conta
                    <select value={banco} onChange={(e) => setBanco(e.target.value)}>
                      {Object.entries(ativas).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <label className="conta-checkbox">
                <input
                  type="checkbox"
                  checked={escolher}
                  onChange={(e) => setEscolher(e.target.checked)}
                />{" "}
                Escolher OS específicas
              </label>
              {escolher && (
                <div className="conta-selecao">
                  {conta.documentos
                    .filter((d) => d.aberto_centavos > 0)
                    .map((d) => (
                      <label className="conta-checkbox" key={d.id}>
                        <input
                          type="checkbox"
                          checked={ids.includes(d.id)}
                          onChange={(e) =>
                            setIds((at) =>
                              e.target.checked
                                ? [...at, d.id]
                                : at.filter((id) => id !== d.id),
                            )
                          }
                        />
                        <span>
                          OS #{d.numero} · {dataBR(d.data)}
                          <small>{dinheiro(d.aberto_centavos)} em aberto</small>
                        </span>
                      </label>
                    ))}
                </div>
              )}
              <details>
                <summary>Mais opções</summary>
                <div className="conta-form-grid">
                  <label>
                    Data
                    <input
                      type="date"
                      value={data}
                      max={hoje()}
                      required
                      onChange={(e) => setData(e.target.value)}
                    />
                  </label>
                  {cartao && !usarCredito && (
                    <label>
                      Taxa da maquininha (R$)
                      <input
                        inputMode="decimal"
                        value={taxa}
                        onChange={(e) => setTaxa(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="conta-largura">
                    Observação
                    <textarea
                      value={obs}
                      maxLength={2000}
                      onChange={(e) => setObs(e.target.value)}
                    />
                  </label>
                </div>
              </details>
            </>
          )}
          <section className="conta-previa" aria-label="Como o valor será abatido">
            <h3>{confirmacao ? "Confirmar estes abatimentos" : "Como será abatido"}</h3>
            {confirmacao && (
              <p>
                Recebido agora: <strong>{dinheiro(confirmacao.valor)}</strong>
                {confirmacao.valor > 0 &&
                  ` · ${formas[confirmacao.forma]} · ${ativas[confirmacao.conta] || confirmacao.conta}`}
              </p>
            )}
            {conta.credito_centavos > 0 && (
              <p>Crédito anterior: {dinheiro(conta.credito_centavos)}</p>
            )}
            {previo.aplicacoes.map((x) => (
              <div className="conta-previa-linha" key={x.documento.id}>
                <span>
                  OS #{x.documento.numero}
                  <small>
                    {x.restante ? `Restará ${dinheiro(x.restante)}` : "Ficará quitada"}
                  </small>
                </span>
                <strong>{dinheiro(x.valor)}</strong>
              </div>
            ))}
            {!previo.aplicacoes.length && (
              <p>
                {escolher
                  ? "Selecione as cobranças acima."
                  : "O valor ficará como crédito para os próximos serviços."}
              </p>
            )}
            {previo.credito > 0 && (
              <p className="conta-credito">
                <strong>Crédito após o recebimento: {dinheiro(previo.credito)}</strong>
              </p>
            )}
            <small>
              {escolher
                ? "Abate somente nas OS selecionadas."
                : "Abate primeiro nas cobranças mais antigas."}{" "}
              O crédito restante será usado nas próximas cobranças.
            </small>
          </section>
          {erro && <p role="alert">{erro}</p>}
          <footer className="conta-acoes">
            {confirmacao && (
              <button
                type="button"
                className="botao-secundario"
                onClick={() => setConfirmacao(null)}
              >
                Voltar
              </button>
            )}
            <button className="botao-primario" type="submit" disabled={busy}>
              {busy
                ? "Registrando…"
                : confirmacao
                  ? "Confirmar recebimento"
                  : "Conferir e receber"}
            </button>
          </footer>
        </fieldset>
      </form>
    </Dialogo>
  );
}
function EstornarConta({
  recebimento,
  fechar,
  concluir,
}: {
  recebimento: RecebimentoConta;
  fechar: () => void;
  concluir: () => void;
}) {
  const a = useAcesso();
  const [motivo, setMotivo] = useState(""),
    [busy, setBusy] = useState(false),
    [erro, setErro] = useState("");
  const trava = useRef(false);
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (trava.current) return;
    trava.current = true;
    setBusy(true);
    try {
      await estornarRecebimentoCliente(a, recebimento.id, hoje(), motivo);
      concluir();
    } catch (e) {
      setErro(erroPublico(e));
    } finally {
      trava.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialogo
      aberto
      titulo="Estornar recebimento"
      fechar={() => {
        if (!busy) fechar();
      }}
    >
      <form className="conta-receber" onSubmit={salvar}>
        <p>
          O recebimento de <strong>{dinheiro(recebimento.valor_centavos)}</strong> será
          retirado do caixa. Os abatimentos serão desfeitos e as cobranças voltarão a
          ficar em aberto.
        </p>
        <label>
          Motivo
          <textarea
            required
            minLength={3}
            maxLength={1000}
            value={motivo}
            disabled={busy}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </label>
        {erro && <p role="alert">{erro}</p>}
        <button className="botao-primario" disabled={busy || motivo.trim().length < 3}>
          {busy ? "Estornando…" : "Confirmar estorno"}
        </button>
      </form>
    </Dialogo>
  );
}
