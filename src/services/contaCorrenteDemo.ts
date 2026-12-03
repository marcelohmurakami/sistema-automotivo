import { novoId } from "../lib/uuid";
import { lerOrdensDemo } from "../lib/ordensDemo";
import {
  preverAbatimento,
  type ContaCliente,
  type DocumentoConta,
  type EntradaConta,
  type RecebimentoConta,
} from "../lib/contaCorrenteCliente";
import { lerDemo as clientesDemo } from "./clientes";
import type { BaixaFinanceira, TituloFinanceiro } from "./financeiro";
import type { PainelServicos } from "./servicos";
type Registro = RecebimentoConta & {
  oficina: string;
  cliente: string;
  titulo: string;
  baixa: string;
};
export type LedgerDemo = {
  titulos: TituloFinanceiro[];
  baixas: BaixaFinanceira[];
  recebimentosConta?: Registro[];
  operacoesConta?: Record<string, { assinatura: string; resultado: ContaCliente }>;
  contasConhecidas?: string[];
};
const key = "patio_financeiro_v1";
const ler = (): LedgerDemo =>
  JSON.parse(localStorage.getItem(key) || '{"titulos":[],"baixas":[]}');
const gravar = (d: LedgerDemo) => localStorage.setItem(key, JSON.stringify(d));
export function creditoAplicadoDemo(d: LedgerDemo, titulo: string) {
  return (d.recebimentosConta || [])
    .filter((r) => !r.estornado_em)
    .flatMap((r) => r.aplicacoes)
    .filter((x) => !x.estornado_em && x.titulo_id === titulo)
    .reduce((n, x) => n + x.valor_centavos, 0);
}
function documentos(d: LedgerDemo, oficina: string, cliente: string): DocumentoConta[] {
  const os = lerOrdensDemo().filter(
    (o) => o.cliente_id === cliente && o.situacao !== "cancelled",
  );
  const painel: PainelServicos = JSON.parse(
    localStorage.getItem(`patio_servicos:${oficina}`) ||
      '{"atendimentos":[],"cobrancas":[]}',
  );
  return d.titulos
    .flatMap((t) => {
      if (
        t.cancelado_em ||
        t.provisorio ||
        t.natureza !== "receber" ||
        t.transferencia_id
      )
        return [];
      const o = os.find((o) => o.id === t.ordem_servico_id);
      const at = painel.atendimentos.find(
        (a) =>
          a.cliente_id === cliente &&
          a.situacao !== "cancelado" &&
          a.dados.documento !== "orcamento" &&
          painel.cobrancas.some(
            (c) => c.atendimento_id === a.id && c.titulo_id === t.id,
          ),
      );
      if (!o && !at) return [];
      const credito = creditoAplicadoDemo(d, t.id),
        pago =
          d.baixas
            .filter((b) => b.titulo_id === t.id)
            .reduce((n, b) => n + (b.estorno_de ? -1 : 1) * b.valor_centavos, 0) +
          credito;
      return [
        {
          id: t.id,
          documento_id: o?.id || at!.id,
          tipo: o ? ("os" as const) : ("atendimento" as const),
          numero: o?.numero || at?.numero || 0,
          data: o?.data_servico || at?.data_servico || t.competencia,
          descricao: o?.dados_veiculo.modelo || at?.titulo || "",
          total_centavos: t.valor_centavos,
          pago_centavos: pago,
          aberto_centavos: Math.max(0, t.valor_centavos - pago),
          credito_centavos: credito,
        },
      ];
    })
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) || a.numero - b.numero || a.id.localeCompare(b.id),
    );
}
function conta(d: LedgerDemo, w: string, c: string): ContaCliente {
  const docs = documentos(d, w, c),
    recebimentos = (d.recebimentosConta || [])
      .filter((r) => r.oficina === w && r.cliente === c)
      .map((r) => ({
        ...r,
        aplicado_centavos: r.aplicacoes
          .filter((x) => !x.estornado_em)
          .reduce((n, x) => n + x.valor_centavos, 0),
      }));
  const credito = recebimentos
    .filter((r) => !r.estornado_em)
    .reduce((n, r) => n + r.valor_centavos - r.aplicado_centavos, 0);
  return {
    cliente: { id: c, nome: clientesDemo().find((x) => x.id === c)?.nome || "Cliente" },
    documentos: docs,
    recebimentos: recebimentos.sort((a, b) => b.criado_em.localeCompare(a.criado_em)),
    credito_centavos: credito,
    aberto_centavos: docs.reduce((n, t) => n + t.aberto_centavos, 0),
    assinatura: JSON.stringify([
      credito,
      docs.map((t) => [t.id, t.total_centavos, t.pago_centavos, t.data]),
    ]),
  };
}
function aplicar(d: LedgerDemo, w: string, c: string, ids: string[] | null = null) {
  const atual = conta(d, w, c),
    previa = preverAbatimento(atual, 0, ids);
  for (const x of previa.aplicacoes) {
    let falta = x.valor;
    for (const r of (d.recebimentosConta || [])
      .filter((r) => r.oficina === w && r.cliente === c && !r.estornado_em)
      .sort(
        (a, b) =>
          a.data.localeCompare(b.data) ||
          a.criado_em.localeCompare(b.criado_em) ||
          a.id.localeCompare(b.id),
      )) {
      const usado = r.aplicacoes
          .filter((a) => !a.estornado_em)
          .reduce((n, a) => n + a.valor_centavos, 0),
        valor = Math.min(falta, r.valor_centavos - usado);
      if (valor <= 0) continue;
      r.aplicacoes.push({
        titulo_id: x.documento.id,
        valor_centavos: valor,
        data: new Date().toISOString(),
        estornado_em: null,
        descricao: `OS #${x.documento.numero}`,
      });
      falta -= valor;
      if (!falta) break;
    }
  }
}
export function sincronizarContasDemo(d: LedgerDemo) {
  const atuais = d.titulos
    .filter((t) => !t.cancelado_em && !t.provisorio && t.natureza === "receber")
    .map((t) => t.id);
  const novas = atuais.filter((id) => !d.contasConhecidas?.includes(id));
  const pares = new Map(
    (d.recebimentosConta || [])
      .filter((r) => !r.estornado_em)
      .map((r) => [`${r.oficina}:${r.cliente}`, r]),
  );
  for (const r of pares.values())
    if (documentos(d, r.oficina, r.cliente).some((t) => novas.includes(t.id)))
      aplicar(d, r.oficina, r.cliente);
  d.contasConhecidas = atuais;
}
export function consultarContaDemo(w: string, c: string) {
  const d = ler();
  sincronizarContasDemo(d);
  gravar(d);
  return conta(d, w, c);
}
export function listarContasDemo(
  w: string,
  busca: string,
  filtro: string,
  pagina: number,
) {
  const d = ler();
  sincronizarContasDemo(d);
  gravar(d);
  const termo = busca.toLocaleLowerCase();
  const lista = clientesDemo()
    .filter((c) =>
      `${c.nome} ${c.telefone_e164 || ""}`.toLocaleLowerCase().includes(termo),
    )
    .map((c) => {
      const r = conta(d, w, c.id);
      return {
        id: c.id,
        nome: c.nome,
        aberto_centavos: r.aberto_centavos,
        credito_centavos: r.credito_centavos,
        documentos: r.documentos.filter((t) => t.aberto_centavos > 0).length,
      };
    })
    .filter(
      (c) =>
        filtro === "todas" ||
        (filtro === "abertas" && c.aberto_centavos > 0) ||
        (filtro === "credito" && c.credito_centavos > 0) ||
        (filtro === "saldo" && (c.aberto_centavos > 0 || c.credito_centavos > 0)),
    )
    .sort((a, b) => a.nome.localeCompare(b.nome));
  return { total: lista.length, itens: lista.slice(pagina * 30, pagina * 30 + 30) };
}
export function receberContaDemo(w: string, c: string, p: EntradaConta) {
  const d = ler();
  const assinatura = JSON.stringify([
      w,
      c,
      p.valor,
      p.data,
      p.conta,
      p.forma,
      p.taxa,
      p.observacao,
      p.selecionados,
    ]),
    anterior = d.operacoesConta?.[p.chave];
  if (anterior) {
    if (anterior.assinatura !== assinatura)
      throw new Error("Este envio já foi usado com outros dados.");
    return anterior.resultado;
  }
  if (conta(d, w, c).assinatura !== p.assinatura)
    throw Object.assign(
      new Error("A conta mudou. Confira os valores antes de confirmar."),
      { code: "PT409" },
    );
  if (p.valor > 0) {
    const id = novoId(),
      baixa = novoId(),
      now = new Date().toISOString(),
      nome = conta(d, w, c).cliente.nome;
    d.titulos.push({
      id,
      natureza: "receber",
      categoria: "adiantamento_cliente",
      descricao: `Recebimento na conta · ${nome}`,
      valor_centavos: p.valor,
      competencia: p.data,
      vencimento: p.data,
      pessoa: nome,
      observacoes: "",
      ordem_servico_id: null,
      automatico: true,
      custos_revisados: false,
      cancelado_em: null,
      revisao: 1,
      baixado_centavos: 0,
      aberto_centavos: p.valor,
    });
    d.baixas.push({
      id: baixa,
      titulo_id: id,
      valor_centavos: p.valor,
      taxa_centavos: p.taxa,
      data: p.data,
      conta: p.conta,
      forma: p.forma,
      observacao: p.observacao,
      estorno_de: null,
      chave: p.chave,
      criado_em: now,
    });
    (d.recebimentosConta ??= []).push({
      id: p.chave,
      oficina: w,
      cliente: c,
      titulo: id,
      baixa,
      data: p.data,
      criado_em: now,
      valor_centavos: p.valor,
      estornado_em: null,
      motivo_estorno: null,
      conta: p.conta,
      forma: p.forma,
      observacao: p.observacao,
      aplicado_centavos: 0,
      aplicacoes: [],
    });
  }
  aplicar(d, w, c, p.selecionados);
  d.contasConhecidas = d.titulos
    .filter((t) => !t.cancelado_em && !t.provisorio && t.natureza === "receber")
    .map((t) => t.id);
  const resultado = conta(d, w, c);
  (d.operacoesConta ??= {})[p.chave] = { assinatura, resultado };
  gravar(d);
  return resultado;
}
export function estornarContaNoLedgerDemo(
  d: LedgerDemo,
  baixa: string,
  motivo: string,
) {
  const r = d.recebimentosConta?.find((r) => r.baixa === baixa);
  if (!r) return;
  r.estornado_em ??= new Date().toISOString();
  r.motivo_estorno = motivo;
  r.aplicacoes.forEach((a) => {
    a.estornado_em ??= r.estornado_em;
  });
  const t = d.titulos.find((t) => t.id === r.titulo);
  if (t) t.cancelado_em = r.estornado_em;
}
export function estornarContaDemo(w: string, id: string, data: string, motivo: string) {
  const d = ler(),
    r = d.recebimentosConta?.find((r) => r.oficina === w && r.id === id);
  if (!r) throw new Error("Recebimento indisponível.");
  if (r.estornado_em) return;
  if (motivo.trim().length < 3) throw new Error("Informe o motivo.");
  const b = d.baixas.find((b) => b.id === r.baixa)!;
  d.baixas.push({
    ...b,
    id: novoId(),
    estorno_de: b.id,
    data,
    observacao: motivo,
    chave: novoId(),
    criado_em: new Date().toISOString(),
  });
  estornarContaNoLedgerDemo(d, b.id, motivo);
  gravar(d);
}
