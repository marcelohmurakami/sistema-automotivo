import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useAcesso, type Acesso } from "../../auth/contexto";
import { podeAlterar } from "../../auth/permissoes";
import { novoId } from "../../lib/uuid.ts";
import type { EstadoDesconto } from "../../lib/desconto";
import type { ItemEditorOS } from "../EditorItensOS";

export type Previa = {
  chave: string;
  completa: boolean;
  tipo: "os" | "orcamento";
  cliente: string;
  nomeAvulso: string;
  objeto: string;
  bem: string;
  motor: string;
  itens: ItemEditorOS[];
  desconto: EstadoDesconto;
  observacao: string;
};
export function permitido(a: Acesso) {
  return (
    !!a.usuario &&
    !a.demo &&
    a.oficina?.codigo_plano === "complete" &&
    a.oficina.perfil !== "staff" &&
    podeAlterar(a, "ai")
  );
}
function podePreparar(a: Acesso, tipo: Previa["tipo"]) {
  return permitido(a) && podeAlterar(a, tipo === "os" ? "work_orders" : "quotes");
}
// Somente um identificador aleatório passa pelo roteador. Nenhum dado do
// pedido entra no histórico do navegador ou em parâmetros compartilháveis.
let pendente:
  | { chave: string; oficina: string; usuario: string; expira: number; dados: Previa }
  | undefined;
export function prepararFormulario(a: Acesso, dados: Previa) {
  if (!podePreparar(a, dados.tipo)) throw Error();
  const chave = novoId();
  pendente = {
    chave,
    oficina: a.oficina!.id,
    usuario: a.usuario!,
    expira: Date.now() + 60000,
    dados,
  };
  const rota =
    dados.tipo === "orcamento"
      ? "/orcamentos?novo=1"
      : a.oficina?.ramo === "automotivo"
        ? "/ordens-servico?nova=1"
        : "/atendimentos?novo=1";
  return rota + "&preparo=" + chave;
}

export function usePrevia(tipo: Previa["tipo"], criando: boolean) {
  const a = useAcesso();
  const [params] = useSearchParams();
  const [recebido] = useState(() => {
    const p = pendente;
    if (
      !p ||
      !criando ||
      p.chave !== params.get("preparo") ||
      p.expira < Date.now() ||
      p.oficina !== a.oficina?.id ||
      p.usuario !== a.usuario ||
      p.dados.tipo !== tipo ||
      !podePreparar(a, tipo)
    )
      return;
    return p;
  });
  useEffect(() => {
    if (recebido && pendente === recebido) pendente = undefined;
  }, [recebido]);
  return recebido?.dados;
}
