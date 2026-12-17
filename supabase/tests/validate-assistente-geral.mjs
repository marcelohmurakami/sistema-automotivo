import { dadosDoPedido } from "../../src/components/assistente/documento.ts";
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
    let id = r.atendimento;
    for (const tipo of ["orcamento", "os"]) {
      const p = {
        chave: uuid(),
        tipo,
        cliente: r.cliente,
        objeto: r.objeto,
        nomeAvulso: "",
        bem: "Gol",
        motor: "AP 1.6",
        itens: [
          {
            id: uuid(),
            descricao: "Revisão geral",
            tipo: "service",
            unidade: "serv",
            quantidade: 2,
            preco_unitario_centavos: 12000,
            situacao: "pending",
          },
        ],
        desconto: { tipo: "percentual", valor: 5 },
        observacao: "Teste de confirmação",
      };
      const d = dadosDoPedido(p, perfil, r.hoje);
      if (!r.atendimento) {
        if (perfil === "retifica") {
          p.objeto = "";
          p.cliente = "avulso";
          p.nomeAvulso = "Cliente Exemplo";
          Object.assign(d, dadosDoPedido(p, perfil, r.hoje));
        }
        // O serviço salvarProposta converte o marcador local "avulso" em null.
        const payload =
          tipo === "os"
            ? d.ordem
            : {
                ...d.proposta,
                cliente_id:
                  d.proposta.cliente_id === "avulso" ? null : d.proposta.cliente_id,
              };
        const salva = await call(
          tipo === "os" ? "salvar_os_com_itens" : "salvar_orcamento",
          [r.w, payload, p.chave],
        );
        if (tipo === "os") id = salva.id;
        assert.equal(
          Number((salva.versao || salva).total_centavos),
          22800,
          perfil + " " + tipo,
        );
      } else {
        const { p_id, p_dados, p_itens, p_desconto } = d.atendimento;
        const id = await call("criar_atendimento_com_itens", [
          r.w,
          p_id,
          p_dados,
          p_itens,
          p_desconto,
        ]);
        assert.equal(id, p.chave);
        await db.exec("reset role");
        assert.equal(
          Number(
            await one(
              "select valor_centavos from public.atendimentos_servicos where id=$1",
              [id],
            ),
          ),
          22800,
        );
        await login(ids[perfil]);
      }
    }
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
    const geral = (chave = uuid()) => call("reservar_assistente_geral", [r.w, chave]);
    for (const plano of ["basic", "intermediate", "complete"]) {
      await db.exec("reset role");
      await db.query(
        "update public.assinaturas_oficina set codigo_plano=$1 where oficina_id=$2",
        [plano, r.w],
      );
      await login(ids[perfil]);
      if (plano !== "complete") await assert.rejects(() => geral(), { code: "42501" });
    }
    const chave = uuid();
    const resposta = await geral(chave);
    assert.equal(resposta.setor, perfil);
    await assert.rejects(() => geral(chave), { code: "23505" });
    await assert.rejects(() => reservar(chave), { code: "23505" });
    await reservar();
    await db.exec("reset role");
    assert.equal(Number((await resumo()).reservado_usd), 0.61);
    await db.query(
      "update public.execucoes_ia set situacao='succeeded',tokens_saida=245000 where id=$1",
      [resposta.id],
    );
    assert.equal(Number((await resumo()).usado_usd), 9.8);
    await login(ids[perfil]);
    await assert.rejects(() => geral(), { code: "P0429" });
    await assert.rejects(() => reservar(), { code: "P0429" });
    await login(ids.stranger);
    await assert.rejects(() => geral(), { code: "42501" });
    await db.exec("reset role");
  }
  console.log(
    "26 setores • planos, isolamento, chave única e teto conjunto e 52 documentos com desconto OK",
  );
} finally {
  await db.close();
}
