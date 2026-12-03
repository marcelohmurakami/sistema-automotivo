import type { Acesso } from "../auth/contexto";
import { rpc } from "../lib/rpc";
import type {
  ContaCliente,
  EntradaConta,
  ListaContas,
} from "../lib/contaCorrenteCliente";

export async function consultarContaCliente(
  a: Acesso,
  cliente: string,
  signal?: AbortSignal,
): Promise<ContaCliente> {
  if (a.demo)
    return (await import("./contaCorrenteDemo")).consultarContaDemo(
      a.oficina!.id,
      cliente,
    );
  return rpc(
    "consultar_conta_cliente",
    { p_oficina: a.oficina!.id, p_cliente: cliente },
    signal,
  );
}
export async function listarContasClientes(
  a: Acesso,
  busca: string,
  filtro: string,
  pagina: number,
  signal?: AbortSignal,
): Promise<ListaContas> {
  if (a.demo)
    return (await import("./contaCorrenteDemo")).listarContasDemo(
      a.oficina!.id,
      busca,
      filtro,
      pagina,
    );
  return rpc(
    "listar_contas_clientes",
    { p_oficina: a.oficina!.id, p_busca: busca, p_filtro: filtro, p_pagina: pagina },
    signal,
  );
}
export async function receberContaCliente(
  a: Acesso,
  cliente: string,
  dados: EntradaConta,
): Promise<ContaCliente> {
  if (a.demo)
    return (await import("./contaCorrenteDemo")).receberContaDemo(
      a.oficina!.id,
      cliente,
      dados,
    );
  // Só conflitos transacionais com rollback confirmado são repetidos. O mesmo
  // identificador também protege uma repetição manual após perda da conexão.
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await rpc("receber_conta_cliente", {
        p_oficina: a.oficina!.id,
        p_cliente: cliente,
        p_chave: dados.chave,
        p_valor: dados.valor,
        p_data: dados.data,
        p_conta: dados.conta,
        p_forma: dados.forma,
        p_taxa: dados.taxa,
        p_observacao: dados.observacao,
        p_selecionados: dados.selecionados,
        p_assinatura: dados.assinatura,
      });
    } catch (e) {
      if (
        tentativa >= 2 ||
        !["40001", "40P01"].includes(String((e as { code?: string }).code))
      )
        throw e;
    }
  }
}
export async function estornarRecebimentoCliente(
  a: Acesso,
  id: string,
  data: string,
  motivo: string,
): Promise<void> {
  if (a.demo)
    return (await import("./contaCorrenteDemo")).estornarContaDemo(
      a.oficina!.id,
      id,
      data,
      motivo,
    );
  await rpc("estornar_recebimento_cliente", {
    p_oficina: a.oficina!.id,
    p_recebimento: id,
    p_data: data,
    p_motivo: motivo,
  });
}
