// Uso exclusivo dos painéis de leitura. A consulta ao modelo e as gravações
// ficam fora desta função. Cada tentativa cancela a anterior antes de repetir.
export async function lerPainel<T>(
  sinal: AbortSignal,
  ler: (s: AbortSignal) => Promise<T>,
  prazos = [4000, 8000],
): Promise<T> {
  for (const [i, ms] of prazos.entries()) {
    sinal.throwIfAborted();
    const prazo = AbortSignal.timeout(ms);
    const ativo = AbortSignal.any([sinal, prazo]);
    try {
      const dados = await ler(ativo);
      ativo.throwIfAborted();
      return dados;
    } catch (e) {
      sinal.throwIfAborted();
      const rede =
        e &&
        typeof e === "object" &&
        "message" in e &&
        /Failed to fetch|NetworkError|Load failed|network request failed/i.test(
          String(e.message),
        );
      if (!prazo.aborted && !rede) throw e;
      if (i === prazos.length - 1)
        throw Error(
          "Não consegui consultar os dados a tempo. Verifique a conexão e tente novamente.",
          { cause: e },
        );
    }
  }
  throw Error("Consulta sem prazo.");
}
