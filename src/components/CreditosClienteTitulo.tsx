import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAcesso } from "../auth/contexto";
import { rpc } from "../lib/rpc";
import { dinheiro } from "../lib/formatacao";
import { formas, type TituloFinanceiro } from "../services/financeiro";
type Aplicacao = {
  id: string;
  cliente_id: string;
  valor_centavos: number;
  recebido_em: string;
  aplicado_em: string;
  conta: string;
  forma: string;
};
export function CreditosClienteTitulo({ titulo }: { titulo: TituloFinanceiro | null }) {
  const a = useAcesso();
  const q = useQuery({
    queryKey: ["creditos-titulo", a.demo, a.oficina?.id, titulo?.id],
    queryFn: () =>
      rpc<Aplicacao[]>("consultar_creditos_titulo", {
        p_oficina: a.oficina!.id,
        p_titulo: titulo!.id,
      }),
    enabled:
      a.permite("customer_accounts") && !a.demo && !!titulo?.credito_cliente_centavos,
  });
  if (!a.permite("customer_accounts") || !titulo?.credito_cliente_centavos) return null;
  return (
    <div>
      <p>
        <strong>{dinheiro(titulo.credito_cliente_centavos)}</strong> quitados com
        crédito da conta do cliente.
      </p>
      {q.isPending && !a.demo ? (
        <p role="status">Consultando origem do crédito…</p>
      ) : q.isError ? (
        <button className="botao-texto" onClick={() => void q.refetch()}>
          Consultar origem do crédito
        </button>
      ) : (
        q.data?.map((x) => (
          <p key={x.id}>
            {dinheiro(x.valor_centavos)} · Recebido em{" "}
            {x.recebido_em.slice(0, 10).split("-").reverse().join("/")} ·{" "}
            {formas[x.forma] || x.forma}{" "}
            <Link to={`/contas?cliente=${encodeURIComponent(x.cliente_id)}`}>
              Ver conta e recebimento
            </Link>
          </p>
        ))
      )}
    </div>
  );
}
