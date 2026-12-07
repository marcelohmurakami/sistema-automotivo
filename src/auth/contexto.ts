import { createContext, useContext } from "react";
import type { Ramo } from "../lib/ramos";
import { recursosPorPlano } from "../lib/planosAcesso";
export { recursosPorPlano };
export type Plano = keyof typeof recursosPorPlano;
export const nomesPlanos: Record<Plano, string> = {
  basic: "Básico",
  intermediate: "Intermediário",
  complete: "Completo",
};
export type OficinaAcesso = {
  ramo?: Ramo;
  especialidade?: string;
  padrao?: boolean;
  id: string;
  nome: string;
  perfil: "owner" | "manager" | "staff";
  codigo_plano: Plano;
  nome_plano: string;
  situacao: string;
  valido_ate: string | null;
  recursos: string[];
  modulos?: Record<string, "padrao" | "leitura" | "nenhum">;
  funcionario_id?: string | null;
};
export type Acesso = {
  demo: boolean;
  carregando: boolean;
  erro: string;
  segundoFatorExigido?: boolean;
  usuario: string | null;
  email: string | null;
  oficina: OficinaAcesso | null;
  oficinas: OficinaAcesso[];
  permite: (recurso: string) => boolean;
  selecionarOficina: (id: string) => void;
  demonstrar: () => void;
  demonstrarRamo: (ramo: Ramo) => void;
  usarContaReal: () => void;
  sair: () => Promise<void>;
  atualizar: () => Promise<unknown>;
  definirPlanoDemo: (plano: Plano) => void;
};
export const ContextoAcesso = createContext<Acesso | null>(null);
export function useAcesso() {
  const valor = useContext(ContextoAcesso);
  if (!valor) throw new Error("Contexto de acesso ausente.");
  return valor;
}
