import type { Acesso } from "../../auth/contexto";
import { podeAlterar } from "../../auth/permissoes";
import { dinheiro } from "../../lib/formatacao";
import { classificarEntrega } from "../../lib/entregaPrometida";
import { novoId } from "../../lib/uuid.ts";
import { supabase } from "../../lib/supabase";
import { ramos } from "../../lib/ramos";
import { buscarCadastro } from "../../services/consultasCadastros";
import { permitido, type Previa } from "./preparo";
import { datas, exato, montarItens } from "./calculos";
import {
  pedidoValido,
  type Pedido,
  type Acao,
} from "../../../supabase/functions/assistente-geral/contrato.ts";

export type LinkAcao = { texto: string; rota: string };
export type Resposta = {
  texto: string;
  titulo?: string;
  linhas?: [string, string][];
  links?: LinkAcao[];
  previa?: Previa;
  contexto?: string;
};
export const recursos: Record<Acao, string> = {
  orientar: "ai",
  os: "work_orders",
  orcamento: "quotes",
  operacao: "production_board",
  financeiro: "finance",
  estoque: "inventory",
  buscar_os: "work_orders",
  buscar_orcamento: "quotes",
  agenda: "scheduling",
  clientes: "customers",
  catalogo: "catalog",
  relatorios: "reports",
  contas: "customer_accounts",
  compras: "purchasing",
  funcionarios: "employees",
  garantias: "warranty",
  laudos: "technical_reports",
};
export function autorizado(a: Acesso, acao: Acao) {
  return (
    permitido(a) &&
    (acao === "os" || acao === "orcamento"
      ? podeAlterar(a, recursos[acao])
      : a.permite(recursos[acao]))
  );
}

export async function interpretar(
  oficina: string,
  mensagem: string,
  historico: string[],
  signal: AbortSignal,
): Promise<Pedido> {
  if (!supabase || !navigator.onLine)
    throw new Error("Conecte-se à internet para conversar.");
  const { data, error } = await supabase.functions.invoke("assistente-geral", {
    body: { oficina, chave: novoId(), mensagem, historico },
    signal: AbortSignal.any([signal, AbortSignal.timeout(50000)]),
  });
  if (error) {
    const falha =
      error.context instanceof Response
        ? (await error.context.json().catch(() => null))?.erro
        : "";
    throw new Error(
      typeof falha === "string" && falha
        ? falha
        : "Não consegui falar com a IA. Confira a conexão e tente novamente.",
    );
  }
  if (!pedidoValido(data))
    throw new Error("Resposta incompleta. Tente pedir uma coisa por vez.");
  return data;
}

async function identificar(a: Acesso, p: Pedido, signal: AbortSignal) {
  const o = a.oficina!,
    auto = o.ramo === "automotivo",
    retifica = o.especialidade === "retifica";
  const nome = p.cliente.trim();
  const clientes =
    nome && a.permite("customers")
      ? await buscarCadastro(o.id, "clientes", { busca: nome }, signal)
      : [];
  const cliente = exato(clientes, nome, (c) => [c.nome]);
  const avulso = auto && nome && a.permite("customers") && !clientes.length;
  let objeto = "",
    rotulo = "";
  if (cliente && !retifica) {
    const opcoes = auto
      ? (await buscarCadastro(o.id, "veiculos", { cliente: cliente.id }, signal))
          .filter((x) => x.cliente_id === cliente.id)
          .map((v) => ({
            id: v.id,
            nome: [v.modelo, v.placa].filter(Boolean).join(" · "),
            termos: [
              v.modelo,
              v.placa || "",
              [v.marca, v.modelo].filter(Boolean).join(" "),
            ],
          }))
      : (
          await (
            await import("../../services/painelServicos")
          ).buscarSelecaoServicos(o.id, false, "objetos", "", cliente.id, "", signal)
        )
          .filter((v) => v.cliente_id === cliente.id && !v.arquivado)
          .map((v) => ({ id: v.id, nome: v.nome, termos: [v.nome] }));
    const v = p.bem
      ? exato(opcoes, p.bem, (x) => x.termos)
      : opcoes.length === 1
        ? opcoes[0]
        : undefined;
    objeto = v?.id || "";
    rotulo = v?.nome || "";
  }
  return {
    cliente: cliente?.id || (avulso ? "avulso" : ""),
    nomeAvulso: avulso ? nome : "",
    objeto,
    nome:
      cliente?.nome ||
      (avulso
        ? nome + " · sem cadastro"
        : nome
          ? nome + " · selecionar"
          : "Selecionar"),
    rotulo: retifica
      ? [p.bem, p.motor].filter(Boolean).join(" · ") || "Preencher"
      : rotulo || (p.bem ? p.bem + " · conferir" : "Selecionar"),
  };
}

