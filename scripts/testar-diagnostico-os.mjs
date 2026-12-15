// node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { fluxo, roteiros } from "../n8n/gerar-diagnostico.mjs";
import {
  lerCaso,
  obterRoteiro,
  triagem,
  prepararConsulta,
  respostaValida,
} from "../supabase/functions/auxiliar-diagnostico/contrato.ts";

const pedido = {
  oficina: crypto.randomUUID(),
  documento: crypto.randomUUID(),
  chave: crypto.randomUUID(),
  equipamento: "Motor 1.6",
  sintomas: "Falha quando está frio",
  testes: "",
};
test("workflow exportado e roteiros gerados conferem com todos os setores do sistema", async () => {
  const ler = (f) => readFile(new URL("../" + f, import.meta.url), "utf8");
  assert.deepEqual(
    JSON.parse(await ler("n8n/workflows/03-diagnostico-tecnico.json")),
    fluxo,
  );
  const setores = [
    ...(await ler("src/lib/especialidades.ts")).matchAll(/^  (\w+): \{/gm),
  ].map((m) => m[1]);
  assert.equal(setores.length, 26);
  assert.deepEqual(setores.sort(), Object.keys(roteiros).sort());
  for (const setor of setores) {
    for (const reavaliar of [false, true]) {
      let item = { json: { body: { setor, reavaliar } } };
      for (const node of fluxo.nodes.slice(1)) {
        [item] = runInNewContext(
          "(()=>{" + node.parameters.jsCode + "})()",
          { $input: { first: () => item } },
          { timeout: 1000 },
        );
      }
      assert.equal(item.json.model, "gpt-6.3-astra");
      const r = await obterRoteiro(setor, reavaliar);
      assert.equal(item.json.instructions, r.instructions);
      assert.match(r.instructions, reavaliar ? /resultados relatados/ : /teste seguro/);
    }
  }
  await assert.rejects(obterRoteiro("constructor", false));
});
test("o modelo só recebe os dados técnicos revisados e mascarados", () => {
  const caso = lerCaso({
    ...pedido,
    cliente: "nome omitido",
    total: 23456,
    equipamento: "Motor 1.6 ABC1D23",
    testes: "CPF: 123.456.789-00, (11) 99999-1234, qa@example.com, senha: 3125",
  });
  const r = prepararConsulta("teste", caso.fatos);
  assert.deepEqual(Object.keys(JSON.parse(r.input)).sort(), [
    "equipamento",
    "sintomas",
    "testes",
  ]);
  for (const valor of [
    "ABC1D23",
    "123.456",
    "99999",
    "@",
    "3125",
    pedido.oficina,
    pedido.documento,
    "nome omitido",
    "23456",
  ])
    assert(!r.input.includes(valor));
  assert.equal(r.store, false);
  assert.equal(r.text.format.strict, true);
  assert.equal(r.model, "gpt-6.3-astra");
});
test("rejeita campos inválidos e evita consultas em situações de risco", () => {
  for (const [campo, v] of Object.entries({
    chave: null,
    oficina: [],
    documento: "a",
    sintomas: "x",
    testes: "a".repeat(1001),
    equipamento: 123,
  }))
    assert.equal(lerCaso({ ...pedido, [campo]: v }), null);
  for (const sintomas of [
    "Bateria inchada",
    "Vazamento de combustível",
    "Cheiro de gás no local",
    "Carro sem freios",
  ])
    assert.match(triagem({ ...pedido, sintomas }), /Interrompa/);
  assert.equal(triagem(lerCaso(pedido).fatos), null);
});
test("resposta de segurança ou de esclarecimento não inclui reparo especulativo", () => {
  const base = {
    estado: "parar",
    resumo: "Alerta",
    primeiroPasso: "Interromper",
    hipoteses: [],
    perguntas: [],
  };
  const h = {
    causa: "causa",
    indicio: "indício",
    verificar: "teste",
    correcao: "condicional",
  };
  assert(respostaValida(base));
  assert(!respostaValida({ ...base, hipoteses: [h] }));
  assert(!respostaValida({ ...base, estado: "perguntar" }));
  assert(
    respostaValida({ ...base, estado: "perguntar", perguntas: ["Qual o modelo?"] }),
  );
  assert(!respostaValida({ ...base, estado: "verificar", hipoteses: [h, h, h, h] }));
  assert(respostaValida({ ...base, estado: "verificar", hipoteses: [h] }));
});
