import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// A ficha só monta os campos depois do primeiro evento toggle. Renderize a
// implementação real, sem forçar estado de hooks ou substituir os formulários.
export async function abrirBancadaFicha() {
  const ambiente = process.env.NODE_ENV;
  // O servidor SSR em uso na mesma suíte define development. A build do
  // navegador precisa compilar o JSX com o mesmo runtime que será empacotado.
  process.env.NODE_ENV = "production";
  let bundle;
  try {
    bundle = await build({
      configFile: false,
      envDir: false,
      logLevel: "error",
      plugins: [react()],
      define: { "process.env.NODE_ENV": JSON.stringify("production") },
      build: {
        write: false,
        minify: true,
        lib: {
          entry: resolve("scripts/fixtures/ficha-interativa.jsx"),
          name: "Ficha",
          formats: ["iife"],
        },
      },
    });
  } finally {
    if (ambiente === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = ambiente;
  }
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROME });
  try {
    const pagina = await browser.newPage();
    const erros = [];
    pagina.on("pageerror", (e) => erros.push(e.message));
    await pagina.addScriptTag({
      content: output.find((x) => x.type === "chunk" && x.isEntry).code,
    });
    assert.deepEqual(erros, []);
    return {
      async abrir(valor, props = {}) {
        await pagina.evaluate(
          ([valor, props]) => window.Ficha.montar(valor, props),
          [valor, props],
        );
        const ficha = pagina.locator("details.ficha-especialidade");
        assert.equal(await ficha.locator("input,select,textarea").count(), 0);
        await ficha.locator("summary").first().click();
        await ficha.locator("p.texto-suave").first().waitFor({ state: "attached" });
        return ficha.evaluate((el) => el.outerHTML);
      },
      fechar: () => browser.close(),
    };
  } catch (e) {
    await browser.close();
    throw e;
  }
}
