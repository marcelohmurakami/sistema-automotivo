import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { resolve } from "node:path";
import { criarBancoLocal } from "./banco-local.mjs";

process.env.DB_VALIDATION_RUNTIME ||= resolve(
  "node_modules/@electric-sql/pglite/dist/index.js",
);
const db = await criarBancoLocal("20261202110000");
const dono = uuid();
const estranho = uuid();
const equipe = uuid();
const data = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const mes = data.slice(0, 7);
const inicio = mes + "-01";
const fim =
  mes +
  "-" +
  String(
    new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate(),
  ).padStart(2, "0");
const one = async (sql, args = []) =>
  Object.values((await db.query(sql, args)).rows[0])[0];
const call = (name, args) =>
  one(
    `select public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")})`,
    args.map((arg) => (arg && typeof arg === "object" ? JSON.stringify(arg) : arg)),
  );
const login = async (id, role = "authenticated") =>
  db.exec(
    `reset role; select set_config('request.jwt.claim.sub','${id}',false); set role ${role}`,
  );
const categorias = async (oficina) =>
  call("consultar_detalhamento_apuracao", [oficina, inicio, fim]);
const dre = async (oficina) =>
  call("consultar_apuracao_completa", [oficina, inicio, fim]);
const categoria = (linhas, nome) =>
  linhas
    .filter((linha) => linha.categoria === nome)
    .reduce((s, linha) => s + linha.valor, 0);
function conferirFechamento(linhas, apuracao) {
  for (const [grupo, valor] of Object.entries(apuracao.grupos)) {
    assert.equal(
      linhas
        .filter((linha) => linha.grupo === grupo)
        .reduce((s, linha) => s + linha.valor, 0),
      valor,
      `grupo ${grupo} deve reconciliar com a DRE`,
    );
  }
  const g = apuracao.grupos;
  assert.equal(
    apuracao.resultado_liquido,
    (g.receita || 0) -
      (g.deducoes || 0) -
      (g.custos || 0) -
      (g.operacionais || 0) +
      (g.receita_financeira || 0) -
      (g.despesa_financeira || 0) -
      (g.tributo_lucro || 0),
  );
}

