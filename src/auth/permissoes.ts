import type { Acesso, OficinaAcesso } from "./contexto";
import { moduloDoRecurso } from "../lib/planosAcesso";
export function podeAlterar(a: Acesso, recurso: string) {
  if (!a.permite(recurso)) return false;
  const nivel = a.oficina?.modulos?.[moduloDoRecurso(recurso) || ""];
  return nivel !== "leitura" && nivel !== "nenhum";
}
const chaveOffline = (usuario: string) => `patio_permissoes_offline:${usuario}`;
export function guardarPermissoesOffline(usuario: string, oficinas: OficinaAcesso[]) {
  localStorage.setItem(
    chaveOffline(usuario),
    JSON.stringify({
      em: Date.now(),
      oficinas: oficinas
        .filter((o) => o.recursos.includes("offline"))
        .map((o) => ({ id: o.id, valido_ate: o.valido_ate })),
    }),
  );
}
export function permiteOfflineSalvo(usuario: string | null, oficina?: string) {
  if (!usuario) return false;
  try {
    const salvo = JSON.parse(localStorage.getItem(chaveOffline(usuario)) || "null");
    if (!salvo || Date.now() - salvo.em > 7 * 86400000 || salvo.em > Date.now())
      return false;
    return salvo.oficinas.some(
      (o: { id: string; valido_ate: string | null }) =>
        (!oficina || oficina === o.id) &&
        (!o.valido_ate || Date.parse(o.valido_ate) > Date.now()),
    );
  } catch {
    return false;
  }
}