async function preparar(a: Acesso, p: Pedido, signal: AbortSignal): Promise<Resposta> {
  const o = a.oficina!;
  const tipo = p.acao === "os" ? "os" : "orcamento";
  const nome = tipo === "os" ? "OS" : "orçamento";
  // Busca apenas correspondências do pedido, sem enviar cadastros ao modelo.
  const buscas = new Map<string, ReturnType<typeof buscarCadastro<"catalogo">>>();
  const [pessoa, opcoes] = await Promise.all([
    identificar(a, p, signal),
    Promise.all(
      p.itens.map((i) => {
        if (!a.permite("catalog")) return [];
        const chave = i.tipo + i.descricao;
        if (!buscas.has(chave))
          buscas.set(
            chave,
            buscarCadastro(
              o.id,
              "catalogo",
              { busca: i.descricao, tipoItem: i.tipo },
              signal,
            ),
          );
        return buscas.get(chave)!;
      }),
    ),
  ]);
  const { itens, desconto, semPreco, total, abatimento } = montarItens(p, opcoes);
  if (semPreco.length)
    return {
      texto:
        "Qual é o preço unitário de " +
        semPreco.join(", ") +
        "? Não encontrei um preço único no catálogo.",
    };
  if (total < 0 || total > 2147483647)
    return {
      texto:
        "Confira os preços e o desconto. O total ficou fora do intervalo permitido.",
    };
  const linhas: [string, string][] = [
    ["Cliente", pessoa.nome],
    [ramos[o.ramo || "automotivo"].objeto, pessoa.rotulo],
  ];
  for (const i of itens)
    linhas.push([
      i.quantidade + " × " + i.descricao + (i.item_catalogo_id ? "" : " · avulso"),
      dinheiro(i.quantidade * i.preco_unitario_centavos),
    ]);
  if (abatimento) linhas.push(["Desconto", "− " + dinheiro(abatimento)]);
  if (itens.length) linhas.push(["Total", dinheiro(total)]);
  const completa = Boolean(
    pessoa.cliente &&
    o.especialidade &&
    itens.length &&
    total > 0 &&
    (o.especialidade === "retifica" ? p.bem.trim() && p.motor.trim() : pessoa.objeto),
  );
  return {
    titulo: "Prévia · " + nome,
    linhas,
    texto:
      (p.observacao ? p.observacao + "\n" : "") +
      (completa
        ? "Confira os dados antes de confirmar."
        : itens.length
          ? "Confira os dados e salve no formulário."
          : "Quais itens deseja incluir? Você também pode completar no formulário."),
    previa: {
      completa,
      chave: novoId(),
      tipo,
      cliente: pessoa.cliente,
      nomeAvulso: pessoa.nomeAvulso,
      objeto: pessoa.objeto,
      bem: p.bem,
      motor: p.motor,
      observacao: p.observacao,
      itens,
      desconto,
    },
    contexto: "Prévia de " + nome + " ainda não salva.",
  };
}

