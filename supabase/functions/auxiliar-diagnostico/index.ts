import { createClient } from "npm:@supabase/supabase-js@2";
import { lerAnexos, lerPedido } from "./anexos.ts";
import { limiteSaida, usoInformado } from "./orcamento.ts";
import { setorDoCaso } from "./roteiros.ts";
import {
  type Conversa,
  continuar,
  evitarRepeticao,
  formatoInvalido,
  lerAnalise,
  lerCaso,
  modelo,
  obterRoteiro,
  prepararConsulta,
  separarObservacao,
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
  let execucao: { id: string; oficina: string } | undefined;
  let origem: string | undefined;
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
    let pedido: unknown;
    try {
      pedido = await lerPedido(req);
    } catch (e) {
      return e instanceof RangeError
        ? erro("Anexos grandes demais. Reduza a foto ou o áudio.", 413)
        : erro("Envio inválido.", 400);
    }
    const anexos = lerAnexos(
      pedido && typeof pedido === "object" && "anexos" in pedido
        ? pedido.anexos
        : undefined,
    );
    if (anexos === null)
      return erro("Foto ou áudio inválido. Escolha outro arquivo.", 400);
    const caso = lerCaso(pedido, anexos);
    if (!caso)
      return erro(
        "Descreva o problema com pelo menos 8 caracteres ou envie uma foto ou áudio.",
        400,
      );
    const key = Deno.env.get("OPENAI_API_KEY");
    if (!key) return erro("A integração da IA precisa ser configurada.", 503);

    const conflito = () =>
      erro("A conversa mudou em outro aparelho. Atualize para continuar.", 409);
    const { data: estado, error: leitura } = await client.rpc(
      "conversa_diagnostico_os",
      {
        p_oficina: caso.oficina,
        p_documento: caso.documento,
      },
    );
    if (leitura?.code === "42501")
      return erro("Sem acesso ao diagnóstico desta OS.", 403);
    if (leitura || !estado) return erro("Não foi possível recuperar a conversa.", 503);
    if (caso.versao !== estado.versao) return conflito();
    const anterior: Conversa | null = estado.conversa;
    if (anterior && anterior.turnos.length >= 50)
      return erro(
        "Esta conversa chegou a 50 análises. Copie o que precisar e limpe a conversa para recomeçar.",
        422,
      );
    const contexto = continuar(caso.fatos, anterior);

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
            "O orçamento mensal de IA da empresa está comprometido. Aguarde as análises em andamento ou a renovação no dia 1º.",
            429,
          );
        default:
          console.error("diagnostico_reserva", error.code);
          return erro("Não foi possível confirmar o acesso ao diagnóstico.", 503);
      }
    }
    if (!data?.id || !data.setor) return erro("Especialidade indisponível.", 403);
    const id = data.id;
    execucao = { id, oficina: caso.oficina };
    const especialidade = setorDoCaso(
      data.setor,
      caso.especialidade ?? anterior?.especialidade,
    );
    const salvar = async (diagnostico: unknown) => {
      const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth,
      });
      const conversa = { ...contexto, especialidade, diagnostico };
      const { data: versao, error } = await admin.rpc(
        "gravar_conversa_diagnostico_os",
        {
          p_oficina: caso.oficina,
          p_documento: caso.documento,
          p_execucao: id,
          p_versao: caso.versao,
          p_conversa: conversa,
        },
      );
      if (error?.code === "PT409") return conflito();
      if (error || !versao) {
        console.error("diagnostico_memoria", error?.code);
        return erro(
          "Não foi possível salvar a análise. Atualize a conversa antes de repetir.",
          503,
        );
      }
      sucesso = true;
      return Response.json(
        { diagnostico, modelo, origem, versao, conversa },
        { headers },
      );
    };
    const aviso = triagem(caso.fatos, anterior);
    if (aviso) {
      origem = "triagem";
      return await salvar({
        estado: "parar",
        resumo: "Análise interrompida por segurança.",
        primeiroPasso: aviso,
        hipoteses: [],
        perguntas: [],
      });
    }
    // Uma observação no cadastro inicial não é uma rodada de reavaliação.
    const roteiro = obterRoteiro(especialidade, !!anterior);
    const consulta = prepararConsulta(roteiro, contexto, anexos);
    consulta.max_output_tokens = limiteSaida(data.reserva_usd, consulta);
    if (!consulta.max_output_tokens)
      return erro(
        "Saldo mensal de IA insuficiente para esta análise. A conversa continua salva. O saldo renova no dia 1º.",
        429,
      );
    origem = "supabase";
    const resposta = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal: AbortSignal.timeout(55000),
      redirect: "error",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(consulta),
    });
    const r = await resposta.json();
    uso = usoInformado(r?.usage);
    if (!resposta.ok) {
      console.error(
        "diagnostico_openai",
        resposta.status,
        r?.error?.code,
        r?.error?.param,
      );
      if (r?.error?.code === "model_not_found")
        return erro("O projeto da OpenAI ainda não tem acesso ao GPT-6.3 Astra.", 503);
      if (r?.error?.code === "credit_balance_exhausted")
        return erro("O saldo da API de IA acabou. Avise o administrador.", 503);
      if (r?.error?.code === "insufficient_quota")
        return erro("A cota da OpenAI está esgotada. Avise o administrador.", 503);
      if (anexos && resposta.status === 400)
        return erro(
          "Não foi possível analisar a mídia. Confira a foto ou o áudio e tente novamente.",
          422,
        );
      return erro("O GPT-6.3 Astra está indisponível. Tente mais tarde.", 503);
    }
    const mensagem = r.output?.find((o: { type: string }) => o.type === "message");
    const parte = mensagem?.content?.find(
      (c: { type: string }) => c.type === "output_text",
    );
    if (r.status !== "completed" || !parte?.text)
      return erro("Não foi possível concluir a análise. Revise a descrição.", 422);
    const bruto: unknown = JSON.parse(parte.text);
    const recebido = anexos ? separarObservacao(bruto, anexos, contexto.turnos) : bruto;
    const diagnostico = lerAnalise(recebido, contexto);
    if (!diagnostico) {
      console.warn("diagnostico_formato_invalido", formatoInvalido(recebido));
      return erro("A IA retornou uma análise incompleta. Tente novamente.", 502);
    }
    if (recebido !== diagnostico)
      console.info("diagnostico_formato_ajustado", formatoInvalido(recebido));
    return await salvar(evitarRepeticao(diagnostico, contexto.turnos));
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError")
      return erro("A análise demorou mais que o esperado. Tente novamente.", 504);
    return erro("Não foi possível concluir o diagnóstico. Tente novamente.", 502);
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
              origem,
              cache_lido: uso.cache_lido,
              cache_gravado: uso.cache_gravado,
            },
            tokens_entrada: uso.entrada,
            tokens_saida: uso.saida,
            finalizado_em: new Date().toISOString(),
          })
          .eq("oficina_id", execucao.oficina)
          .eq("id", execucao.id)
          .eq("tipo_tarefa", "diagnostico_os")
          .eq("situacao", "running");
        if (error) console.error("diagnostico_conclusao", error.code);
      } catch {
        console.error("diagnostico_conclusao");
      }
    }
  }
});