try {
  await db.query("insert into auth.users(id) values($1),($2),($3)", [
    dono,
    estranho,
    equipe,
  ]);
  await login(dono);
  const oficina = await call("criar_oficina", ["Oficina detalhamento", null]);
  await assert.rejects(
    () => categorias(oficina),
    (e) => e.code === "42501",
  );
  await db.exec("reset role");
  await db.query(
    "update public.assinaturas_oficina set codigo_plano='intermediate' where oficina_id=$1",
    [oficina],
  );
  await login(dono);
  const vazio = await call("consultar_detalhamento_apuracao", [
    oficina,
    "2025-01-01",
    "2025-01-31",
  ]);
  assert.deepEqual(vazio, []);
  const vazioDre = await call("consultar_apuracao_completa", [
    oficina,
    "2025-01-01",
    "2025-01-31",
  ]);
  assert.equal(vazioDre.resultado_liquido, 0);

  const criar = async (natureza, nome, valor) => {
    const id = uuid();
    await call("salvar_titulo_financeiro", [
      oficina,
      id,
      {
        natureza,
        descricao: `Lançamento ${nome}`,
        categoria: nome,
        valor_centavos: valor,
        competencia: data,
        vencimento: data,
      },
      null,
    ]);
    return id;
  };
  const venda = await criar("receber", "servicos", 20000);
  await criar("receber", "outras_receitas", 3000);
  await criar("receber", "aporte", 9000);
  await criar("pagar", "aluguel", 4000);
  await criar("pagar", "pecas_externas", 1000);
  await criar("pagar", "compra_estoque", 10000);
  await call("baixar_titulo_financeiro", [
    oficina,
    venda,
    uuid(),
    5000,
    100,
    data,
    "banco",
    "pix",
    "Recebimento parcial",
  ]);
  await call("registrar_ajuste_apuracao", [
    oficina,
    uuid(),
    {
      competencia: data,
      categoria: "depreciacao",
      descricao: "Depreciação do mês",
      valor: 200,
    },
  ]);
  await call("registrar_ajuste_apuracao", [
    oficina,
    uuid(),
    {
      competencia: data,
      categoria: "outras_despesas",
      descricao: "Correção de despesa",
      valor: -500,
    },
  ]);
  let linhas = await categorias(oficina);
  let apuracao = await dre(oficina);
  conferirFechamento(linhas, apuracao);
  assert.equal(categoria(linhas, "compra_estoque"), 0);
  assert.equal(categoria(linhas, "aporte"), 0);
  assert.equal(categoria(linhas, "taxas"), 100);
  assert.equal(categoria(linhas, "outras_despesas"), -500);
  assert.equal(apuracao.resultado_liquido, 18200);

  const cliente = (
    await call("salvar_cliente", [oficina, { nome: "Cliente do estoque" }])
  ).id;
  const veiculo = await call("cadastrar_veiculo_orcamento", [
    oficina,
    cliente,
    "Gol",
    "DET1A23",
  ]);
  const os = await call("salvar_ordem_servico", [
    oficina,
    { cliente_id: cliente, veiculo_id: veiculo },
    uuid(),
  ]);
  const produto = uuid();
  await call("salvar_produto_estoque", [
    oficina,
    {
      descricao: "Filtro de teste",
      unidade: "un",
      custo_centavos: 2000,
      preco_padrao_centavos: 3500,
    },
    produto,
  ]);
  await call("movimentar_estoque", [
    oficina,
    produto,
    "entrada",
    10,
    "Entrada de teste",
    uuid(),
    1,
  ]);
  await db.exec("reset role");
  await db.exec("begin");
  const consumo = await one(
    `insert into public.movimentacoes_estoque(
      oficina_id,item_catalogo_id,tipo,quantidade,saldo_apos,custo_centavos,
      motivo,ordem_servico_id,chave,criado_por,criado_em
    ) values($1,$2,'consumo_os',-2,8,2000,'Consumo de teste',$3,$4,$5,
      $6::timestamptz) returning id`,
    [oficina, produto, os.id, uuid(), dono, data + " 12:00:00-03"],
  );
  await db.query(
    "update public.estoque_produtos set saldo=8 where oficina_id=$1 and item_catalogo_id=$2",
    [oficina, produto],
  );
  await db.exec("commit");
  await login(dono);
  linhas = await categorias(oficina);
  apuracao = await dre(oficina);
  conferirFechamento(linhas, apuracao);
  assert.equal(categoria(linhas, "estoque_consumido"), 4000);
  assert.equal(apuracao.resultado_liquido, 14200);
  await call("estornar_movimentacao_estoque", [
    oficina,
    consumo,
    "Peça devolvida ao estoque",
  ]);
  linhas = await categorias(oficina);
  apuracao = await dre(oficina);
  conferirFechamento(linhas, apuracao);
  assert.equal(categoria(linhas, "estoque_consumido"), 0);
  assert.equal(
    linhas.find((linha) => linha.categoria === "estoque_consumido").quantidade,
    2,
  );
  assert.equal(apuracao.resultado_liquido, 18200);
  await call("transferir_financeiro", [oficina, uuid(), 1000, data, "banco", "caixa"]);
  linhas = await categorias(oficina);
  apuracao = await dre(oficina);
  conferirFechamento(linhas, apuracao);
  assert.equal(categoria(linhas, "transferencia"), 0);
  assert.equal(apuracao.resultado_liquido, 18200);

  await call("salvar_plano_apuracao", [
    oficina,
    "aluguel",
    { grupo: "custos", conta_debito: "", conta_credito: "" },
    null,
  ]);
  linhas = await categorias(oficina);
  apuracao = await dre(oficina);
  conferirFechamento(linhas, apuracao);
  assert.equal(linhas.find((linha) => linha.categoria === "aluguel").grupo, "custos");
  assert.equal(apuracao.resultado_liquido, 18200);

  await assert.rejects(
    () => call("consultar_detalhamento_apuracao", [oficina, fim, inicio]),
    (e) => e.code === "22023",
  );
  await assert.rejects(
    () =>
      call("consultar_detalhamento_apuracao", [oficina, "2025-01-01", "2026-12-31"]),
    (e) => e.code === "22023",
  );
  await db.exec("reset role");
  await db.query(
    "insert into public.membros_oficina(oficina_id,usuario_id,perfil) values($1,$2,'staff')",
    [oficina, equipe],
  );
  await login(equipe);
  await assert.rejects(
    () => categorias(oficina),
    (e) => e.code === "42501",
  );
  await login(estranho);
  await assert.rejects(
    () => categorias(oficina),
    (e) => e.code === "42501",
  );
  await login(estranho, "anon");
  await assert.rejects(
    () => categorias(oficina),
    (e) => e.code === "42501",
  );

  console.log(
    "PASS: mês vazio, fechamento, compra/aporte/transferência excluídos, consumo e devolução, taxa, ajuste negativo, classificação e acesso",
  );
} catch (error) {
  console.error("FAIL", error.code || "", error.stack || error.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
