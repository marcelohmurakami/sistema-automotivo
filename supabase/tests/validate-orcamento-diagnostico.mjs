import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { createRequire } from "node:module";
import { criarCenarioSubsistemas } from "./subsistemas-fixture.mjs";

// Somente no banco de teste. Reserva fictícia sem consultar o modelo.
process.env.DB_VALIDATION_RUNTIME ||= createRequire(import.meta.url).resolve(
  "@electric-sql/pglite",
);
process.env.DB_VALIDATION_RUNTIME = process.env.DB_VALIDATION_RUNTIME.replace(
  /index\.cjs$/,
  "index.js",
);
process.env.DB_VALIDATION_MIGRATION_LIMIT = "20261216999999";
const { db, registros, ids, login } = await criarCenarioSubsistemas();
try {
  const one = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const call = (name, args = []) =>
    one(
      `select public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")})`,
      args.map((x) => (x && typeof x === "object" ? JSON.stringify(x) : x)),
    );
  assert.equal(Object.keys(registros).length, 26);
  for (const [perfil, r] of Object.entries(registros)) {
    await login(ids[perfil]);
    const id =
      r.atendimento ||
      (
        await call("salvar_ordem_servico", [
          r.w,
          { cliente_id: r.cliente, veiculo_id: r.objeto },
          uuid(),
        ])
      ).id;
    const reservar = (chave = uuid()) =>
      call("reservar_diagnostico_os", [r.w, id, chave]);
    const resumo = async () =>
      (
        await db.query("select * from private.orcamento_ia_mes($1,clock_timestamp())", [
          r.w,
        ])
      ).rows[0];
    await assert.rejects(resumo, { code: "42501" });
    await db.exec("reset role");
    assert.equal(Number((await resumo()).usado_usd), 0);
    // Acima da cota diária antiga. Falhas sem uso não geram despesa.
    await db.query(
      `insert into public.execucoes_ia(oficina_id,solicitado_por,tipo_tarefa,modelo,versao_instrucao_ia,chave_idempotencia,situacao,tokens_entrada,tokens_saida,resultado)
    select $1,$2,'diagnostico_os','gpt-6.3-astra','2',gen_random_uuid(),
      case when i=30 then 'failed' else 'succeeded' end,
      case when i=1 then 40238 when i<>30 then 0 end,
      case when i=1 then 7650 when i<>30 then 0 end,'{}'::jsonb from generate_series(1,30) i`,
      [r.w, ids[perfil]],
    );
    assert.equal(Number((await resumo()).usado_usd), 0.627904);
    await login(ids[perfil]);
    const chave = uuid();
    const primeira = await reservar(chave);
    assert.equal(primeira.setor, perfil);
    await assert.rejects(() => reservar(chave), { code: "23505" });
    await db.exec("reset role");
    assert.equal(Number((await resumo()).reservado_usd), 0.41);
    await db.query(
      `update public.execucoes_ia set situacao='failed', resultado='{"cache_lido":100,"cache_gravado":100}', tokens_entrada=1000, tokens_saida=100 where id=$1`,
      [primeira.id],
    );
    assert.equal(Number((await resumo()).usado_usd), 0.639344);
    assert.equal(Number((await resumo()).reservado_usd), 0);
    await db.query(
      `update public.execucoes_ia set tokens_entrada=1165262,tokens_saida=0,resultado='{}' where id=$1`,
      [primeira.id],
    );
    assert.equal(Number((await resumo()).usado_usd), 9.95);
    await login(ids[perfil]);
    const ultima = await reservar();
    assert.equal(Number(ultima.reserva_usd), 0.05);
    await assert.rejects(() => reservar(), { code: "P0429" });
    await db.exec("reset role");
    await db.query(
      "update public.execucoes_ia set criado_em=clock_timestamp()-interval '4 minutes' where id=$1",
      [ultima.id],
    );
    assert.equal(Number((await resumo()).reservado_usd), 0);
    await db.query(
      "update public.execucoes_ia set criado_em=clock_timestamp(),situacao='succeeded',tokens_entrada=6250,tokens_saida=0 where id=$1",
      [ultima.id],
    );
    const fim = await resumo();
    assert.equal(Number(fim.usado_usd), 10);
    const seguinte = await one(
      "select usado_usd from private.orcamento_ia_mes($1,$2)",
      [r.w, fim.renova_em],
    );
    assert.equal(Number(seguinte), 0);
    assert.equal(new Date(fim.renova_em).getUTCHours(), 3);
    await login(ids[perfil]);
    await assert.rejects(() => reservar(), { code: "P0429" });
    await login(ids.stranger);
    await assert.rejects(() => reservar(), { code: "42501" });
    await db.exec("reset role");
  }
  console.log(
    "26 setores • orçamento mensal, isolamento, cache, 31ª consulta, concorrência, falhas, teto e renovação conferidos",
  );
} finally {
  await db.close();
}
