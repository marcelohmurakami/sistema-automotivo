const taxa = 24_000;
export const maxSegundos = 15;

// Normaliza gravações e arquivos sem enviar o original ou seus metadados.
export function wavMono(canais: Float32Array[]) {
  const n = Math.min(canais[0].length, taxa * maxSegundos);
  if (n < taxa / 10) throw Error("Áudio muito curto. Grave novamente.");
  const bytes = new Uint8Array(44 + n * 2);
  const v = new DataView(bytes.buffer);
  const rotulo = (i: number, s: string) => bytes.set(new TextEncoder().encode(s), i);
  rotulo(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  rotulo(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, taxa, true);
  v.setUint32(28, taxa * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  rotulo(36, "data");
  v.setUint32(40, n * 2, true);
  let pico = 0;
  for (let i = 0; i < n; i++) {
    let amostra = 0;
    for (const canal of canais) amostra += canal[i];
    const sinal = Math.max(-1, Math.min(1, amostra / canais.length));
    pico = Math.max(pico, Math.abs(sinal));
    v.setInt16(44 + i * 2, Math.round(sinal * 32767), true);
  }
  if (pico < 0.0001)
    throw Error("O áudio está sem som. Confira o microfone e grave novamente.");
  let binario = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binario += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return "data:audio/wav;base64," + btoa(binario);
}

function duracao(arquivo: Blob) {
  return new Promise<number>((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(arquivo);
    function concluir() {
      const segundos = audio.duration;
      clearTimeout(tempo);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(segundos);
    }
    const tempo = setTimeout(concluir, 4000);
    audio.preload = "metadata";
    audio.onloadedmetadata = concluir;
    audio.onerror = concluir;
    audio.src = url;
  });
}

export async function prepararAudio(arquivo: Blob, gravado = false) {
  if (!arquivo.size || arquivo.size > 8_000_000)
    throw Error("Escolha um áudio de até 8 MB e 15 segundos.");
  if (!gravado) {
    const segundos = await duracao(arquivo);
    if (Number.isFinite(segundos) && segundos > maxSegundos + 0.05)
      throw Error("Escolha um trecho de até 15 segundos.");
    if (!Number.isFinite(segundos) && arquivo.size > 1_000_000)
      throw Error("Duração indisponível. Escolha um áudio menor.");
  }
  let som: AudioBuffer;
  try {
    const ctx = new OfflineAudioContext(1, 1, taxa);
    som = await ctx.decodeAudioData(await arquivo.arrayBuffer());
  } catch {
    throw Error("Formato incompatível. Use MP3, WAV ou grave pelo microfone.");
  }
  if (!gravado && som.duration > maxSegundos + 0.05)
    throw Error("Escolha um trecho de até 15 segundos.");
  return wavMono(
    Array.from({ length: som.numberOfChannels }, (_, i) => som.getChannelData(i)),
  );
}
