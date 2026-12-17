import { calcularDesconto, type EstadoDesconto } from "../../lib/desconto.ts";
import { novoId } from "../../lib/uuid.ts";
import type { Pedido } from "../../../supabase/functions/assistente-geral/contrato.ts";
import type { ItemCatalogo } from "../../lib/catalogo";
import type { ItemEditorOS } from "../EditorItensOS";

export function normalizar(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function exato<T>(lista: T[], termo: string, campos: (x: T) => string[]) {
  const alvo = normalizar(termo);
  if (!alvo || lista.length >= 30) return;
  const achados = lista.filter((x) => campos(x).some((s) => normalizar(s) === alvo));
  if (achados.length === 1) return achados[0];
}

export function montarItens(p: Pedido, opcoes: ItemCatalogo[][]) {
  const itens: ItemEditorOS[] = [];
  const semPreco: string[] = [];
  for (const [indice, i] of p.itens.entries()) {
    const c = exato(
      (opcoes[indice] || []).filter((x) => !x.arquivado_em && x.tipo === i.tipo),
      i.descricao,
      (x) => [x.descricao],
    );
    const preco =
      i.preco === null ? c?.preco_padrao_centavos : Math.round(i.preco * 100);
    if (
      preco == null ||
      !Number.isSafeInteger(preco) ||
      preco < 0 ||
      (preco === 0 && i.preco === null)
    ) {
      semPreco.push(i.descricao);
      continue;
    }
    itens.push({
      id: novoId(),
      descricao: c?.descricao ?? i.descricao.trim(),
      tipo: i.tipo,
      unidade: c?.unidade ?? (i.tipo === "service" ? "serv" : "un"),
      quantidade: i.quantidade,
      preco_unitario_centavos: preco,
      item_catalogo_id: c?.id ?? null,
      situacao: "pending",
      ...(c ? { custo_unitario_previsto_centavos: c.custo_centavos ?? null } : {}),
      ...(c?.tipo === "part" && c.produto_estoque_id
        ? { produto_estoque_id: c.produto_estoque_id, origem_peca: "estoque" }
        : {}),
    });
  }
  const subtotal = itens.reduce(
    (s, i) => s + i.preco_unitario_centavos * i.quantidade,
    0,
  );
  const desconto: EstadoDesconto = {
    tipo: p.percentual || !p.desconto ? "percentual" : "valor",
    valor: p.desconto,
  };
  const abatimento = calcularDesconto(desconto, subtotal);
  return { itens, desconto, semPreco, abatimento, total: subtotal - abatimento };
}

export function datas(hoje: string, periodo: Pedido["periodo"]) {
  const primeiro = hoje.slice(0, 8) + "01";
  if (periodo === "anterior") {
    const fim = new Date(Date.parse(primeiro + "T00:00:00Z") - 86400000)
      .toISOString()
      .slice(0, 10);
    return { inicio: fim.slice(0, 8) + "01", fim };
  }
  return { inicio: periodo === "hoje" ? hoje : primeiro, fim: hoje };
}
