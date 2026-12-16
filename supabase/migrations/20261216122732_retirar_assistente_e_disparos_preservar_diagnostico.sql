-- Encerra os disparos sem apagar filas, histórico, permissões ou funções de pesquisa.
-- Gatilhos desabilitados podem ser reativados com ENABLE TRIGGER.
set local lock_timeout = '4s';
alter table public.ordens_servico disable trigger aviso_andamento;
alter table public.ordens_servico disable trigger recontato_troca_oleo;

-- O convite automático é opcional. Criar, renovar, responder e revogar links manuais
-- continuam com as mesmas RPCs. A função de configuração exige o recurso para reativar.
update public.configuracao_pesquisa_qualidade set ativa = false where ativa;

-- Os privilégios do módulo, o limite, a validação da OS e a exigência do Completo permanecem.
update public.recursos_plano set habilitado = false where codigo_recurso = 'automations' and habilitado;
update public.recursos set descricao = 'Diagnóstico com IA' where codigo = 'ai';
update private.modulos_acesso set recurso = 'ai' where codigo = 'integracoes' and recurso = 'automations';

CREATE OR REPLACE FUNCTION private.reservar_diagnostico_os(p_oficina uuid, p_documento uuid, p_chave uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_perfil text := private.perfil_acesso(p_oficina);
  v_setor text;
  v_auto boolean;
  v_id uuid;
begin
  if v_usuario is null or p_documento is null or p_chave is null
     or not private.acesso_area(p_oficina, 'atendimentos', true)
     or not private.has_feature(p_oficina, 'ai')
     or not private.documento_atribuido(p_oficina, p_documento)
     or not exists(select 1 from public.assinaturas_oficina where oficina_id=p_oficina and codigo_plano='complete')
     or (v_perfil <> 'owner' and exists(
       select 1 from public.restricoes_acesso where oficina_id=p_oficina and usuario_id=v_usuario
       and regras->>'integracoes' in ('nenhum','leitura')
     )) then
    raise insufficient_privilege;
  end if;
  select especialidade, ramo='automotivo' into v_setor,v_auto from public.oficinas where id=p_oficina;
  if v_setor is null or not (case when v_auto then
    exists(select 1 from public.ordens_servico where oficina_id=p_oficina and id=p_documento and arquivado_em is null)
  else
    exists(select 1 from public.atendimentos_servicos where oficina_id=p_oficina and id=p_documento)
  end) then
    raise insufficient_privilege;
  end if;

  -- Serializa reservas por empresa, mantendo o limite diário e a idempotência.
  perform pg_advisory_xact_lock(hashtextextended(p_oficina::text,0));
  if exists(select 1 from public.execucoes_ia where oficina_id=p_oficina and chave_idempotencia=p_chave) then
    raise unique_violation;
  end if;
  if (select count(*) from public.execucoes_ia where oficina_id=p_oficina and criado_em>now()-interval '1 day')>=30 then
    raise exception 'Cota de IA atingida' using errcode='P0429';
  end if;
  insert into public.execucoes_ia(oficina_id,solicitado_por,tipo_tarefa,modelo,versao_instrucao_ia,chave_idempotencia,situacao)
    values(p_oficina,v_usuario,'diagnostico_os','gpt-6.3-astra','1',p_chave,'running') returning id into v_id;
  return jsonb_build_object('id',v_id,'setor',v_setor);
end;
$function$;

-- Versões antigas do aplicativo não devem conseguir iniciar o assistente,
-- aprovar ações dele ou consumir a cota do diagnóstico com uma leitura de foto.
-- A assinatura e as concessões de acesso de cada função são mantidas.
CREATE OR REPLACE FUNCTION private.exigir_assistente(p_oficina uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  raise exception 'Funcionalidade desativada.' using errcode = '0A000';
end;
$$;

CREATE OR REPLACE FUNCTION public.reservar_sugestao_ia(p_oficina uuid, p_chave uuid, p_texto text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  raise exception 'Funcionalidade desativada.' using errcode = '0A000';
end;
$$;

-- Compatibilidade com agendadores antigos. Nada é gerado ou reservado.
CREATE OR REPLACE FUNCTION public.processar_lembretes_antes_pesquisas()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  return 0;
end;
$$;

CREATE OR REPLACE FUNCTION public.processar_lembretes_automaticos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  return 0;
end;
$$;

CREATE OR REPLACE FUNCTION public.reservar_aviso_antes_pesquisas(p_oficina uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION public.reservar_aviso_automatico(p_oficina uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION public.reservar_recontato_oleo()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
  return null;
end;
$$;
