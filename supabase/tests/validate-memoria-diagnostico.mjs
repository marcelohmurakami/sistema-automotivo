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
    const ler = (versao = null) => call("conversa_diagnostico_os", [r.w, id, versao]);
    assert.deepEqual(await ler(), { versao: 0, conversa: null });
    await assert.rejects(() => call("conversa_diagnostico_os", [r.w, uuid()]), {
      code: "42501",
    });
    const reserva = await call("reservar_diagnostico_os", [r.w, id, uuid()]);
    assert.equal(reserva.setor, perfil);
    const caso = {
      equipamento: "Equipamento QA 2018",
      sintomas: "Falha ao ligar",
      turnos: [],
    };
    const gravar = (v) =>
      call("gravar_conversa_diagnostico_os", [r.w, id, reserva.id, v, caso]);
    await assert.rejects(() => gravar(0), { code: "42501" });
    await assert.rejects(
      () => db.query("select * from private.memoria_diagnostico_os"),
      { code: "42501" },
    );
    await db.exec("reset role; set role service_role");
    assert.equal(Number(await gravar(0)), 1);
    await assert.rejects(() => gravar(0), { code: "PT409" });
    caso.equipamento = "Equipamento QA 2019";
    caso.turnos.push({
      perguntas: [],
      resposta: "O ajuste de horário eliminou a falha.",
    });
    caso.diagnostico = {
      estado: "concluido",
      resumo: "O relógio estava fora de sincronia.",
      trechoDecisivo: caso.turnos[0].resposta,
      primeiroPasso: "Registre o ajuste.",
      perguntas: [],
      hipoteses: [],
    };
    assert.equal(Number(await gravar(1)), 2);
    await login(ids.stranger);
    await assert.rejects(() => ler(), { code: "42501" });
    await assert.rejects(() => ler(2), { code: "42501" });
    await login(ids[perfil]);
    assert.deepEqual(await ler(), { versao: 2, conversa: caso });
    await assert.rejects(() => ler(1), { code: "PT409" });
    assert.deepEqual(await ler(2), { versao: 3, conversa: null });
    await db.exec("reset role; set role service_role");
    await assert.rejects(() => gravar(2), { code: "PT409" });
    await login(ids[perfil]);
    assert.deepEqual(await ler(), { versao: 3, conversa: null });
    await db.exec("reset role");
    assert.equal(
      Number(
        await one(
          "select count(*) from public.execucoes_ia where oficina_id=$1 and tipo_tarefa='diagnostico_os'",
          [r.w],
        ),
      ),
      1,
    );
  }
  console.log(
    "26 subsistemas • leitura, gravação, isolamento, cota, concorrência e exclusão conferidos",
  );
} finally {
  await db.close();
}