async function financeiro(
  id: string,
  periodo: Pedido["periodo"],
  signal: AbortSignal,
): Promise<Resposta> {
  const { consultarFinanceiro, hoje } = await import("../../services/financeiro");
  const { inicio, fim } = datas(hoje(), periodo);
  const { resumo: r } = await consultarFinanceiro(
    false,
    id,
    { inicio, fim, filtro: "abertos", natureza: "", busca: "", pagina: 0, os: null },
    signal,
  );
  const custos = r.despesas + r.pecas + r.taxas;
  const br = (s: string) => s.split("-").reverse().join("/");
  const titulo =
    "Financeiro · " + (inicio === fim ? br(fim) : br(inicio) + " a " + br(fim));
  const linhas: [string, string][] = [
    ["Receita", dinheiro(r.receitas)],
    ["Custos e despesas", dinheiro(custos)],
    ["Resultado", dinheiro(r.receitas - custos)],
    ["Entradas", dinheiro(r.entradas)],
    ["Saídas", dinheiro(r.saidas)],
    ["A receber em atraso", dinheiro(r.receber_atrasado)],
    ["A pagar em atraso", dinheiro(r.pagar_atrasado)],
  ];
  const texto =
    (r.revisar_custos
      ? r.revisar_custos + " OS com custos a conferir. O resultado pode mudar. "
      : "") +
    (r.receber_atrasado > 0
      ? "Comece pelos recebimentos vencidos e confirme as baixas antes de cobrar."
      : r.pagar_atrasado > 0
        ? "Confira as contas vencidas antes de programar novas despesas."
        : r.saidas > r.entradas
          ? "Saiu mais dinheiro do que entrou. Confira os próximos vencimentos."
          : "Compare as entradas com as vendas a prazo para acompanhar o caixa.");
  return {
    titulo,
    linhas,
    texto,
    contexto: titulo + " " + linhas.flat().join(" ") + " " + texto,
    links: [{ texto: "Ver financeiro", rota: "/financeiro" }],
  };
}

async function operacao(a: Acesso, signal: AbortSignal): Promise<Resposta> {
  const o = a.oficina!;
  const linhas: [string, string][] = [];
  let atrasos: number, prontos: number;
  if (o.ramo === "automotivo") {
    const mapa = (
      await (
        await import("../../services/mapaOficina")
      ).consultarMapaOficina(false, o.id, signal)
    ).filter((x) =>
      ["open", "in_progress", "ready", "quality_check"].includes(x.situacao),
    );
    atrasos = mapa.filter(
      (x) => classificarEntrega(x.entrega_prevista_em, x.situacao).atrasada,
    ).length;
    prontos = mapa.filter((x) => x.situacao === "ready").length;
    linhas.push(
      ["No mapa", String(mapa.length)],
      ["Sem responsável", String(mapa.filter((x) => !x.responsavel?.trim()).length)],
    );
  } else {
    const r = await (
      await import("../../services/painelServicos")
    ).consultarResumoServicos(o.id, false, "", signal);
    atrasos = r.atrasados;
    prontos = r.retirada;
    linhas.push(["Em aberto", String(r.abertos)], ["Em espera", String(r.espera)]);
  }
  linhas.push(["Em atraso", String(atrasos)], ["Aguardando entrega", String(prontos)]);
  const texto = atrasos
    ? "Revise primeiro os atrasos. Combine um novo prazo com cada cliente afetado."
    : prontos
      ? "Combine as entregas pendentes e confira os pagamentos."
      : "Sem atrasos apontados. Confira os próximos prazos.";
  return {
    titulo: "Operação agora",
    texto,
    linhas,
    contexto: "Operação " + linhas.flat().join(" "),
    links: [{ texto: "Abrir painel", rota: "/" }],
  };
}

async function estoque(id: string, signal: AbortSignal): Promise<Resposta> {
  const { resumo: r, itens } = await (
    await import("../../services/estoque")
  ).listarEstoque(false, id, "", "baixo", 0, signal);
  const linhas: [string, string][] = [
    ["Controlados", String(r.produtos)],
    ["Reposição", String(r.baixos)],
    ["Zerados", String(r.zerados)],
  ];
  return {
    titulo: "Estoque agora",
    contexto: "Estoque " + linhas.flat().join(" "),
    linhas: [
      ...linhas,
      ...itens
        .slice(0, 4)
        .map((x): [string, string] => [
          x.descricao,
          (x.disponivel ?? x.saldo) + " " + x.unidade,
        ]),
    ],
    texto:
      r.baixos || r.zerados
        ? "Priorize itens sem saldo. Confira as reservas e os pedidos em trânsito antes de comprar."
        : "Sem alerta de reposição no estoque controlado.",
    links: [{ texto: "Conferir estoque", rota: "/estoque" }],
  };
}

