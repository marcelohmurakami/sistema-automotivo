// Conferência independente. Todos os lançamentos são fictícios, em banco local.
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { criarCenarioSubsistemas } from "./subsistemas-fixture.mjs";

process.env.DB_VALIDATION_RUNTIME ||= resolve(
  "node_modules/@electric-sql/pglite/dist/index.js",
);
process.env.DB_VALIDATION_MIGRATION_LIMIT = "99999999999999";
const destino = "output/detalhado-independente-20261202";
await mkdir(destino, { recursive: true });
const resultados = [];
let db;
try {
  const f = await criarCenarioSubsistemas();
  db = f.db;
  const one = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const call = async (fn, args = []) => {
    await one("select set_config('request.path',$1,false)", ["/rpc/" + fn]);
    return one(
      `select public.${fn}(${args.map((_, i) => "$" + (i + 1)).join(",")})`,
      args,
    );
  };
  const grupos = [
    "receita",
    "receita_financeira",
    "deducoes",
    "custos",
    "operacionais",
    "despesa_financeira",
    "tributo_lucro",
  ];
  for (const [perfil, r] of Object.entries(f.registros)) {
    const inicio = "2026-12-01",
      fim = "2026-12-31";
    await f.login(f.ids[perfil]);
    const detalhes = (i = inicio, z = fim) =>
      call("consultar_detalhamento_apuracao", [r.w, i, z]);
    const antes = await detalhes();
    const expected = new Map(
      antes.map((x) => [
        x.grupo + ":" + x.categoria,
        { valor: x.valor, quantidade: x.quantidade },
      ]),
    );
    let checks = 0;
    const equal = (actual, expected, label) => {
      assert.deepEqual(actual, expected, perfil + ": " + label);
      checks++;
    };
    const somar = (grupo, categoria, valor, quantidade = 1) => {
      const key = grupo + ":" + categoria,
        prev = expected.get(key) || { valor: 0, quantidade: 0 };
      expected.set(key, {
        valor: prev.valor + valor,
        quantidade: prev.quantidade + quantidade,
      });
    };
    const titulo = async (natureza, categoria, valor, extra = {}) => {
      const id = randomUUID();
      await call("salvar_titulo_financeiro", [
        r.w,
        id,
        {
          natureza,
          categoria,
          valor_centavos: valor,
          descricao: "Conferência " + categoria,
          competencia: inicio,
          vencimento: fim,
          ...extra,
        },
        null,
      ]);
      return id;
    };
    const receita = await titulo("receber", "servicos", 100001);
    somar("receita", "servicos", 100001);
    await titulo("receber", "outras_receitas", 23456);
    somar("receita", "outras_receitas", 23456);
    for (const [categoria, valor, grupo] of [
      ["pessoal", 22002, "operacionais"],
      ["aluguel", 11003, "operacionais"],
      ["agua_luz", 4505, "operacionais"],
      ["impostos", 6006, "operacionais"],
      ["terceiros", 7007, "custos"],
      ["pecas_externas", 8008, "custos"],
      ["outras_despesas", 9009, "operacionais"],
    ]) {
      await titulo("pagar", categoria, valor);
      somar(grupo, categoria, valor);
    }

    // Recebimento em outra data não muda a receita reconhecida. Taxa e estorno têm sinais opostos.
    const b = await call("baixar_titulo_financeiro", [
      r.w,
      receita,
      randomUUID(),
      10000,
      333,
      inicio,
      "banco",
      "credito",
      "Taxa QA",
    ]);
    await call("estornar_baixa_financeira", [r.w, b, inicio, "Estorno de teste"]);
    await call("baixar_titulo_financeiro", [
      r.w,
      receita,
      randomUUID(),
      15000,
      200,
      inicio,
      "banco",
      "debito",
      "Taxa QA",
    ]);
    somar("despesa_financeira", "taxas", 200, 3);

    for (const [categoria, valor, grupo] of [
      ["depreciacao", 1234, "operacionais"],
      ["provisao", -235, "operacionais"],
      ["tributos_lucro", 321, "tributo_lucro"],
      ["deducoes_receita", 456, "deducoes"],
    ]) {
      await call("registrar_ajuste_apuracao", [
        r.w,
        randomUUID(),
        {
          competencia: inicio,
          categoria,
          valor,
          descricao: "Ajuste independente " + categoria,
        },
      ]);
      somar(grupo, categoria, valor);
    }
    const cancelado = await titulo("pagar", "outras_despesas", 99999);
    await call("cancelar_titulo_financeiro", [
      r.w,
      cancelado,
      1,
      "Cancelamento de teste",
    ]);
    await titulo("receber", "servicos", 77777, { competencia: "2026-11-30" });
    await titulo("pagar", "aluguel", 88888, { competencia: "2027-01-01" });
    const provisorio = await titulo("receber", "servicos", 66666);
    await db.exec("reset role");
    await db.query(
      "update public.titulos_financeiros set provisorio=true where id=$1",
      [provisorio],
    );
    // Os movimentos patrimoniais não são despesas/receitas da atividade.
    for (const [natureza, categoria] of [
      ["receber", "aporte"],
      ["receber", "saldo_inicial"],
      ["pagar", "retirada"],
      ["pagar", "compra_estoque"],
      ["pagar", "transferencia"],
    ]) {
      await db.query(
        "insert into public.titulos_financeiros(oficina_id,natureza,categoria,descricao,valor_centavos,competencia,vencimento) values($1,$2,$3,'Patrimonial QA',9900,$4,$4)",
        [r.w, natureza, categoria, inicio],
      );
    }

    await f.login(f.ids[perfil]);
    let os = null;
    if (r.proposta) {
      const q = await call("emitir_orcamento", [
        r.w,
        r.proposta.id,
        r.proposta.revisao,
        7,
        randomBytes(32).toString("hex"),
      ]);
      await call("aprovar_orcamento_interno", [r.w, q.id, q.revisao, q.versao.id]);
      os = await call("converter_orcamento_em_os", [r.w, q.id]);
    }
    await db.exec("reset role;begin");
    // Estoque vinculado a OS automotiva ou atendimento de assistência/manutenção/limpeza.
    await db.query(
      "update public.estoque_produtos set saldo=saldo-1.5 where oficina_id=$1 and item_catalogo_id=$2",
      [r.w, r.produto],
    );
    for (const quantidade of [-2, 0.5]) {
      await db.query(
        "insert into public.movimentacoes_estoque(oficina_id,item_catalogo_id,tipo,quantidade,saldo_apos,custo_centavos,motivo,ordem_servico_id,atendimento_id,chave,criado_por,criado_em) values($1,$2,'consumo_os',$3,8.5,2000,'Consumo/devolução QA',$4,$5,$6,$7,$8::date+interval '12 hours')",
        [
          r.w,
          r.produto,
          quantidade,
          os,
          r.atendimento || null,
          randomUUID(),
          f.ids[perfil],
          inicio,
        ],
      );
    }
    await db.exec("commit");
    await f.login(f.ids[perfil]);
    somar("custos", "estoque_consumido", 3000, 2);

    const started = performance.now();
    const atual = await detalhes();
    const segundos = (performance.now() - started) / 1000;
    equal(
      new Map(
        atual.map((x) => [
          x.grupo + ":" + x.categoria,
          { valor: x.valor, quantidade: x.quantidade },
        ]),
      ),
      expected,
      "valores e quantidades de todas as categorias; exclusões e estornos",
    );
    const apuracao = await call("consultar_apuracao_completa", [r.w, inicio, fim]);
    for (const grupo of grupos)
      equal(
        atual.filter((x) => x.grupo === grupo).reduce((s, x) => s + x.valor, 0),
        apuracao.grupos[grupo] || 0,
        "reconciliação " + grupo,
      );
    const total = atual.reduce(
      (s, x) =>
        s + (["receita", "receita_financeira"].includes(x.grupo) ? x.valor : -x.valor),
      0,
    );
    equal(total, apuracao.resultado_liquido, "receitas menos gastos = resultado");

    // Classificações personalizadas continuam separando receitas de despesas corretamente.
    for (const [categoria, grupo] of [
      ["outras_receitas", "receita_financeira"],
      ["aluguel", "custos"],
    ])
      await call("salvar_plano_apuracao", [
        r.w,
        categoria,
        { grupo, conta_debito: "1", conta_credito: "2" },
        null,
      ]);
    const classificado = await detalhes();
    equal(
      classificado.find((x) => x.categoria === "outras_receitas")?.grupo,
      "receita_financeira",
      "receita reclassificada",
    );
    equal(
      classificado.find((x) => x.categoria === "aluguel")?.grupo,
      "custos",
      "despesa reclassificada",
    );
    equal(
      classificado.reduce(
        (s, x) =>
          s +
          (["receita", "receita_financeira"].includes(x.grupo) ? x.valor : -x.valor),
        0,
      ),
      total,
      "reclassificação preserva resultado",
    );
    equal(await detalhes("2000-01-01", "2000-01-31"), [], "mês sem movimentos");
    for (const [i, z] of [
      [fim, inicio],
      [null, fim],
      [inicio, null],
      ["2025-01-01", fim],
    ]) {
      await assert.rejects(
        () => detalhes(i, z),
        (e) => e.code === "22023",
      );
      checks++;
    }
    await f.login(f.ids.stranger);
    await assert.rejects(
      () => detalhes(),
      (e) => e.code === "42501",
    );
    checks++;
    await f.login("", "anon");
    await assert.rejects(
      () => detalhes(),
      (e) => e.code === "42501",
    );
    checks++;

    await db.exec("reset role");
    const gerente = randomUUID();
    await db.query(
      "insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",
      [gerente, gerente + "@qa.test"],
    );
    await db.query(
      "insert into public.membros_oficina(oficina_id,usuario_id,perfil,ativo) values($1,$2,'manager',true)",
      [r.w, gerente],
    );
    await f.login(f.ids[perfil]);
    await call("salvar_restricoes_acesso", [r.w, gerente, { financeiro: "nenhum" }, 0]);
    await f.login(gerente);
    await assert.rejects(
      () => detalhes(),
      (e) => e.code === "42501",
    );
    checks++;
    await f.login(f.ids[perfil]);
    await call("salvar_restricoes_acesso", [
      r.w,
      gerente,
      { financeiro: "leitura" },
      1,
    ]);
    await f.login(gerente);
    equal(await detalhes(), classificado, "gerente com acesso somente leitura");

    await db.exec("reset role");
    await db.query(
      "insert into auth.mfa_factors(user_id,status) values($1,'verified')",
      [f.ids[perfil]],
    );
    await f.login(f.ids[perfil]);
    await one("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: f.ids[perfil], aal: "aal1" }),
    ]);
    await assert.rejects(
      () => detalhes(),
      (e) => e.code === "PT403",
    );
    checks++;
    await one("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ sub: f.ids[perfil], aal: "aal2" }),
    ]);
    equal(await detalhes(), classificado, "MFA confirmado");
    await db.exec("reset role");
    await db.query("delete from auth.mfa_factors where user_id=$1", [f.ids[perfil]]);
    await one("select set_config('request.jwt.claims','',false)");
    resultados.push({
      perfil,
      checks,
      segundos,
      resultado_centavos: total,
      categorias: atual.length,
      ok: true,
    });
    console.log("PASS", perfil, checks, segundos.toFixed(3) + "s");
  }
  assert.equal(resultados.length, 26);
} catch (e) {
  process.exitCode = 1;
  console.error(e.stack || e, e.code || "", e.where || "");
} finally {
  if (db) await db.close();
  const r = {
    ok: !process.exitCode,
    ambiente: "PGlite local; empresas fictícias; não mede a latência do site",
    subsistemas: resultados.length,
    verificacoes: resultados.reduce((n, r) => n + r.checks, 0),
    resultados,
  };
  await writeFile(destino + "/banco.json", JSON.stringify(r, null, 2));
  console.log(
    JSON.stringify({
      ok: r.ok,
      subsistemas: r.subsistemas,
      verificacoes: r.verificacoes,
    }),
  );
}
