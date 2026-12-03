import { useState } from "react";
import { CreditosClienteTitulo } from "../CreditosClienteTitulo";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleDollarSign, Clock3, Wallet } from "lucide-react";
import { useAcesso } from "../../auth/contexto";
import { componenteSobDemanda } from "../../lib/componenteSobDemanda";
import { dinheiro } from "../../lib/formatacao";
import { resumirPagamentoOS } from "../../lib/resumoPagamentoOS";
import { useContasBancarias } from "../../lib/useContasBancarias";
import {
  consultarFinanceiroOS,
  historicoFinanceiro,
  prepararFinanceiroOS,
  formas,
  type BaixaFinanceira,
  type TituloFinanceiro,
} from "../../services/financeiro";
import type { OrdemServico } from "../../services/ordensServico";
import "./ResumoPagamentoOS.css";

const PagamentosIntegrados = componenteSobDemanda(async () => ({
  default: (await import("../PagamentosIntegrados")).PagamentosIntegrados,
}));
const dataBR = (data: string) => data.slice(0, 10).split("-").reverse().join("/");

export function ResumoPagamentoOS({
  os,
  verHistorico,
}: {
  os: OrdemServico;
  verHistorico: () => void;
}) {
  const acesso = useAcesso();
  if (!acesso.permite("finance") || acesso.oficina?.perfil === "staff") return null;
  return (
    <PagamentoDaOS
      key={`${acesso.oficina!.id}:${acesso.demo}:${os.id}`}
      os={os}
      verHistorico={verHistorico}
    />
  );
}

function PagamentoDaOS({
  os,
  verHistorico,
}: {
  os: OrdemServico;
  verHistorico: () => void;
}) {
  const a = useAcesso();
  const [receber, setReceber] = useState(false);
  const q = useQuery({
    queryKey: ["financeiro-os", a.demo, a.oficina!.id, os.id, os.revisao],
    queryFn: ({ signal }) =>
      consultarFinanceiroOS(a.demo, a.oficina!.id, os.id, signal),
    staleTime: 0,
  });
  const h = useQuery({
    queryKey: ["financeiro-historico", a.demo, a.oficina!.id, q.data?.id],
    queryFn: ({ signal }) =>
      historicoFinanceiro(a.demo, a.oficina!.id, q.data!.id, signal),
    enabled: !!q.data && (q.data.baixado_centavos > 0 || receber),
    staleTime: 0,
  });
  if (q.isPending)
    return (
      <section
        className="os-pagamento-resumo"
        aria-label="Pagamento da OS"
        aria-busy="true"
      >
        <p role="status">Consultando pagamento…</p>
      </section>
    );
  if (q.isError)
    return (
      <section className="os-pagamento-resumo" aria-label="Pagamento da OS">
        <p role="alert">Não foi possível consultar o pagamento.</p>
        <button className="botao-secundario" onClick={() => void q.refetch()}>
          Tentar novamente
        </button>
      </section>
    );
  return (
    <>
      <CartaoPagamentoOS
        totalOS={os.total_centavos}
        titulo={q.data}
        cancelada={os.situacao === "cancelled"}
        arquivada={!!os.arquivado_em}
        historico={h.data}
        carregandoHistorico={!!q.data?.baixado_centavos && h.isPending}
        erroHistorico={h.isError}
        atualizando={q.isFetching}
        receber={() => setReceber(true)}
        verHistorico={verHistorico}
        repetirHistorico={() => void h.refetch()}
      />
      {receber && (
        <PagamentosIntegrados
          titulo={q.data}
          os={os}
          preparar={() => prepararFinanceiroOS(a.demo, a.oficina!.id, os)}
          somenteFormulario
          acaoInicial="pagar"
          aoFechar={() => setReceber(false)}
          aoConcluir={() => setReceber(false)}
        />
      )}
    </>
  );
}

const rotulos = {
  paga: "Paga",
  parcial: "Paga parcialmente",
  aberta: "Não paga",
  sem_valor: "Sem valor a receber",
  cancelada: "OS cancelada",
};

