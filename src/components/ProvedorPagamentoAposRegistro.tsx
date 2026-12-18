import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { podeAlterar } from "../auth/permissoes";
import { useAcesso } from "../auth/contexto";
import { AvisoOSPronta } from "./AvisoOSPronta";
import { AvisoAtendimentoConcluido } from "./AvisoAtendimentoConcluido";
import { Dialogo } from "./Dialogo";
import {
  ContextoPagamentoAposRegistro,
  type RegistroParaPagamento,
  type ContinuacaoPagamento,
} from "../lib/pagamentoAposRegistro";

const PerguntaPagamento = lazy(() =>
  import("./PagamentoAposRegistro").then((m) => ({
    default: m.PerguntaPagamento,
  })),
);
const EntregaAposCriacao = lazy(() =>
  import("./EntregaAposCriacao").then((m) => ({ default: m.EntregaAposCriacao })),
);
const PerguntaImpressaoOS = lazy(() =>
  import("./PerguntaImpressaoOS").then((m) => ({ default: m.PerguntaImpressaoOS })),
);

export function ProvedorPagamentoAposRegistro({ children }: { children: ReactNode }) {
  const acesso = useAcesso();
  const [solicitacao, setSolicitacao] = useState<{
    registro: RegistroParaPagamento;
    continuacao?: ContinuacaoPagamento;
  } | null>(null);
  const finalizada = useRef(false);
  const [etapa, setEtapa] = useState<"pagamento" | "entrega" | "impressao">(
    "pagamento",
  );
  const registro = solicitacao?.registro;
  const permitido =
    podeAlterar(acesso, "finance") && acesso.oficina?.perfil !== "staff";
  function finalizar() {
    if (finalizada.current) return;
    finalizada.current = true;
    const proximo = solicitacao?.continuacao;
    setSolicitacao(null);
    // A continuação só roda uma vez, depois de encerrar todas as etapas.
    proximo?.executar();
  }
  function fecharPagamento() {
    if (registro?.contexto && registro.tipo !== "compra") setEtapa("impressao");
    else finalizar();
  }
  return (
    <ContextoPagamentoAposRegistro.Provider
      value={(valor, proximo) => {
        if (permitido || (valor.contexto && valor.tipo !== "compra")) {
          finalizada.current = false;
          setEtapa(
            valor.contexto === "criacao-pronta" && valor.tipo !== "compra"
              ? "entrega"
              : permitido
                ? "pagamento"
                : "impressao",
          );
          setSolicitacao({ registro: valor, continuacao: proximo });
        } else {
          proximo?.executar();
        }
      }}
    >
      {children}
      <AvisoOSPronta pausado={!!registro} />
      <AvisoAtendimentoConcluido key={acesso.oficina?.id} pausado={!!registro} />
      {registro && permitido && etapa === "pagamento" && (
        <Suspense
          fallback={
            <Dialogo
              aberto
              fechar={fecharPagamento}
              titulo={
                registro.tipo === "compra"
                  ? "Como ficou o pagamento da compra?"
                  : "Como ficou o pagamento da OS?"
              }
              classe="dialogo-pagamento-registro"
            >
              <p role="status">Preparando opções de pagamento…</p>
            </Dialogo>
          }
        >
          <PerguntaPagamento
            key={`${registro.tipo}:${registro.id}`}
            registro={registro}
            continuacao={solicitacao?.continuacao}
            fechar={fecharPagamento}
            consultarDocumento={() => {
              finalizada.current = true;
              setSolicitacao(null);
            }}
          />
        </Suspense>
      )}
      {registro && etapa === "entrega" && registro.tipo !== "compra" && (
        <Suspense fallback={<p role="status">Preparando confirmação de entrega…</p>}>
          <EntregaAposCriacao
            key={`${registro.tipo}:${registro.id}`}
            tipo={registro.tipo}
            id={registro.id}
            fechar={finalizar}
            aoEntregar={() => setEtapa(permitido ? "pagamento" : "impressao")}
          />
        </Suspense>
      )}
      {registro && etapa === "impressao" && registro.tipo !== "compra" && (
        <Suspense fallback={<p role="status">Preparando opção de impressão…</p>}>
          <PerguntaImpressaoOS
            key={`${registro.tipo}:${registro.id}`}
            tipo={registro.tipo}
            id={registro.id}
            fechar={finalizar}
          />
        </Suspense>
      )}
    </ContextoPagamentoAposRegistro.Provider>
  );
}
