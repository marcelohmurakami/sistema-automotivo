export type DocumentoConta = {
  id: string;
  documento_id: string;
  tipo: "os" | "atendimento";
  numero: number;
  data: string;
  descricao: string;
  total_centavos: number;
  pago_centavos: number;
  aberto_centavos: number;
  credito_centavos: number;
};
export type RecebimentoConta = {
  id: string;
  data: string;
  criado_em: string;
  valor_centavos: number;
  estornado_em: string | null;
  motivo_estorno: string | null;
  conta: string;
  forma: string;
  observacao: string;
  aplicado_centavos: number;
  aplicacoes: {
    titulo_id: string;
    valor_centavos: number;
    data: string;
    estornado_em: string | null;
    descricao: string;
  }[];
};
export type ContaCliente = {
  cliente: { id: string; nome: string };
  assinatura: string;
  aberto_centavos: number;
  credito_centavos: number;
  documentos: DocumentoConta[];
  recebimentos: RecebimentoConta[];
};
export type EntradaConta = {
  chave: string;
  valor: number;
  data: string;
  conta: string;
  forma: string;
  taxa: number;
  observacao: string;
  selecionados: string[] | null;
  assinatura: string;
};
export type ListaContas = {
  total: number;
  itens: {
    id: string;
    nome: string;
    aberto_centavos: number;
    credito_centavos: number;
    documentos: number;
  }[];
};

/** Todos os cálculos usam centavos inteiros; a ordem é a mesma do servidor. */
export function preverAbatimento(
  conta: ContaCliente,
  valor: number,
  selecionados: string[] | null = null,
) {
  if (!Number.isSafeInteger(valor) || valor < 0)
    throw new Error("Informe um valor válido.");
  let disponivel = conta.credito_centavos + valor;
  const documentos = conta.documentos
    .filter(
      (d) => d.aberto_centavos > 0 && (!selecionados || selecionados.includes(d.id)),
    )
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) || a.numero - b.numero || a.id.localeCompare(b.id),
    );
  const aplicacoes = documentos.flatMap((d) => {
    const valor = Math.min(disponivel, d.aberto_centavos);
    disponivel -= valor;
    return valor ? [{ documento: d, valor, restante: d.aberto_centavos - valor }] : [];
  });
  return {
    aplicacoes,
    credito: disponivel,
    abatido: conta.credito_centavos + valor - disponivel,
  };
}
export function valorConta(texto: string): number {
  const normalizado = texto
    .trim()
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(normalizado)) return NaN;
  const valor = Math.round(Number(normalizado) * 100);
  return Number.isSafeInteger(valor) && valor <= 10000000000 ? valor : NaN;
}