export function CartaoPagamentoOS({
  totalOS,
  titulo,
  cancelada,
  arquivada = false,
  historico,
  carregandoHistorico = false,
  erroHistorico = false,
  atualizando = false,
  receber,
  verHistorico,
  repetirHistorico,
}: {
  totalOS: number;
  titulo: TituloFinanceiro | null;
  cancelada: boolean;
  arquivada?: boolean;
  historico?: BaixaFinanceira[];
  carregandoHistorico?: boolean;
  erroHistorico?: boolean;
  atualizando?: boolean;
  receber: () => void;
  verHistorico: () => void;
  repetirHistorico: () => void;
}) {
  const r = resumirPagamentoOS(totalOS, titulo, cancelada, historico);
  const podeReceber = ["aberta", "parcial"].includes(r.situacao) && !arquivada;
  const Icone =
    r.situacao === "paga"
      ? CheckCircle2
      : r.situacao === "parcial"
        ? CircleDollarSign
        : Clock3;
  return (
    <section
      className={`os-pagamento-resumo ${r.situacao}`}
      aria-label="Pagamento da OS"
    >
      <div className="os-pagamento-topo">
        <div className="os-pagamento-situacao">
          <Icone size={24} aria-hidden />
          <div>
            <span>Pagamento</span>
            <strong>{rotulos[r.situacao]}</strong>
          </div>
        </div>
        {podeReceber && (
          <button className="botao-primario" disabled={atualizando} onClick={receber}>
            <Wallet size={18} aria-hidden />
            Registrar recebimento
          </button>
        )}
      </div>
      <dl className="os-pagamento-valores">
        <div>
          <dt>Total da OS</dt>
          <dd>{dinheiro(r.total)}</dd>
        </div>
        <div>
          <dt>Recebido</dt>
          <dd>{dinheiro(r.recebido)}</dd>
        </div>
        <div>
          <dt>{r.situacao === "cancelada" ? "Saldo cancelado" : "Falta receber"}</dt>
          <dd>{dinheiro(r.saldo)}</dd>
        </div>
      </dl>
      {podeReceber && titulo?.vencimento && (
        <p className="os-pagamento-vencimento">
          {titulo.pagamento_combinado ? "Combinado para" : "Vencimento"}:{" "}
          <time dateTime={titulo.vencimento}>{dataBR(titulo.vencimento)}</time>
        </p>
      )}
      <CreditosClienteTitulo titulo={titulo} />
      {carregandoHistorico && (
        <p role="status">Consultando detalhes dos recebimentos…</p>
      )}
      {erroHistorico ? (
        <p role="alert">
          Não foi possível carregar as datas dos recebimentos.{" "}
          <button className="botao-texto" onClick={repetirHistorico}>
            Tentar novamente
          </button>
        </p>
      ) : (
        r.recebimentos.length > 0 && <RecebimentosOS recebimentos={r.recebimentos} />
      )}
      {titulo && (
        <button className="os-pagamento-historico" onClick={verHistorico}>
          Ver histórico completo
        </button>
      )}
    </section>
  );
}

function RecebimentosOS({ recebimentos }: { recebimentos: BaixaFinanceira[] }) {
  const { contas } = useContasBancarias();
  const ultimo = recebimentos[0];
  return (
    <div className="os-pagamento-recebimentos">
      <p>
        <strong>
          {recebimentos.length === 1 ? "Recebido em" : "Último recebimento em"}{" "}
          {dataBR(ultimo.data)}
        </strong>{" "}
        · {dinheiro(ultimo.valor_centavos)}
        <br />
        <span>
          {formas[ultimo.forma] || ultimo.forma} ·{" "}
          {contas[ultimo.conta] || ultimo.conta}
        </span>
      </p>
      <details>
        <summary>
          {recebimentos.length > 1
            ? `Ver os ${recebimentos.length} recebimentos`
            : "Detalhes do recebimento"}
        </summary>
        <ul>
          {recebimentos.map((b) => (
            <li key={b.id}>
              <div>
                <time dateTime={b.data}>{dataBR(b.data)}</time>
                <strong>{dinheiro(b.valor_centavos)}</strong>
              </div>
              <p>
                {formas[b.forma] || b.forma} · {contas[b.conta] || b.conta}
              </p>
              {b.taxa_centavos > 0 && (
                <p>
                  Taxa: {dinheiro(b.taxa_centavos)} · Líquido em conta:{" "}
                  {dinheiro(b.valor_centavos - b.taxa_centavos)}
                </p>
              )}
              {b.observacao && <p>{b.observacao}</p>}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
