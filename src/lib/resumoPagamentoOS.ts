import type { BaixaFinanceira, TituloFinanceiro } from "../services/financeiro";

export function resumirPagamentoOS(
  totalOS: number,
  titulo: Pick<
    TituloFinanceiro,
    "valor_centavos" | "baixado_centavos" | "cancelado_em"
  > | null,
  cancelada: boolean,
  historico: BaixaFinanceira[] = [],
) {
  const total = titulo?.valor_centavos ?? totalOS;
  const recebido = titulo?.baixado_centavos ?? 0;
  const saldo = Math.max(0, total - recebido);
  const cancelado = cancelada || !!titulo?.cancelado_em;
  const situacao = cancelado
    ? "cancelada"
    : total <= 0
      ? "sem_valor"
      : saldo === 0
        ? "paga"
        : recebido > 0
          ? "parcial"
          : "aberta";
  const estornadas = new Set(historico.map((b) => b.estorno_de).filter(Boolean));
  const recebimentos = historico
    .filter((b) => !b.estorno_de && !estornadas.has(b.id))
    .sort(
      (a, b) => b.data.localeCompare(a.data) || b.criado_em.localeCompare(a.criado_em),
    );
  return { total, recebido, saldo, situacao, recebimentos } as const;
}
