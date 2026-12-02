import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import { atualizarIntegracoes } from "../src/lib/atualizarIntegracoes.ts";

const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});
const periodo = ["apuracao", "oficina-a", "2026-12-01", "2026-12-31"];
const categorias = [...periodo, "categorias"];
const outraEmpresa = [
  "apuracao",
  "oficina-b",
  "2026-12-01",
  "2026-12-31",
  "categorias",
];
const foraFinanceiro = ["preferencias", "oficina-a"];

for (const chave of [periodo, categorias, outraEmpresa, foraFinanceiro]) {
  cache.setQueryData(chave, { pronto: true });
}
await atualizarIntegracoes(cache);
for (const chave of [periodo, categorias, outraEmpresa]) {
  assert.equal(cache.getQueryState(chave)?.isInvalidated, true);
}
assert.equal(cache.getQueryState(foraFinanceiro)?.isInvalidated, false);

for (const chave of [periodo, categorias, outraEmpresa]) {
  cache.setQueryData(chave, { pronto: true });
}
await cache.invalidateQueries({ queryKey: periodo });
assert.equal(cache.getQueryState(periodo)?.isInvalidated, true);
assert.equal(cache.getQueryState(categorias)?.isInvalidated, true);
assert.equal(cache.getQueryState(outraEmpresa)?.isInvalidated, false);

cache.clear();
console.log(
  "PASS: mutações globais e ajustes do período invalidam a DRE e suas categorias",
);
