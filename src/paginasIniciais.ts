import { createElement, useEffect, useState, type ComponentType } from "react";

// Na entrada, o roteador e o painel podem terminar em ordens diferentes.
// Publique cada módulo assim que estiver pronto, sem encadear esperas de
// Suspense. Só o código é compartilhado, nunca os dados da empresa.
export function paginaInicial<P extends object>(
  carregar: () => Promise<{ default: ComponentType<P> }>,
) {
  type Modulo = Awaited<ReturnType<typeof carregar>>;
  let pendente: Promise<Modulo> | undefined;
  let pronto: Modulo | undefined;

  function obter() {
    return (pendente ??= carregar().then(
      (modulo) => (pronto = modulo),
      (erro: unknown) => {
        pendente = undefined;
        throw erro;
      },
    ));
  }

  function Pagina(props: P) {
    const [resultado, definir] = useState<Modulo | Error | undefined>(() => pronto);
    useEffect(() => {
      if (resultado) return;
      let ativo = true;
      void obter().then(
        (modulo) => {
          if (ativo) definir(modulo);
        },
        (erro: unknown) => {
          if (ativo) definir(erro instanceof Error ? erro : new Error(String(erro)));
        },
      );
      return () => {
        ativo = false;
      };
    }, [resultado]);
    if (resultado instanceof Error) throw resultado;
    if (!resultado)
      return createElement(
        "p",
        { className: "estado-lista", role: "status" },
        "Carregando…",
      );
    return createElement(resultado.default, props);
  }
  return Pagina;
}
