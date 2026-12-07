import { supabase } from "../lib/supabase";
import { limitarEsperaSessao } from "../auth/esperaSessao";
export async function consultarSegundoFator() {
  if (!supabase) throw Error("Conexão indisponível.");
  const { data, error } = await limitarEsperaSessao(
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  );
  if (error) throw error;
  return { exigido: data.nextLevel === "aal2" && data.currentLevel !== "aal2" };
}
