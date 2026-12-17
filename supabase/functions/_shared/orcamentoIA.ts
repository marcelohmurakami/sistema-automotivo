type Consulta = {
  input:
    | string
    | {
        content: ({ text: string } | { audio_url: string } | { image_url: string })[];
      }[];
  max_output_tokens: number;
};

// Custos máximos em milionésimos de dólar por token (inclui gravação de cache).
// A liquidação usa as tarifas de cada categoria em private.orcamento_ia_mes.
const custoEntrada = 10;
const custoSaida = 40;
const utf8 = new TextEncoder();

export function limiteSaida(reservaUSD: unknown, pedido: Consulta) {
  if (typeof reservaUSD !== "number" || !Number.isFinite(reservaUSD) || reservaUSD <= 0)
    return 0;
  const { input, ...estrutura } = pedido;
  // Margem para enquadramento e até um token por byte de texto. Os anexos
  // são limitados em anexos.ts. O modelo recebe a mídia, não o texto base64.
  let entrada = 512 + utf8.encode(JSON.stringify(estrutura)).length;
  if (typeof input === "string") entrada += utf8.encode(input).length;
  else
    for (const mensagem of input) {
      for (const parte of mensagem.content) {
        if ("text" in parte) entrada += utf8.encode(parte.text).length;
        else entrada += "audio_url" in parte ? 2048 : 4096;
      }
    }
  const longo = entrada > 272000;
  const saldo =
    Math.floor(reservaUSD * 1_000_000) - entrada * custoEntrada * (longo ? 2 : 1);
  const max = Math.floor(saldo / (custoSaida * (longo ? 1.5 : 1)));
  // Não iniciar uma resposta estruturada sem margem para concluir o JSON.
  return max < 600 ? 0 : Math.min(max, pedido.max_output_tokens);
}

type Uso = {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
};

function tokens(valor: number | undefined) {
  return typeof valor === "number" &&
    Number.isSafeInteger(valor) &&
    valor >= 0 &&
    valor <= 2147483647
    ? valor
    : 0;
}

export function usoInformado(uso?: Uso | null) {
  const entrada = tokens(uso?.input_tokens);
  const detalhes = uso?.input_tokens_details;
  const lido = Math.min(entrada, tokens(detalhes?.cached_tokens));
  const gravado = Math.min(entrada - lido, tokens(detalhes?.cache_write_tokens));
  return {
    entrada,
    saida: tokens(uso?.output_tokens),
    cache_lido: lido,
    cache_gravado: gravado,
  };
}
