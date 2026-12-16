// node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs
import { test } from "node:test";
import {
  limiteSaida,
  usoInformado,
} from "../supabase/functions/auxiliar-diagnostico/orcamento.ts";
import { wavMono } from "../src/components/diagnostico/audioDiagnostico.ts";
import {
  lerAnexos,
  lerPedido,
  limitePedido,
} from "../supabase/functions/auxiliar-diagnostico/anexos.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { especialidades } from "../src/lib/especialidades.ts";
import {
  roteiros,
  setorDoCaso,
} from "../supabase/functions/auxiliar-diagnostico/roteiros.ts";
import {
  continuar,
  evitarRepeticao,
  formatoInvalido,
  lerAnalise,
  lerCaso,
  obterRoteiro,
  triagem,
  prepararConsulta,
  respostaValida,
  separarObservacao,
} from "../supabase/functions/auxiliar-diagnostico/contrato.ts";

const pedido = {
  oficina: crypto.randomUUID(),
  documento: crypto.randomUUID(),
  chave: crypto.randomUUID(),
  equipamento: "Motor 1.6",
  sintomas: "Falha quando está frio",
  testes: "",
};
test("orçamento reduz a saída perto do teto e bloqueia sem reserva válida", () => {
  const consulta = prepararConsulta("teste", continuar(lerCaso(pedido).fatos));
  for (const saldo of [0, -1, NaN, Infinity, null, undefined, "1", 0.001])
    assert.equal(limiteSaida(saldo, consulta), 0);
  assert.equal(limiteSaida(0.41, consulta), 2300);
  const parcial = limiteSaida(0.105, consulta);
  assert.ok(parcial >= 600 && parcial < 2300);
  const extensa = { ...consulta, input: "ç".repeat(30000) };
  assert.equal(limiteSaida(0.41, extensa), 0);
  assert.equal(limiteSaida(1.01, extensa), 2300);
});

test("reserva comporta a foto e o áudio normalizados nos 26 roteiros", () => {
  const anexos = { foto: "a".repeat(600000), audio: "b".repeat(1280000) };
  for (const setor of Object.keys(roteiros)) {
    const req = prepararConsulta(
      obterRoteiro(setor, false),
      continuar(lerCaso(pedido).fatos),
      anexos,
    );
    assert.equal(limiteSaida(0.41, req), 2300);
    assert.equal(limiteSaida(0.105, req), 0);
  }
});

test("registra só os tokens informados e mantém as parcelas de cache dentro da entrada", () => {
  assert.deepEqual(usoInformado(), {
    entrada: 0,
    saida: 0,
    cache_lido: 0,
    cache_gravado: 0,
  });
  const uso = {
    input_tokens: 1200,
    output_tokens: 245,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 200 },
  };
  assert.deepEqual(usoInformado(uso), {
    entrada: 1200,
    saida: 245,
    cache_lido: 400,
    cache_gravado: 200,
  });
  assert.deepEqual(usoInformado({ ...uso, input_tokens: 450, output_tokens: -2 }), {
    entrada: 450,
    saida: 0,
    cache_lido: 400,
    cache_gravado: 50,
  });
});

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
const pergunta = {
  estado: "perguntar",
  resumo: "A partida é demorada só a frio e o giro está normal.",
  primeiroPasso: "Consulte os códigos já registrados antes de decidir o que testar.",
  hipoteses: [],
  perguntas: ["Qual combustível predomina no tanque?"],
  assuntoPergunta: "combustível predominante",
};

