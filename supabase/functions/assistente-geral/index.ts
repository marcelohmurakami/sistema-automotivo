import { createClient } from "npm:@supabase/supabase-js@2";
import { limiteSaida, usoInformado } from "../_shared/orcamentoIA.ts";
import { consulta, pedidoValido, valida, type Entrada } from "./contrato.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const erro = (erro: string, status: number) =>
  Response.json({ erro }, { status, headers });
const url = Deno.env.get("SUPABASE_URL")!;
const auth = { persistSession: false, autoRefreshToken: false };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return erro("Método inválido.", 405);
  const token = req.headers.get("Authorization") || "";
  if (!/^Bearer \S+$/i.test(token)) return erro("Entre na sua conta.", 401);
  let execucao: { id: string; oficina: string } | undefined;
  let uso = usoInformado();
  let sucesso = false;
  try {
    const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      auth,
      global: { headers: { Authorization: token } },
    });
    const {
      data: { user },
      error: falha,
    } = await client.auth.getUser();
    if (falha || !user) return erro("Sessão inválida. Entre novamente.", 401);

    if (Number(req.headers.get("content-length")) > 24000)
      return erro("Mensagem longa demais.", 413);
    let e: Entrada;
    try {
      const leitor = req.body?.pipeThrough(new TextDecoderStream()).getReader();
      if (!leitor) return erro("Mensagem vazia.", 400);
      let texto = "";
      while (true) {
        const { done, value } = await leitor.read();
        if (done) break;
        texto += value;
        if (texto.length > 24000) {
          await leitor.cancel();
          return erro("Mensagem longa demais.", 413);
        }
      }
      e = JSON.parse(texto);
      if (!valida(e)) return erro("Confira a mensagem e tente novamente.", 400);
    } catch {
      return erro("Mensagem inválida.", 400);
    }
    const key = Deno.env.get("OPENAI_API_KEY");
    if (!key) return erro("A IA ainda não foi configurada.", 503);
    const { data, error } = await client.rpc("reservar_assistente_geral", {
      p_oficina: e.oficina,
      p_chave: e.chave,
    });
    if (error?.code === "42501")
      return erro("Assistente indisponível para este plano ou perfil.", 403);
    if (error?.code === "23505") return erro("Este pedido já foi enviado.", 409);
    const semSaldo = () =>
      erro(
        "Saldo mensal de IA insuficiente. Confira os atalhos gratuitos ou aguarde a renovação no dia 1º.",
        429,
      );
    if (error?.code === "P0429") return semSaldo();
    if (error || !data?.id)
      return erro("Não consegui verificar o acesso. Tente novamente.", 503);
    execucao = { id: data.id, oficina: e.oficina };
    const pedido = consulta(e, data.ramo, data.setor);
    pedido.max_output_tokens = limiteSaida(data.reserva_usd, pedido);
    if (!pedido.max_output_tokens) return semSaldo();
    const resposta = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(40000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(pedido),
    });
    const r = await resposta.json();
    uso = usoInformado(r?.usage);
    if (!resposta.ok)
      return erro("IA indisponível no momento. Os atalhos continuam funcionando.", 503);
    const texto = r.output
      ?.find((x: { type: string }) => x.type === "message")
      ?.content?.find((x: { type: string }) => x.type === "output_text")?.text;
    if (!texto || r.status !== "completed")
      return erro(
        "A resposta ficou incompleta. Divida o pedido em partes menores.",
        422,
      );
    const dado = JSON.parse(texto);
    if (!pedidoValido(dado))
      return erro(
        "Preciso de mais detalhes. Confira quantidades, preços e desconto.",
        422,
      );
    sucesso = true;
    return Response.json(dado, { headers });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError")
      return erro("A resposta demorou demais. Tente novamente.", 504);
    return erro("Não consegui interpretar o pedido. Tente de outro jeito.", 502);
  } finally {
    if (execucao) {
      try {
        // A chave administrativa só conclui o registro devolvido pela própria reserva.
        const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
          auth,
        });
        const { error } = await admin
          .from("execucoes_ia")
          .update({
            situacao: sucesso ? "succeeded" : "failed",
            resultado: {
              origem: "supabase",
              cache_lido: uso.cache_lido,
              cache_gravado: uso.cache_gravado,
            },
            tokens_entrada: uso.entrada,
            tokens_saida: uso.saida,
            finalizado_em: new Date().toISOString(),
          })
          .eq("oficina_id", execucao.oficina)
          .eq("id", execucao.id)
          .eq("tipo_tarefa", "assistente_geral")
          .eq("situacao", "running");
        if (error) console.error("assistente_conclusao", error.code);
      } catch {
        console.error("assistente_conclusao");
      }
    }
  }
});
