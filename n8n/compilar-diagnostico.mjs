import { strict as assert } from "node:assert";
import { writeFile, readFile } from "node:fs/promises";
import { roteiros, fluxo } from "./gerar-diagnostico.mjs";

const url = process.argv[2] || "http://127.0.0.1:5792/webhook/patio-diagnostico-os-v1";
assert.ok(
  [
    "http://127.0.0.1:5792/webhook/patio-diagnostico-os-v1",
    "https://n8n.murakamitech.tech/webhook/patio-diagnostico-os-v1",
  ].includes(url),
);
const arquivo = (p) => new URL(p, import.meta.url);
assert.deepEqual(
  JSON.parse(await readFile(arquivo("./workflows/03-diagnostico-tecnico.json"))),
  fluxo,
);
const src = await readFile(arquivo("../src/lib/especialidades.ts"), "utf8");
assert.deepEqual(
  Object.keys(roteiros).sort(),
  [...src.matchAll(/^  (\w+): \{/gm)].map((m) => m[1]).sort(),
);

async function solicitar(body) {
  const response = await fetch(url, {
    method: "POST",
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json" },
    redirect: "error",
  });
  assert.equal(response.status, 200);
  return response.json();
}

const matriz = {};
for (const setor of Object.keys(roteiros)) {
  const modos = [];
  for (const reavaliar of [false, true]) {
    const r = await solicitar({ setor, reavaliar });
    assert.deepEqual(
      { ...r, instructions: "" },
      { setor, versao: 1, model: "gpt-6.3-astra", reavaliar, instructions: "" },
    );
    assert.ok(
      r.instructions.startsWith(roteiros[setor] + " ") && r.instructions.length < 650,
    );
    modos.push(r.instructions);
  }
  assert.notEqual(...modos);
  matriz[setor] = modos;
}
for (const body of [
  { setor: "constructor", reavaliar: false },
  { setor: "retifica", reavaliar: "não" },
  { setor: "retifica", reavaliar: true, texto: "não permitido" },
]) {
  assert.ok((await solicitar(body)).erro);
}
await writeFile(
  arquivo("../supabase/functions/auxiliar-diagnostico/roteiros.ts"),
  "// Gerado pelo fluxo 03 do n8n. Execute node n8n/compilar-diagnostico.mjs para atualizar.\n" +
    "export const roteiros: Record<string, [string, string]> = " +
    JSON.stringify(matriz, null, 2) +
    ";\n",
);
console.log(
  Object.keys(matriz).length +
    " especialidades, dois modos e três rejeições verificados no n8n.",
);
