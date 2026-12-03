import { CheckCircle2, CircleDollarSign, Clock3 } from "lucide-react";
import { resumirPagamentoOS } from "../../lib/resumoPagamentoOS";
import { dinheiro } from "../../lib/formatacao";
import type { PagamentoListaOS as DadosPagamento } from "../../services/financeiro";

const rotulos = {
  paga: "Paga",
  parcial: "Parcial",
  aberta: "Não paga",
  sem_valor: "Sem valor",
  cancelada: "Cancelada",
};
export function PagamentoListaOS({
  numero,
  pagamento,
  carregando,
  abrir,
}: {
  numero: number;
  pagamento?: DadosPagamento;
  carregando: boolean;
  abrir: () => void;
}) {
  const resumo = pagamento
    ? resumirPagamentoOS(pagamento.valor_centavos, pagamento, false)
    : null;
  const rotulo = resumo
    ? rotulos[resumo.situacao]
    : carregando
      ? "Consultando…"
      : "Consultar";
  const Icone =
    resumo?.situacao === "paga"
      ? CheckCircle2
      : resumo?.situacao === "parcial"
        ? CircleDollarSign
        : Clock3;
  return (
    <button
      type="button"
      className="os-lista-pagamento"
      data-pagamento={resumo?.situacao ?? "indisponivel"}
      onClick={abrir}
      aria-label={`Pagamento da OS #${numero}: ${rotulo}. Ver detalhes`}
      title={
        resumo?.saldo ? `Falta receber ${dinheiro(resumo.saldo)}` : "Ver pagamento"
      }
    >
      <small>Pagamento</small>
      <span>
        <Icone size={15} aria-hidden="true" />
        {rotulo}
      </span>
    </button>
  );
}
