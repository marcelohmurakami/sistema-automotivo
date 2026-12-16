export async function reduzirFoto(
  arquivo: File,
  destino?: "diagnostico",
): Promise<string> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(arquivo.type) ||
    arquivo.size > 15_000_000
  )
    throw new Error("Escolha uma foto JPG, PNG ou WebP de até 15 MB.");
  const bmp = await createImageBitmap(arquivo);
  try {
    const escala = Math.min(
      1,
      (destino === "diagnostico" ? 1024 : 1600) / Math.max(bmp.width, bmp.height),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível preparar a imagem.");
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.8);
    if (data.length > (destino === "diagnostico" ? 1_300_000 : 2_000_000))
      throw new Error(
        "Foto muito grande após compressão. Aproxime o detalhe que deseja registrar e fotografe novamente.",
      );
    return data;
  } finally {
    bmp.close();
  }
}
