import { test } from "node:test";
import { lerPainel } from "../src/components/assistente/leitura.ts";
import { setTimeout as esperar } from "node:timers/promises";

test("cancela uma consulta travada e repete uma única vez", async () => {
  let tentativas = 0;
  const dado = await lerPainel(
    new AbortController().signal,
    async (signal) => {
      tentativas++;
      if (tentativas === 1) await esperar(1000, null, { signal });
      return 42;
    },
    [15, 500],
  );
  assert.equal(tentativas, 2);
  assert.equal(dado, 42);
});
test("não repete bloqueios de acesso, consultas canceladas ou falhas persistentes além da segunda tentativa", async () => {
  const c = new AbortController();
  let n = 0;
  await assert.rejects(
    lerPainel(c.signal, async () => {
      n++;
      throw Error("Sem acesso");
    }),
    /Sem acesso/,
  );
  assert.equal(n, 1);
  await assert.rejects(
    lerPainel(c.signal, async () => {
      n++;
      throw TypeError("Failed to fetch");
    }),
    /conexão/,
  );
  assert.equal(n, 3);
  c.abort();
  await assert.rejects(
    lerPainel(c.signal, async () => {
      n++;
      return 0;
    }),
  );
  assert.equal(n, 3);
});
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { datas, exato, montarItens } from "../src/components/assistente/calculos.ts";
import {
  valida,
  pedidoValido,
  consulta,
} from "../supabase/functions/assistente-geral/contrato.ts";
import { limiteSaida } from "../supabase/functions/_shared/orcamentoIA.ts";

const base = {
  acao: "os",
  resposta: "",
  busca: "",
  motor: "",
  bem: "",
  cliente: "",
  observacao: "",
  periodo: "mes",
  desconto: 5,
  percentual: true,
  itens: [{ descricao: "Revisão", tipo: "service", preco: 120, quantidade: 2 }],
};
const item = {
  id: randomUUID(),
  descricao: "Revisão",
  preco_padrao_centavos: 20000,
  tipo: "service",
  unidade: "serv",
};
test("respostas não podem executar comandos livres, preços negativos ou quantidades decimais", () => {
  assert.ok(pedidoValido(base));
  for (const acao of ["pagar", "excluir", "rpc", "sql", "javascript:"]) {
    assert.equal(pedidoValido({ ...base, acao }), false);
  }
  for (const i of [
    { quantidade: 1.5 },
    { quantidade: 0 },
    { preco: -1 },
    { preco: "100" },
    { preco: 50.122 },
    { tipo: "fee" },
  ]) {
    assert.equal(pedidoValido({ ...base, itens: [{ ...base.itens[0], ...i }] }), false);
  }
  assert.equal(pedidoValido({ ...base, desconto: 110 }), false);
});
test("orçamento e OS preservam preço negociado, quantidade e descontos", () => {
  const orc = montarItens(base, [[item]]);
  assert.equal(orc.itens[0].item_catalogo_id, item.id);
  assert.equal(orc.total, 22800);
  assert.equal(
    montarItens({ ...base, percentual: false, desconto: 10 }, []).total,
    23000,
  );
});
test("sem preço consulta só item único, sem adivinhar homônimos ou produtos", () => {
  const p = { ...base, itens: [{ ...base.itens[0], preco: null }] };
  assert.equal(montarItens(p, [[item]]).total, 38000);
  for (const opcoes of [
    [],
    [item, item],
    [{ ...item, tipo: "part" }],
    [{ ...item, arquivado_em: "hoje" }],
  ]) {
    assert.deepEqual(montarItens(p, [opcoes]).semPreco, ["Revisão"]);
  }
  assert.equal(
    exato(["José", "José"], "Jose", (x) => [x]),
    undefined,
  );
  assert.equal(
    exato(["José", "José Silva"], "Jose", (x) => [x]),
    "José",
  );
  assert.equal(
    exato(["José Silva"], "Jose", (x) => [x]),
    undefined,
  );
});
test("janela de resultados inclui o ano anterior e fevereiro bissexto", () => {
  assert.deepEqual(datas("2026-01-15", "anterior"), {
    inicio: "2025-12-01",
    fim: "2025-12-31",
  });
  assert.equal(datas("2024-03-01", "anterior").fim, "2024-02-29");
  assert.equal(datas("2026-12-16", "hoje").inicio, "2026-12-16");
});
test("limita memória e orçamento sem expor identificadores do aplicativo", () => {
  const e = {
    chave: randomUUID(),
    oficina: randomUUID(),
    mensagem: "Abra uma OS",
    historico: [],
  };
  assert.ok(valida(e));
  assert.equal(valida({ ...e, historico: Array(9).fill("texto") }), false);
  assert.equal(valida({ ...e, mensagem: "x".repeat(1601) }), false);
  const q = consulta(e, "automotivo", "retifica");
  assert.equal(q.store, false);
  assert.equal(q.input.includes(e.oficina), false);
  assert.equal(limiteSaida(0.2, q), 1250);
  assert.equal(limiteSaida(0.001, q), 0);
});