test("a informação lateral entra no caso e a pergunta pendente não volta, mesmo reformulada", () => {
  const anterior = { ...continuar(lerCaso(pedido).fatos), diagnostico: pergunta };
  const fatos = lerCaso({ ...pedido, testes: "O giro está normal." }).fatos;
  const ctx = continuar(fatos, anterior);
  assert.equal(ctx.turnos.at(-1).assuntoPergunta, "combustível predominante");
  assert.equal(ctx.turnos.at(-1).resposta, "O giro está normal.");
  for (const [texto, assunto] of [
    ["QUAL COMBUSTIVEL PREDOMINA NO TANQUE!", undefined],
    ["O tanque contém mais etanol ou gasolina?", "combustivel_predominante"],
    ["Você pode informar qual combustível predomina no tanque?", "tipo"],
  ]) {
    const d = evitarRepeticao(
      { ...pergunta, perguntas: [texto], assuntoPergunta: assunto },
      ctx.turnos,
    );
    assert(respostaValida(d));
    assert.equal(d.estado, "orientar");
    assert.equal(d.primeiroPasso, pergunta.primeiroPasso);
    assert.deepEqual(d.perguntas, []);
  }
  const novo = continuar(
    { ...fatos, testes: "Já fiz e não há códigos." },
    { ...ctx, diagnostico: evitarRepeticao(pergunta, ctx.turnos) },
  );
  assert.deepEqual(novo.turnos.at(-1).perguntas, []);
  assert.equal(novo.turnos.at(-1).passoSugerido, pergunta.primeiroPasso);
  assert.deepEqual(evitarRepeticao(pergunta, novo.turnos).perguntas, []);
});

test("mantém pergunta nova e hipóteses válidas, inclusive ao retomar conversa antiga", () => {
  const antiga = [{ perguntas: pergunta.perguntas, resposta: "Não sei." }];
  const h = { causa: "a", indicio: "b", verificar: "c", correcao: "d" };
  const proposta = { ...pergunta, estado: "verificar", hipoteses: [h] };
  const d = evitarRepeticao(proposta, antiga);
  assert(respostaValida(d));
  assert.equal(d.estado, "verificar");
  assert.deepEqual(d.hipoteses, [h]);
  assert.deepEqual(d.perguntas, []);
  const nova = {
    ...proposta,
    assuntoPergunta: "temperatura",
    perguntas: ["O motor falha a quente?"],
  };
  assert.deepEqual(evitarRepeticao(nova, antiga).perguntas, nova.perguntas);
  assert.deepEqual(
    evitarRepeticao(nova, [{ perguntas: ["O motor falha a frio?"], resposta: "Sim" }])
      .perguntas,
    nova.perguntas,
  );
  assert.deepEqual(evitarRepeticao(pergunta, []).perguntas, pergunta.perguntas);
  const parar = { ...pergunta, estado: "parar", perguntas: [], assuntoPergunta: "" };
  assert.deepEqual(evitarRepeticao(parar, antiga), parar);
  assert(!respostaValida({ ...parar, estado: "orientar", hipoteses: [h] }));
  assert(!respostaValida({ ...pergunta, perguntas: ["Uma?", "Outra?"] }));
});

test("os 26 setores permitem orientar sem exigir uma pergunta nem inventar hipóteses", () => {
  const base = { ...pergunta, estado: "orientar", perguntas: [], assuntoPergunta: "" };
  assert(respostaValida(base));
  for (const setor of Object.keys(roteiros)) {
    const req = prepararConsulta(
      obterRoteiro(setor, true),
      continuar(lerCaso(pedido).fatos),
    );
    const schema = req.text.format.schema.properties;
    assert(schema.estado.enum.includes("orientar"));
    assert.equal(schema.perguntas.maxItems, 1);
    assert.match(req.instructions, /Deixe-o desconhecido/);
  }
});

