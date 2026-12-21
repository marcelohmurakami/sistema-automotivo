import { rpc } from "../lib/rpc";
import { lerOrdensDemo } from "../lib/ordensDemo";
import type { PainelServicos } from "./servicos";

type MudancaAviso = {
  oficina: string;
  demo: boolean;
  assistencia: boolean;
  id: string;
  revisao: number;
  anterior: string | null;
  avisado: boolean;
};

export async function registrarAvisoClientePronto({
  oficina,
  demo,
  assistencia,
  id,
  revisao,
  anterior,
  avisado,
}: MudancaAviso) {
  if (!demo)
    return rpc<string | null>("registrar_aviso_cliente_pronto", {
      p_oficina: oficina,
      p_id: id,
      p_revisao: revisao,
      p_anterior: anterior,
      p_avisado: avisado,
    });

  const chave = assistencia ? `patio_servicos:${oficina}` : "patio_os_v1";
  const painel: PainelServicos | null = assistencia
    ? JSON.parse(localStorage.getItem(chave) || "null")
    : null;
  const ordens = assistencia ? painel?.atendimentos : lerOrdensDemo();
  const atual = ordens?.find((o) => o.id === id);
  if (
    !atual ||
    atual.revisao !== revisao ||
    (atual.cliente_avisado_em ?? null) !== anterior ||
    ("objeto_id" in atual
      ? atual.situacao !== "concluido" ||
        ["Entregue", "Aceite registrado"].includes(
          atual.ficha_especialidade?.etapa ?? "",
        )
      : atual.situacao !== "ready" || atual.arquivado_em)
  )
    throw new Error("A OS ou o aviso mudou. Confira a situação atual.");
  atual.cliente_avisado_em = avisado ? new Date().toISOString() : null;
  localStorage.setItem(chave, JSON.stringify(painel ?? ordens));
  return atual.cliente_avisado_em;
}
