/** A sessão nunca pode manter a entrada pendente sem uma saída para o usuário. */
export const limiteEsperaSessao = 12_000;

export function erroEsperaSessao() {
  return Object.assign(
    new Error(
      "A conexão demorou para responder. Tente novamente; sua sessão e seus dados neste aparelho foram preservados.",
    ),
    {
      name: "TimeoutError",
      code: "AUTH0",
    },
  );
}

export async function limitarEsperaSessao<T>(
  operacao: PromiseLike<T>,
  limite = limiteEsperaSessao,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operacao,
      new Promise<never>((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(erroEsperaSessao()), limite);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
