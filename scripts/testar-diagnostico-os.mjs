// node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { roteiros } from "../supabase/functions/auxiliar-diagnostico/roteiros.ts";
import {
  continuar,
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
test("diagnóstico direto pelo Supabase nos 26 setores", async () => {
  const ler = (f) => readFile(new URL("../" + f, import.meta.url), "utf8");
  const edge = await ler("supabase/functions/auxiliar-diagnostico/index.ts");
  const contrato = await ler("supabase/functions/auxiliar-diagnostico/contrato.ts");
  assert.doesNotMatch(edge + contrato, /n8n|webhook/i);
  assert.match(edge, /api\.openai\.com\/v1\/responses/);
  const setores = [
    ...(await ler("src/lib/especialidades.ts")).matchAll(/^  (\w+): \{/gm),
  ].map((m) => m[1]);
  assert.equal(setores.length, 26);
  assert.deepEqual(setores.sort(), Object.keys(roteiros).sort());
  for (const setor of setores) {
    for (const reavaliar of [false, true]) {
      assert.match(
        obterRoteiro(setor, reavaliar),
        reavaliar ? /resultados relatados/ : /teste seguro/,
      );
    }
  }
  assert.throws(() => obterRoteiro("constructor", false));
});
test("o modelo só recebe os dados técnicos revisados e mascarados", () => {
  const caso = lerCaso({
    ...pedido,
    cliente: "nome omitido",
    total: 23456,
    equipamento: "Motor 1.6 ABC1D23",
    testes: "CPF: 123.456.789-00, (11) 99999-1234, qa@example.com, senha: 3125",
  });
  const r = prepararConsulta("teste", continuar(caso.fatos));
  assert.deepEqual(Object.keys(JSON.parse(r.input)).sort(), [
    "equipamento",
    "sintomas",
    "turnos",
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
test("mantém anos e modelos curtos sem expor placas, telefones e documentos", () => {
  for (const testes of [
    "Gol 2018",
    "ano 2019",
    "Fox 2010/2011",
    "Uno 1999",
    "BMW 2022",
    "Fit 2007",
    "O ano era 2024, corrigi agora.",
    "O modelo era 2021",
    "O ano de fabricação foi 2020",
    "Na verdade, era 2019",
    "O ANO ERA 2023",
    "Corrigi pra 2018",
    "Esta é a referência Ônix 2011.",
    "O\u0302nix 2011",
    "Água 2024",
    "Módulo ÔNIX 2020",
  ]) {
    assert.equal(lerCaso({ ...pedido, testes }).fatos.testes, testes);
  }
  for (const testes of [
    "Placa: GOL 2018",
    "placa é GOL 2018",
    "placa era ABC 2024",
    "ERA 2024",
    "ERA-2024",
    "ERA2024",
    "GOL-2018",
    "ABC 2018",
    "ABC1D23",
    "ABC1234",
    "(11) 99999-1234",
    "123.456.789-00",
  ]) {
    assert.equal(lerCaso({ ...pedido, testes }).fatos.testes, "[omitido]");
  }
});
test("preserva o modelo acentuado e oculta a placa que vem em seguida", () => {
  const testes = "Ônix 2011, ABC-1234. Série de teste.";
  assert.equal(
    lerCaso({ ...pedido, testes }).fatos.testes,
    "Ônix 2011, [omitido]. Série de teste.",
  );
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
test("o ano e o modelo persistem, e a resposta curta fica vinculada à última pergunta", () => {
  const responder = (testes, anterior, pergunta) => {
    const { fatos } = lerCaso({ ...pedido, testes });
    return {
      ...continuar(fatos, anterior),
      diagnostico: { perguntas: [pergunta], resumo: "hipótese não confirmada" },
    };
  };
  const a = responder("", null, "Modelo e ano?");
  const b = responder("Gol 2018", a, "Acontece com motor quente?");
  const c = responder("Não", b, "Acontece na primeira partida?");
  const d = responder("Sim. Corrigindo o ano, é 2019", c, "Qual código?");
  const { input, instructions } = prepararConsulta(
    "roteiro",
    continuar(lerCaso({ ...pedido, testes: "P0301" }).fatos, d),
  );
  const dados = JSON.parse(input);
  assert.equal(dados.turnos.length, 5);
  assert.deepEqual(dados.turnos[1], {
    perguntas: ["Modelo e ano?"],
    resposta: "Gol 2018",
  });
  assert.deepEqual(dados.turnos[2], {
    perguntas: ["Acontece com motor quente?"],
    resposta: "Não",
  });
  assert.match(dados.turnos[3].resposta, /2019/);
  assert.deepEqual(dados.turnos[4], { perguntas: ["Qual código?"], resposta: "P0301" });
  assert.match(instructions, /correções posteriores prevalecem/);
  assert.doesNotMatch(input, /hipótese não confirmada/);
  assert.equal(lerCaso({ ...pedido, versao: -1 }), null);
  const novo = lerCaso({ ...pedido, turnos: d.turnos, conversa: d });
  assert.doesNotMatch(
    prepararConsulta("roteiro", continuar(novo.fatos)).input,
    /2018|2019/,
  );
});
test("a triagem preserva riscos anteriores e ignora perguntas como evidência", () => {
  const f = lerCaso(pedido).fatos;
  const memoria = { ...continuar(f), diagnostico: { perguntas: ["Cheiro de gás?"] } };
  assert.equal(triagem(f, memoria), null);
  memoria.turnos[0].resposta = "Cheiro de gás";
  assert.match(triagem(f, memoria), /Interrompa/);
});
