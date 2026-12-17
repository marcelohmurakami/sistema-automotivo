import type { Acesso } from "../../auth/contexto";
import { hojeNoAparelho } from "../../lib/dataServico";
import { dadosDoPedido } from "./documento";
import type { Resposta } from "./acoes";
import { autorizado, type Previa } from "./preparo";

// Só é chamada pelo botão explícito no chat. A chave fica ligada à prévia,
// inclusive quando o servidor grava, mas a conexão cai antes da resposta.
export async function confirmar(a: Acesso, p: Previa): Promise<Resposta> {
  if (!p.completa || !autorizado(a, p.tipo)) throw Error();
  const o = a.oficina!,
    os = p.tipo === "os";
  const dados = dadosDoPedido(p, o.especialidade!, hojeNoAparelho());
  let rota: string, numero: number | undefined;
  if (o.ramo !== "automotivo") {
    const { criarAtendimentoComItens } =
      await import("../../services/servicosCompletos");
    const id = await criarAtendimentoComItens(false, o.id, dados.atendimento);
    if (!id) throw Error();
    rota = (os ? "/atendimentos" : "/orcamentos") + "?atendimento=" + id;
  } else if (os) {
    const { salvarOS } = await import("../../services/ordensServico");
    const salvo = await salvarOS(false, o.id, dados.ordem, p.chave);
    numero = salvo.numero;
    rota = "/ordens-servico?os=" + salvo.id;
  } else {
    const { salvarProposta } = await import("../../services/orcamentos");
    const salvo = await salvarProposta(false, o.id, dados.proposta, p.chave);
    numero = salvo.numero;
    rota = "/orcamentos?orcamento=" + salvo.id;
  }
  const titulo = (os ? "OS" : "Orçamento") + (numero ? " #" + numero : "");
  return {
    titulo,
    texto: os
      ? "OS aberta. O serviço já pode ser acompanhado no painel."
      : "Orçamento salvo. Nenhuma mensagem foi enviada ao cliente.",
    contexto: titulo + " registrado. Não repetir.",
    links: [{ texto: "Ver " + titulo, rota }],
  };
}
