import { createElement, lazy, type ComponentType } from "react";
import { CarregamentoPagina } from "../components/CarregamentoPagina";

/** Adia módulos de abas/diálogos sem esconder a navegação nem remontar o formulário. */
export function componenteSobDemanda<P extends object>(
  carregar: () => Promise<{ default: ComponentType<P> }>,
) {
  let pendente: ReturnType<typeof carregar> | undefined;
  function obter() {
    return (pendente ??= carregar().catch((erro) => {
      pendente = undefined;
      throw erro;
    }));
  }
  const Componente = lazy(obter);
  function SobDemanda(props: P) {
    return createElement(CarregamentoPagina, {
      children: createElement(Componente as ComponentType<P>, props),
    });
  }
  // O clique já confirmou a intenção. Baixe o editor em paralelo à abertura
  // do diálogo e à leitura dos dados. O lazy continua tratando falhas.
  return Object.assign(SobDemanda, {
    preparar: () => {
      void obter().catch(() => {});
    },
  });
}