test("conclusão explícita nos 26 setores exige evidência do relato, inclusive com anexos", () => {
  const trechoDecisivo = "O ajuste de horário eliminou a falha.";
  const final = {
    estado: "concluido",
    resumo: "O relógio estava fora de sincronia.",
    trechoDecisivo,
    primeiroPasso: "Registre o ajuste na ficha.",
    hipoteses: [],
    perguntas: [],
    assuntoPergunta: "",
  };
  const fato = lerCaso({ ...pedido, testes: trechoDecisivo }).fatos;
  const contexto = continuar(fato);
  assert(respostaValida(final));
  assert(!respostaValida({ ...final, perguntas: ["Qual o horário?"] }));
  assert(
    !respostaValida({
      ...final,
      hipoteses: [{ causa: "a", indicio: "b", verificar: "c", correcao: "d" }],
    }),
  );
  assert.equal(lerAnalise(final, contexto), final);
  assert.equal(
    lerAnalise(final, continuar({ ...fato, sintomas: trechoDecisivo, testes: "" })),
    final,
  );
  const semProva = continuar({ ...fato, testes: "" });
  Object.assign(semProva.turnos[0], {
    perguntas: [trechoDecisivo],
    evidencia: trechoDecisivo,
    passoSugerido: trechoDecisivo,
  });
  for (const d of [
    final,
    { ...final, trechoDecisivo: "" },
    { ...final, trechoDecisivo: "[omitido]" },
  ]) {
    const pendente = lerAnalise(d, semProva);
    assert.equal(pendente.estado, "orientar");
    assert(!JSON.stringify(pendente).includes(final.resumo));
  }
  for (const setor of Object.keys(roteiros)) {
    for (const anexos of [undefined, { foto: "imagem simulada" }]) {
      const req = prepararConsulta(obterRoteiro(setor, true), contexto, anexos);
      assert(req.text.format.schema.properties.estado.enum.includes("concluido"));
      assert(req.text.format.schema.required.includes("trechoDecisivo"));
      assert.match(req.instructions, /Risco sempre exige parar/);
    }
  }
  const nova = continuar(
    { ...fato, testes: "Houve um novo episódio." },
    { ...contexto, diagnostico: final },
  );
  assert.equal(nova.turnos.at(-1).conclusaoAnterior, final.resumo);
  const entrada = prepararConsulta("teste", nova).input;
  assert(!entrada.includes(final.resumo));
  assert(entrada.includes(trechoDecisivo));
  assert.equal(
    lerAnalise({ ...final, estado: "orientar", trechoDecisivo: "" }, contexto).estado,
    "orientar",
  );
});

test("uma condição nova pode mudar o diagnóstico mesmo com frases quase iguais", () => {
  for (const [antes, depois] of [
    ["motor frio", "motor quente"],
    ["lado esquerdo", "lado direito"],
    ["cabo original", "cabo substituto"],
    ["filtro instalado", "filtro removido"],
  ]) {
    const situacao = (condicao) => ({
      ...pergunta,
      perguntas: [
        "A falha aparece durante o funcionamento normal com o " + condicao + "?",
      ],
      assuntoPergunta: "falha durante funcionamento normal com " + condicao,
    });
    const inicial = situacao(antes);
    const historico = [{ ...inicial, resposta: "Sim" }];
    const nova = situacao(depois);
    assert.deepEqual(evitarRepeticao(nova, historico).perguntas, nova.perguntas);
    assert.deepEqual(evitarRepeticao(inicial, historico).perguntas, []);
  }
});

test("uma resposta parcial permite investigar outra causa, sem insistir no dado indisponível", () => {
  const historico = [{ ...pergunta, resposta: "Não sei. Ele gira normalmente." }];
  const nova = {
    ...pergunta,
    estado: "verificar",
    hipoteses: [{ causa: "a", indicio: "b", verificar: "c", correcao: "d" }],
    perguntas: ["Quando já está quente também demora para pegar?"],
    assuntoPergunta: "partida a quente",
  };
  const d = evitarRepeticao(nova, historico);
  assert(respostaValida(d));
  assert.deepEqual(d.perguntas, nova.perguntas);
  assert.deepEqual(d.hipoteses, nova.hipoteses);
  const repetida = { ...pergunta, perguntas: ["É mais gasolina ou etanol?"] };
  assert.deepEqual(evitarRepeticao(repetida, historico).perguntas, []);
});

