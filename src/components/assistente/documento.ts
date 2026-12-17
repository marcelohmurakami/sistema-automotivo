import { calcularDesconto } from "../../lib/desconto.ts";
import { itensParaAtendimento } from "../../lib/itensServico.ts";
import { novaFichaEspecialidade } from "../../lib/perfisAtendimento.ts";
import { tituloAtendimento } from "../../lib/tituloAtendimento.ts";
import type { Previa } from "./preparo";
import type { DadosProposta } from "../../services/orcamentos";

export function dadosDoPedido(p: Previa, especialidade: string, hoje: string) {
  const os = p.tipo === "os";
  const subtotal = p.itens.reduce(
    (s, i) => s + i.quantidade * i.preco_unitario_centavos,
    0,
  );
  const desconto = calcularDesconto(p.desconto, subtotal);
  const ficha = novaFichaEspecialidade(especialidade);
  const comum = {
    cliente_id: p.cliente,
    data_servico: hoje,
    ficha_especialidade: ficha,
  };
  const documento: DadosProposta = {
    ...comum,
    veiculo_id: p.objeto,
    ...(p.nomeAvulso ? { cliente_nome_livre: p.nomeAvulso } : {}),
    ...(especialidade === "retifica"
      ? { carro_livre: p.bem, motor_livre: p.motor }
      : {}),
    itens: p.itens,
    desconto_centavos: desconto,
    observacoes: os ? "" : p.observacao,
    condicoes: "",
    prioridade: "normal",
  };
  return {
    proposta: documento,
    ordem: {
      ...documento,
      cliente_id: p.cliente === "avulso" ? null : p.cliente,
      queixa_cliente: p.observacao,
      checklist: {},
      servico_pronto: false,
      mostrar_desconto_nota: false,
    },
    atendimento: {
      p_id: p.chave,
      p_revisao: null,
      p_desconto: desconto,
      p_itens: itensParaAtendimento(p.itens),
      p_dados: {
        ...comum,
        id: p.chave,
        objeto_id: p.objeto,
        revisao: 0,
        titulo: tituloAtendimento(
          p.observacao,
          p.itens,
          p.bem,
          os ? "Serviço" : "Orçamento",
        ),
        situacao: "orcamento",
        valor_centavos: subtotal - desconto,
        vencimento: hoje,
        dados: {
          documento: os ? "ordem" : "orcamento",
          orcamento_enviado: os ? "nao" : "sim",
          descricao_servico: p.observacao,
        },
      },
    },
  };
}
