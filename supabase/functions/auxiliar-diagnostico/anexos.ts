// A mídia é transitória. Só aceitamos as duas formas normalizadas no aparelho.
export type Anexos = { foto?: string; audio?: string };
export const limitePedido = 2_300_000;

export async function lerPedido(req: Request): Promise<unknown> {
  if (Number(req.headers.get("content-length")) > limitePedido) throw new RangeError();
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let tamanho = 0,
    corpo = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    tamanho += value.byteLength;
    if (tamanho > limitePedido) {
      await reader.cancel().catch(() => {});
      throw new RangeError();
    }
    corpo += decoder.decode(value, { stream: true });
  }
  return JSON.parse(corpo + decoder.decode());
}

function decodificar(url: unknown, tipo: string, limite: number) {
  const prefixo = "data:" + tipo + ";base64,";
  if (typeof url !== "string" || !url.startsWith(prefixo) || url.length > limite)
    return null;
  const base64 = url.slice(prefixo.length);
  if (!base64.length || base64.length % 4 || /[^A-Za-z0-9+/=]/.test(base64))
    return null;
  try {
    return atob(base64);
  } catch {
    return null;
  }
}

// Estrutura PCM mono gerada pelo cliente. O limite depende das amostras, não
// apenas do tamanho informado pelo remetente.
function audioValido(url: unknown) {
  const s = decodificar(url, "audio/wav", 960_100);
  if (!s || s.length < 44 + 4800 || s.length > 44 + 15 * 48000 || s.length % 2)
    return false;
  const v = new DataView(
    Uint8Array.from(s.slice(0, 44), (c) => c.charCodeAt(0)).buffer,
  );
  return (
    s.startsWith("RIFF") &&
    s.slice(8, 16) === "WAVEfmt " &&
    s.slice(36, 40) === "data" &&
    v.getUint32(4, true) === s.length - 8 &&
    v.getUint32(16, true) === 16 &&
    v.getUint16(20, true) === 1 &&
    v.getUint16(22, true) === 1 &&
    v.getUint32(24, true) === 24000 &&
    v.getUint32(28, true) === 48000 &&
    v.getUint16(32, true) === 2 &&
    v.getUint16(34, true) === 16 &&
    v.getUint32(40, true) === s.length - 44
  );
}

function fotoValida(url: unknown) {
  const s = decodificar(url, "image/jpeg", 1_300_000);
  if (!s || !s.startsWith("\xff\xd8") || !s.endsWith("\xff\xd9")) return false;
  const inteiro = (i: number) => s.charCodeAt(i) * 256 + s.charCodeAt(i + 1);
  let dimensoes = false;
  for (let i = 2; i + 4 < s.length;) {
    if (s.charCodeAt(i++) !== 255) return false;
    const marcador = s.charCodeAt(i++);
    const n = inteiro(i);
    if (n < 2 || i + n >= s.length) return false;
    if (marcador === 0xda) return dimensoes;
    if (marcador === 0xc0 || marcador === 0xc2) {
      if (dimensoes || n < 8) return false;
      const altura = inteiro(i + 3),
        largura = inteiro(i + 5);
      if (!altura || !largura || Math.max(altura, largura) > 1024) return false;
      dimensoes = true;
    }
    // Não aceitar EXIF (inclui geolocalização), comentários ou outros quadros.
    else if (
      marcador === 0xe1 ||
      marcador === 0xfe ||
      (marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4)
    )
      return false;
    i += n;
  }
  return false;
}

export function lerAnexos(entrada: unknown): Anexos | null | undefined {
  if (entrada === undefined) return undefined;
  if (
    !entrada ||
    typeof entrada !== "object" ||
    Array.isArray(entrada) ||
    Object.keys(entrada).some((k) => k !== "foto" && k !== "audio")
  )
    return null;
  const { foto, audio } = entrada as Anexos;
  if (foto !== undefined && !fotoValida(foto)) return null;
  if (audio !== undefined && !audioValido(audio)) return null;
  if (!foto && !audio) return null;
  return { foto, audio };
}

export function tipoAnexo(a: Anexos) {
  return a.foto && a.audio ? "Foto e áudio" : a.foto ? "Foto" : "Áudio";
}

export function entradaComAnexos(text: string, anexos: Anexos) {
  return [
    {
      role: "user",
      content: [
        { type: "input_text", text },
        ...(anexos.foto
          ? [{ type: "input_image", image_url: anexos.foto, detail: "auto" }]
          : []),
        ...(anexos.audio ? [{ type: "input_audio", audio_url: anexos.audio }] : []),
      ],
    },
  ];
}
