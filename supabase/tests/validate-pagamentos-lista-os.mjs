import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { criarBancoLocal } from "./banco-local.mjs";
process.env.DB_VALIDATION_RUNTIME ||= resolve(
  "node_modules/@electric-sql/pglite/dist/index.js",
);
const db = await criarBancoLocal("20261202131448");
if ((process.env.DB_VALIDATION_MIGRATION_LIMIT || "20261202131448") < "20261203122554") {
  await db.exec(
    await readFile("supabase/migrations/20261203122554_pagamentos_lista_os.sql", "utf8"),
  );
}
const one = async (sql, args = []) =>
  Object.values((await db.query(sql, args)).rows[0])[0];
const checks = [];
const ok = (value, name) => {
  assert.ok(value, name);
  checks.push(name);
};
const rejects = async (fn, name) => {
  await assert.rejects(fn);
  checks.push(name);
};
const login = async (uid, role = "authenticated") =>
  db.exec(
    `reset role;select set_config('request.jwt.claim.sub','${uid}',false);set role ${role}`,
  );
const owner = randomUUID(),
  staff = randomUUID(),
  other = randomUUID();
try {
  await db.exec(
    `insert into auth.users(id) values('${owner}'),('${staff}'),('${other}')`,
  );
  await login(owner);
  const office = await one(
    "select public.criar_oficina('Teste pagamento na lista',null)",
  );
  await db.exec(
    `reset role;update public.assinaturas_oficina set codigo_plano='complete' where oficina_id='${office}';insert into public.membros_oficina(oficina_id,usuario_id,perfil) values('${office}','${staff}','staff')`,
  );
  await login(owner);
  const c = (
    await one("select public.salvar_cliente($1,$2::jsonb)", [
      office,
      JSON.stringify({ nome: "Cliente de teste" }),
    ])
  ).id;
  const v = await one(
    "select public.cadastrar_veiculo_orcamento($1,$2,'Gol','TST1A23')",
    [office, c],
  );
  const ids = [];
  for (let i = 0; i < 6; i++) {
    const os = await one("select public.salvar_ordem_servico($1,$2::jsonb,$3)", [
      office,
      JSON.stringify({ cliente_id: c, veiculo_id: v }),
      randomUUID(),
    ]);
    ids.push(os.id);
    await db.exec("reset role");
    await db.query(
      "update public.ordens_servico set subtotal_centavos=$2,situacao=$3,entregue_em=case when $3='delivered' then now() else null end where id=$1",
      [os.id, i === 4 ? 0 : 10000, i === 5 ? "ready" : "delivered"],
    );
    await login(owner);
  }
  const read = (idsToRead = ids, w = office) =>
    one("select public.consultar_pagamentos_lista_os($1,$2::uuid[])", [w, idsToRead]);
  let result = await read();
  ok(result.length === 5, "Retorna somente as entregues da página");
  ok(
    result.every((x) => x.baixado_centavos === 0),
    "Entregue não implica paga",
  );
  const title = async (i) =>
    one("select public.consultar_financeiro_os($1,$2)", [office, ids[i]]);
  const today = await one(
    "select (now() at time zone 'America/Sao_Paulo')::date::text",
  );
  const pay = async (i, valor, taxa = 0) =>
    one("select public.baixar_titulo_financeiro($1,$2,$3,$4,$5,$6,'banco','credito')", [
      office,
      (await title(i)).id,
      randomUUID(),
      valor,
      taxa,
      today,
    ]);
  await pay(1, 3000);
  await pay(2, 10000, 300);
  const reversed = await pay(3, 10000);
  await one("select public.estornar_baixa_financeira($1,$2,$3,'Conferência local')", [
    office,
    reversed,
    today,
  ]);
  result = await read();
  const row = (i) => result.find((r) => r.id === ids[i]);
  ok(row(0).baixado_centavos === 0, "Sem recebimento mantém zero");
  ok(row(1).baixado_centavos === 3000, "Recebimento parcial correto");
  ok(
    row(2).baixado_centavos === 10000,
    "Taxa do cartão não reduz o valor pago pelo cliente",
  );
  ok(row(3).baixado_centavos === 0, "Estorno reabre o saldo");
  ok(row(4).valor_centavos === 0, "OS sem valor é distinguida de quitação");
  for (let i = 0; i < 4; i++) {
    const t = await title(i);
    ok(
      row(i).valor_centavos === t.valor_centavos &&
        row(i).baixado_centavos === t.baixado_centavos,
      `Lista e resumo financeiro coincidem no caso ${i}`,
    );
  }
  await one(
    "select public.baixar_titulo_com_desconto_os($1,$2,$3,9000,0,$4,'banco','pix',1000,10000)",
    [office, (await title(0)).id, randomUUID(), today],
  );
  result = await read();
  ok(
    row(0).valor_centavos === 9000 && row(0).baixado_centavos === 9000,
    "Desconto no recebimento usa o total atualizado para identificar a quitação",
  );
  const before = await one("select count(*)::int from public.baixas_financeiras");
  await read();
  ok(
    (await one("select count(*)::int from public.baixas_financeiras")) === before,
    "Consultar não registra pagamentos",
  );
  ok((await read([])).length === 0, "Página vazia não consulta documentos");
  ok(
    (await read([ids[0], ids[0]])).length === 1,
    "IDs repetidos não duplicam resultado",
  );
  await rejects(
    () => read(Array(25).fill(ids[0])),
    "Lote acima de uma página bloqueado",
  );
  await rejects(() => read([null]), "ID nulo rejeitado");
  await login(staff);
  await rejects(() => read(), "Funcionário sem financeiro bloqueado");
  await login(other);
  await rejects(() => read(), "Outra empresa bloqueada");
  await login(owner, "anon");
  await rejects(() => read(), "Anônimo sem acesso à função");
  await login(owner);
  await db.exec(
    `reset role;update public.assinaturas_oficina set situacao='suspended' where oficina_id='${office}'`,
  );
  await login(owner);
  await rejects(() => read(), "Plano suspenso bloqueado");
  await db.exec("reset role");
  // A fachada pública confere a área e filtra dados. O cliente nunca executa a função interna.
  assert.equal(await one(`select p.prosecdef and p.prosrc like '%private.redigir_dados_acesso(%'
    and p.prosrc like '%private.acesso_consultar_pagamentos_lista_os(%'
    and p.proconfig @> array['search_path=""']
    and not i.prosecdef and i.prosrc like '%private.conferir_chamada(%'
    and not has_function_privilege('authenticated',i.oid,'execute')
    and not has_function_privilege('anon',p.oid,'execute')
    from pg_proc p, pg_proc i
    where p.oid='public.consultar_pagamentos_lista_os(uuid,uuid[])'::regprocedure
      and i.oid='private.acesso_consultar_pagamentos_lista_os(uuid,uuid[])'::regprocedure`),true);
  await mkdir("output/pagamentos-lista-os-20261203", { recursive: true });
  await writeFile(
    "output/pagamentos-lista-os-20261203/banco.json",
    JSON.stringify({ total: checks.length, checks }, null, 2),
  );
  console.log(`PASS ${checks.length} verificações de pagamentos da lista`);
} finally {
  await db.close();
}