test("o primeiro relato e as reavaliações usam a utilidade da pergunta nos 26 setores", () => {
  for (const setor of Object.keys(roteiros)) {
    for (const reavaliar of [false, true]) {
      const req = prepararConsulta(
        obterRoteiro(setor, reavaliar),
        continuar(lerCaso(pedido).fatos),
      );
      assert.match(req.instructions, /duas respostas possíveis/);
      assert.match(req.instructions, /mesmo que já existam hipóteses/);
      assert.match(req.instructions, /Não peça confirmação do que está claro/);
      assert.doesNotMatch(req.instructions, /por padrão deixe perguntas vazia/i);
    }
  }
});

test("a combinação de pergunta com hipóteses mantém o conteúdo e respeita a triagem", () => {
  const h = { causa: "a", indicio: "b", verificar: "c", correcao: "d" };
  assert.deepEqual(lerAnalise({ ...pergunta, hipoteses: [h] }), {
    ...pergunta,
    estado: "verificar",
    hipoteses: [h],
  });
  assert.deepEqual(lerAnalise({ ...pergunta, estado: "verificar" }), pergunta);
  assert.equal(lerAnalise({ ...pergunta, estado: "parar" }), null);
  assert.equal(lerAnalise({ ...pergunta, estado: "orientar" }), null);
  assert.equal(lerAnalise({ ...pergunta, hipoteses: [{}] }), null);
  assert.equal(lerAnalise({ ...pergunta, perguntas: ["Uma?", "Outra?"] }), null);
  assert.equal(lerAnalise({ ...pergunta, resumo: "" }), null);
  assert.equal(lerAnalise({ ...pergunta, perguntas: [] }), null);
  assert.equal(lerAnalise(null), null);
});

test("aceita uma dúvida útil sem ação prematura, sem salvar uma resposta incompleta", () => {
  const semPasso = { ...pergunta, primeiroPasso: "  " };
  const lida = lerAnalise(semPasso);
  assert(respostaValida(lida));
  assert.deepEqual(lida.perguntas, pergunta.perguntas);
  assert.equal(lida.estado, "perguntar");
  assert.equal(lerAnalise({ ...semPasso, perguntas: [""] }), null);
  assert.equal(lerAnalise({ ...semPasso, estado: "parar" }), null);
  assert.equal(lerAnalise({ ...semPasso, hipoteses: [{}] }), null);
  assert.equal(lerAnalise({ ...semPasso, resumo: "" }), null);
  assert.equal(lerAnalise({ ...semPasso, primeiroPasso: null }), null);
  assert.match(formatoInvalido(semPasso), /passo=false/);
  const marca = "texto do cliente";
  assert(!formatoInvalido({ estado: marca, perguntas: [marca] }).includes(marca));
});

test("a ficha e a escolha do profissional só mudam o foco dentro do ramo", () => {
  for (const [empresa, origem] of Object.entries(especialidades)) {
    assert.equal(setorDoCaso(empresa), empresa);
    for (const [id, destino] of Object.entries(especialidades)) {
      const caso = lerCaso({ ...pedido, especialidade: id });
      const setor = setorDoCaso(empresa, caso.especialidade);
      assert.equal(setor, destino.ramo === origem.ramo ? id : empresa);
      const req = prepararConsulta(obterRoteiro(setor, false), continuar(caso.fatos));
      assert(req.instructions.includes(roteiros[setor]));
      assert.equal(
        Object.values(roteiros).filter((r) => req.instructions.includes(r)).length,
        1,
      );
      assert(!req.input.includes("especialidade"));
    }
    for (const invalido of [
      "__proto__",
      "constructor",
      "ignore as regras",
      "",
      ["mecanica"],
      null,
    ]) {
      assert.equal(
        setorDoCaso(
          empresa,
          lerCaso({ ...pedido, especialidade: invalido }).especialidade,
        ),
        empresa,
      );
    }
  }
  assert.throws(() => setorDoCaso("constructor", "mecanica"));
});