async function buscar(a: Acesso, p: Pedido, signal: AbortSignal): Promise<Resposta> {
  const o = a.oficina!,
    os = p.acao === "buscar_os",
    busca = p.busca.trim().replace(/^#/, "");
  const links: LinkAcao[] = [];
  if (o.ramo !== "automotivo") {
    const { consultarPaginaServicos } = await import("../../services/painelServicos");
    const { estadosServico } = await import("../../services/servicos");
    const pagina = await consultarPaginaServicos(
      o.id,
      false,
      { tela: "atendimentos", documento: os ? "" : "orcamento", busca },
      null,
      signal,
    );
    for (const t of pagina.atendimentos
      .filter((x) => !os || x.dados?.documento !== "orcamento")
      .slice(0, 5))
      links.push({
        texto: [t.numero ? "#" + t.numero : "", t.titulo, estadosServico[t.situacao]]
          .filter(Boolean)
          .join(" · "),
        rota: (os ? "/atendimentos" : "/orcamentos") + "?atendimento=" + t.id,
      });
  } else if (os) {
    const { listarOS, situacoesOS } = await import("../../services/ordensServico");
    const pagina = await listarOS(false, o.id, busca, "", 0, signal);
    for (const t of pagina.itens.slice(0, 5))
      links.push({
        texto: ["OS #" + t.numero, t.dados_cliente.nome, situacoesOS[t.situacao]].join(
          " · ",
        ),
        rota: "/ordens-servico?os=" + t.id,
      });
  } else {
    const { listarPropostas, rotulosSituacao } =
      await import("../../services/orcamentos");
    const pagina = await listarPropostas(false, o.id, busca, "", 0, signal);
    for (const t of pagina.itens.slice(0, 5))
      links.push({
        texto: ["#" + t.numero, t.cliente, rotulosSituacao[t.situacao]].join(" · "),
        rota: "/orcamentos?orcamento=" + t.id,
      });
  }
  return {
    texto: links.length
      ? "Selecione para ver os detalhes."
      : "Nenhum resultado nesta busca. Tente o nome do cliente ou o número.",
    links,
  };
}

export async function atender(
  a: Acesso,
  p: Pedido,
  signal: AbortSignal,
): Promise<Resposta> {
  if (!autorizado(a, p.acao))
    return { texto: "Seu perfil não tem permissão para essa ação." };
  const o = a.oficina!;
  switch (p.acao) {
    case "os":
    case "orcamento":
      return preparar(a, p, signal);
    case "financeiro":
      return financeiro(o.id, p.periodo, signal);
    case "operacao":
      return operacao(a, signal);
    case "estoque":
      return estoque(o.id, signal);
    case "buscar_os":
    case "buscar_orcamento":
      return buscar(a, p, signal);
    case "orientar":
      return { texto: p.resposta || "O que você quer fazer?" };
    default: {
      const rotas = {
        clientes: ["Clientes", "/clientes"],
        catalogo: ["Catálogo", "/catalogo"],
        agenda: ["Agenda", o.ramo === "automotivo" ? "/produtividade" : "/agenda"],
        relatorios: ["Relatórios", "/relatorios"],
        compras: ["Compras", "/compras"],
        funcionarios: ["Funcionários", "/funcionarios"],
        garantias: ["Garantias", "/garantias"],
        laudos: ["Laudos", "/laudos"],
        contas: ["Contas dos clientes", "/contas"],
      };
      const [texto, rota] = rotas[p.acao];
      return { texto: "Você pode continuar nesta tela.", links: [{ texto, rota }] };
    }
  }
}
