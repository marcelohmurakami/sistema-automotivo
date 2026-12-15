import { createClient } from "npm:@supabase/supabase-js@2";
import {
  lerCaso,
  modelo,
  obterRoteiro,
  prepararConsulta,
  respostaValida,
  triagem,
} from "./contrato.ts";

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
  if (Number(req.headers.get("content-length")) > 14000)
    return erro("Reduza a descrição.", 413);
  const caso = lerCaso(await req.json().catch(() => null));
  if (!caso)
    return erro(
      "Revise os campos. Descreva os sintomas com pelo menos 8 caracteres.",
      400,
    );

  let id: string | undefined, origem: string | undefined;
  let entrada: number | undefined,
    saida: number | undefined,
    sucesso = false;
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
    const key = Deno.env.get("OPENAI_API_KEY");
    if (!key) return erro("A integração da IA precisa ser configurada.", 503);

    const { data, error } = await client.rpc("reservar_diagnostico_os", {
      p_oficina: caso.oficina,
      p_documento: caso.documento,
      p_chave: caso.chave,
    });
    if (error) {
      switch (error.code) {
        case "42501":
          return erro("Diagnóstico indisponível para este plano, perfil ou OS.", 403);
        case "23505":
          return erro("Esta análise já foi solicitada. Aguarde a resposta.", 409);
        case "P0429":
          return erro(
            "A empresa atingiu as 30 consultas de IA nas últimas 24 horas.",
            429,
          );
        default:
          console.error("diagnostico_reserva", error.code);
          return erro("Não foi possível confirmar o acesso ao diagnóstico.", 503);
      }
    }
    if (!data?.id || !data.setor) return erro("Especialidade indisponível.", 403);
    id = data.id;
    const aviso = triagem(caso.fatos);
    if (aviso) {
      origem = "triagem";
      sucesso = true;
      return Response.json(
        {
          diagnostico: {
            estado: "parar",
            resumo: "Análise interrompida por segurança.",
            primeiroPasso: aviso,
            hipoteses: [],
            perguntas: [],
          },
          origem,
        },
        { headers },
      );
    }
    const roteiro = await obterRoteiro(
      data.setor,
      !!caso.fatos.testes,
      Deno.env.get("N8N_DIAGNOSTICO_URL"),
    );
    origem = roteiro.origem;
    const resposta = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: AbortSignal.timeout(55000),
      redirect: "error",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(prepararConsulta(roteiro.instructions, caso.fatos)),
    });
    const r = await resposta.json();
    if (!resposta.ok) {
      console.error(
        "diagnostico_openai",
        resposta.status,
        r?.error?.code,
        r?.error?.param,
      );
      if (r?.error?.code === "model_not_found")
        return erro("O projeto da OpenAI ainda não tem acesso ao GPT-6.3 Astra.", 503);
      if (r?.error?.code === "insufficient_quota")
        return erro("A cota da OpenAI está esgotada. Avise o administrador.", 503);
      return erro("O GPT-6.3 Astra está indisponível. Tente mais tarde.", 503);
    }
    entrada = r.usage?.input_tokens;
    saida = r.usage?.output_tokens;
    const mensagem = r.output?.find((o: { type: string }) => o.type === "message");
    const parte = mensagem?.content?.find(
      (c: { type: string }) => c.type === "output_text",
    );
    if (r.status !== "completed" || !parte?.text)
      return erro("Não foi possível concluir a análise. Revise a descrição.", 422);
    const diagnostico = JSON.parse(parte.text);
    if (!respostaValida(diagnostico))
      return erro("Análise incompleta. Revise os sintomas informados.", 502);
    sucesso = true;
    return Response.json({ diagnostico, modelo, origem }, { headers });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError")
      return erro("A análise demorou mais que o esperado. Tente novamente.", 504);
    return erro("Não foi possível concluir o diagnóstico. Tente novamente.", 502);
  } finally {
    if (id) {
      try {
        // A chave administrativa só conclui o registro devolvido pela própria reserva.
        const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
          auth,
        });
        const { error } = await admin
          .from("execucoes_ia")
          .update({
            situacao: sucesso ? "succeeded" : "failed",
            resultado: { origem },
            tokens_entrada: entrada,
            tokens_saida: saida,
            finalizado_em: new Date().toISOString(),
          })
          .eq("oficina_id", caso.oficina)
          .eq("id", id)
          .eq("tipo_tarefa", "diagnostico_os")
          .eq("situacao", "running");
        if (error) console.error("diagnostico_conclusao", error.code);
      } catch {
        console.error("diagnostico_conclusao");
      }
    }
  }
});
