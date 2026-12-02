// Somente leituras financeiras nas 26 empresas fictícias existentes.
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { sessaoQa } from "./sessoes-qa-concorrencia-20261116.mjs";

const destino = "output/detalhado-independente-20261202";
await mkdir(destino, { recursive: true });
const contas = JSON.parse(
  await readFile("output/contas-teste/20261019/credenciais.local.json", "utf8"),
).contas;
assert.equal(contas.length, 26);
const env = Object.fromEntries(
  (await readFile(".env.local", "utf8"))
    .split(/\r?\n/)
    .filter((x) => /^VITE_SUPABASE_/.test(x))
    .map((x) => {
      const i = x.indexOf("=");
      return [
        x.slice(0, i),
        x
          .slice(i + 1)
          .trim()
          .replace(/^['"]|['"]$/g, ""),
      ];
    }),
);
const resultados = [];
const grupos = [
  "receita",
  "receita_financeira",
  "deducoes",
  "custos",
  "operacionais",
  "despesa_financeira",
  "tributo_lucro",
];
try {
  for (const conta of contas) {
    assert(conta.empresa.startsWith("ZZ [TESTE 20261019] "));
    const api = createClient(
      "https://sistema-automotivo.vercel.app/_supabase",
      env.VITE_SUPABASE_PUBLISHABLE_KEY,
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          fetch: (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(45000) }),
        },
      },
    );
    await sessaoQa(api, conta);
    const calls = [];
    const rpc = async (nome, inicio, fim) => {
      const start = performance.now();
      const { data, error } = await api.rpc(nome, {
        p_oficina: conta.empresa_id,
        p_inicio: inicio,
        p_fim: fim,
      });
      calls.push({
        nome,
        inicio,
        fim,
        segundos: +((performance.now() - start) / 1000).toFixed(3),
        ok: !error,
      });
      if (error) throw Error(conta.especialidade + ": " + nome + ": " + error.message);
      return data;
    };
    for (const [inicio, fim] of [
      ["2026-11-01", "2026-11-30"],
      ["2026-12-01", "2026-12-02"],
    ]) {
      const categorias = await rpc("consultar_detalhamento_apuracao", inicio, fim);
      const apuracao = await rpc("consultar_apuracao_completa", inicio, fim);
      assert.equal(
        new Set(categorias.map((c) => c.grupo + ":" + c.categoria)).size,
        categorias.length,
      );
      for (const grupo of grupos)
        assert.equal(
          categorias.filter((c) => c.grupo === grupo).reduce((s, c) => s + c.valor, 0),
          apuracao.grupos[grupo] || 0,
          conta.especialidade + " " + grupo,
        );
      assert.equal(
        categorias.reduce(
          (s, c) =>
            s +
            (["receita", "receita_financeira"].includes(c.grupo) ? c.valor : -c.valor),
          0,
        ),
        apuracao.resultado_liquido,
      );
      resultados.push({
        perfil: conta.especialidade,
        ramo: conta.ramo,
        inicio,
        fim,
        categorias: categorias.length,
        resultado_centavos: apuracao.resultado_liquido,
        verificacoes: 9,
        ok: true,
      });
    }
    resultados.at(-1).calls = calls;
    console.log(
      "PASS",
      conta.especialidade,
      calls.map((x) => x.segundos + "s").join(" / "),
    );
    await writeFile(
      destino + "/publicado-parcial.json",
      JSON.stringify(resultados, null, 2),
    );
  }
} catch (e) {
  process.exitCode = 1;
  console.error(e.message);
} finally {
  await writeFile(
    destino + "/publicado.json",
    JSON.stringify(
      {
        ok: !process.exitCode,
        somente_leitura: true,
        empresas_ficticias: true,
        subsistemas: new Set(resultados.map((x) => x.perfil)).size,
        verificacoes: resultados.reduce((s, x) => s + x.verificacoes, 0),
        resultados,
      },
      null,
      2,
    ),
  );
}
