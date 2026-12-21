import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { criarCenarioReparos } from "./reparos-fixture.mjs";

process.env.DB_VALIDATION_MIGRATION_LIMIT ??= "20261221170218";
let db;
try {
  const c = await criarCenarioReparos({ digitais: true });
  db = c.db;
  const { ids, login, office } = c;
  const escalar = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const lerAvisos = (oficina, doc) =>
    escalar("select public.consultar_avisos_prontos($1,array[$2::uuid])", [
      oficina,
      doc.id,
    ]);
  const canal = (oficina) =>
    escalar("select private.canal_avisos_prontos($1)", ["avisos-prontos:" + oficina]);
  const aviso = (empresa, doc, marcado, anterior = null) =>
    escalar("select to_jsonb(public.registrar_aviso_cliente_pronto($1,$2,$3,$4,$5))", [
      empresa,
      doc.id,
      doc.revisao,
      marcado,
      anterior,
    ]);
  await login(ids.celulares);
  const painel = async () =>
    (
      await escalar("select public.pagina_servicos($1,$2::jsonb)", [
        office,
        { tela: "atendimentos", fluxo: "prontos" },
      ])
    ).atendimentos;
  const [reparo] = await painel();
  assert.ok(reparo);
  const em = await aviso(office, reparo, true);
  assert.ok(em);
  assert.equal(await canal(office), true);
  assert.deepEqual(await lerAvisos(office, reparo), [[reparo.id, reparo.revisao, em]]);
  const [pronto] = await painel();
  assert.equal(pronto.cliente_avisado_em, em);
  assert.equal(pronto.revisao, reparo.revisao);
  assert.equal(pronto.valor_centavos, reparo.valor_centavos);
  assert.equal(await aviso(office, pronto, false, em), null);
  console.log(
    "PASS assistência: marcar, consultar e desmarcar sem alterar valor ou revisão",
  );

  const dono = randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users(id) values ($1)", [dono]);
  await login(dono);
  const w = await escalar("select public.criar_oficina('Oficina QA aviso',null)");
  await db.exec("reset role");
  await db.query(
    "update public.assinaturas_oficina set codigo_plano='basic' where oficina_id=$1",
    [w],
  );
  await db.query(
    "insert into public.membros_oficina(oficina_id,usuario_id,perfil) values($1,$2,'staff')",
    [w, ids.staff],
  );
  await login(dono);
  const cliente = await escalar("select public.salvar_cliente($1,$2::jsonb)", [
    w,
    { nome: "Cliente QA" },
  ]);
  const veiculo = await escalar(
    "select public.cadastrar_veiculo_orcamento($1,$2,'Veículo teste','ABC1A23')",
    [w, cliente.id],
  );
  let os = await escalar("select public.salvar_ordem_servico($1,$2::jsonb,$3)", [
    w,
    { cliente_id: cliente.id, veiculo_id: veiculo },
    randomUUID(),
  ]);
  const mapa = async () =>
    (await escalar("select public.consultar_mapa_acesso($1)", [w]))[0];
  const lista = async () =>
    (await escalar("select public.listar_ordens_servico_gestao($1,'','ready')", [w]))
      .itens[0];
  const mover = async (direcao) => {
    await escalar("select public.mover_ordem_no_mapa($1,$2,$3,$4)", [
      w,
      os.id,
      os.revisao,
      direcao,
    ]);
    os = await mapa();
  };
  assert.deepEqual(await lerAvisos(w, os), []);
  await assert.rejects(aviso(w, os, true), { code: "PT409" });
  await db.exec("reset role");
  await db.query(
    "update public.ordens_servico set situacao='ready', concluido_em=now() where id=$1",
    [os.id],
  );
  await login(dono);
  os = await mapa();
  assert.equal(os.cliente_avisado_em, null);
  const primeiro = await aviso(w, os, true);
  assert.ok(primeiro);
  assert.deepEqual(await lerAvisos(w, os), [[os.id, os.revisao, primeiro]]);
  assert.deepEqual(await lerAvisos(w, reparo), []);
  await assert.rejects(
    escalar(
      "select public.consultar_avisos_prontos($1,array_fill($2::uuid,array[201]))",
      [w, os.id],
    ),
    { code: "22023" },
  );
  assert.deepEqual(await mapa(), { ...os, cliente_avisado_em: primeiro });
  assert.equal((await lista()).cliente_avisado_em, primeiro);
  await assert.rejects(aviso(w, os, true), { code: "PT409" });
  assert.equal(await aviso(w, os, false, primeiro), null);
  const segundo = await aviso(w, os, true);
  await assert.rejects(aviso(w, os, false, primeiro), { code: "PT409" });
  await assert.rejects(aviso(w, { ...os, revisao: os.revisao - 1 }, false, segundo), {
    code: "PT409",
  });
  assert.equal((await mapa()).cliente_avisado_em, segundo);
  console.log(
    "PASS Básico: mapa e lista, conflito de revisão, concorrência e desfazer",
  );
  await login(ids.stranger);
  assert.equal(await canal(w), false);
  await assert.rejects(lerAvisos(w, os), { code: "42501" });
  await assert.rejects(aviso(w, os, false, segundo), { code: "42501" });
  await login(ids.staff);
  assert.deepEqual(await lerAvisos(w, os), []);
  await assert.rejects(aviso(w, os, false, segundo), { code: "42501" });
  await db.exec("reset role");
  await db.query(
    "update public.ordens_servico set responsavel_usuario_id=$1 where id=$2",
    [ids.staff, os.id],
  );
  await login(ids.staff);
  os = await mapa();
  assert.equal(await aviso(w, os, false, segundo), null);
  await db.exec("reset role");
  await db.query(
    "insert into public.restricoes_acesso(oficina_id,usuario_id,regras,autor) values($1,$2,$3::jsonb,$4)",
    [w, ids.staff, { atendimentos: "leitura" }, dono],
  );
  await login(ids.staff);
  assert.equal(await canal(w), true);
  assert.deepEqual(await lerAvisos(w, os), [[os.id, os.revisao, null]]);
  console.log(
    "PASS avisos em tempo real: isolamento, atribuição, consulta e tamanho do lote",
  );
  await assert.rejects(aviso(w, os, true), { code: "42501" });
  await login(dono);
  await aviso(w, os, true);
  console.log("PASS empresa, atribuição e permissão de leitura");
  await mover("voltar");
  assert.equal(os.cliente_avisado_em, null);
  await mover("avancar");
  assert.equal(os.situacao, "ready");
  assert.equal(os.cliente_avisado_em, null);
  console.log("PASS reabertura de OS não reutiliza aviso anterior");
} catch (e) {
  console.error(
    e.code,
    e.message?.slice(0, 420),
    e.where?.slice(0, 240),
    e.stack
      ?.split("\n")
      .filter((l) => l.includes("tests/"))
      .slice(-4),
  );
  process.exitCode = 1;
} finally {
  await db?.close();
}