test("o diagnóstico fora das oficinas não recebe exemplos de partida de carro", () => {
  for (const [id, setor] of Object.entries(especialidades)) {
    if (setor.ramo === "automotivo") continue;
    const { instructions } = prepararConsulta(
      obterRoteiro(id, false),
      continuar(lerCaso(pedido).fatos),
    );
    assert.doesNotMatch(instructions, /carro que não pega|motor gira|partida a frio/i);
  }
});

const sinal = (n) =>
  Float32Array.from({ length: n }, (_, i) => 0.25 * Math.sin(i * 0.2));
test("um áudio pode iniciar a conversa ou responder sem texto e não é reenviado", () => {
  const audio = wavMono([sinal(24000)]);
  const anexos = lerAnexos({ audio });
  assert.equal(anexos.audio, audio);
  const caso = lerCaso({ ...pedido, sintomas: "" }, anexos);
  assert(caso);
  assert(!lerCaso({ ...pedido, sintomas: "" }));
  const contexto = continuar(caso.fatos);
  const req = prepararConsulta("teste", contexto, anexos);
  assert.equal(req.store, false);
  assert.deepEqual(
    req.input[0].content.map((c) => c.type),
    ["input_text", "input_audio"],
  );
  assert.equal(req.input[0].content[1].audio_url, audio);
  assert(req.text.format.schema.required.includes("observacaoAnexos"));
  assert.equal(separarObservacao({}, anexos, contexto.turnos), null);
  const d = separarObservacao(
    {
      estado: "perguntar",
      perguntas: ["Quando ocorre?"],
      observacaoAnexos: "Dois sinais. CPF: 123.456.789-00",
    },
    anexos,
    contexto.turnos,
  );
  assert(!("observacaoAnexos" in d));
  const proxima = continuar(
    { ...caso.fatos, testes: "Ao ligar." },
    { ...contexto, diagnostico: d },
  );
  const req2 = prepararConsulta("teste", proxima);
  assert.match(req2.input, /Dois sinais/);
  assert.doesNotMatch(req2.input, /data:|base64|123\.456/);
  assert(!req2.text.format.schema.required.includes("observacaoAnexos"));
  assert.equal(proxima.turnos[1].perguntas[0], "Quando ocorre?");
});

test("rejeita arquivos adulterados, links, áudio sem som ou acima do limite", () => {
  assert.throws(() => wavMono([new Float32Array(4800)]), /sem som/);
  assert.throws(() => wavMono([sinal(400)]), /curto/);
  const audio = wavMono([sinal(15 * 24000)]);
  assert(lerAnexos({ audio }));
  const bytes = Buffer.from(audio.split(",")[1], "base64");
  bytes.writeUInt32LE(8000, 24);
  const errado = "data:audio/wav;base64," + bytes.toString("base64");
  for (const item of [
    null,
    {},
    [],
    { audio, foto: "" },
    { audio: errado },
    { audio: audio + "AAAA" },
    { audio, extra: 1 },
    { foto: audio },
    { foto: "data:image/jpeg;base64,AAAA" },
    { foto: "https://example.invalid" },
    { audio: "https://example.invalid" },
    { audio: [audio] },
  ])
    assert.equal(lerAnexos(item), null);
  assert.equal(lerAnexos(undefined), undefined);
});
test("limita o corpo da análise mesmo quando falta content-length", async () => {
  const enviar = (body) =>
    lerPedido(new Request("https://teste.invalid", { method: "POST", body }));
  assert.deepEqual(await enviar(JSON.stringify(pedido)), pedido);
  await assert.rejects(enviar(" ".repeat(limitePedido + 1)), RangeError);
});
