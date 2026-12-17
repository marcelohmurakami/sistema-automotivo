-- O assistente e o diagnóstico dividem o teto da empresa e a mesma trava.
set local lock_timeout = '4s';

-- Tarifas padrão do GPT-6.3 Astra por milhão, em USD. O aplicativo não pede
-- retenção de 12 horas. Antes da v3, não havia discriminação de cache.
create or replace function private.orcamento_ia_mes(p_oficina uuid, p_agora timestamptz)
returns table(limite_usd numeric, usado_usd numeric, reservado_usd numeric, renova_em timestamptz)
language sql stable security invoker set search_path = '' as $$
  with mes as (
    select date_trunc('month', p_agora at time zone 'America/Sao_Paulo') as inicio
  ), janela as (
    select inicio at time zone 'America/Sao_Paulo' as de,
           (inicio + interval '1 month') at time zone 'America/Sao_Paulo' as ate
    from mes
  ), usos as (
    select greatest(e.tokens_entrada,0)::numeric as entrada,
           greatest(e.tokens_saida,0)::numeric as saida,
           greatest((e.resultado->>'cache_lido')::integer,0)::numeric as lido,
           greatest((e.resultado->>'cache_gravado')::integer,0)::numeric as gravado,
           case when e.situacao='running' and e.criado_em > p_agora-interval '3 minutes'
             then coalesce((e.resultado->>'reserva_usd')::numeric,0.41) else 0 end as reserva
    from public.execucoes_ia e cross join janela j
    where e.oficina_id=p_oficina and e.criado_em>=j.de and e.criado_em<j.ate
      and e.tipo_tarefa in ('diagnostico_os','assistente_geral')
  )
  select 10::numeric,
    coalesce(sum((entrada-least(entrada,lido+gravado))*8 +
                 least(entrada,lido)*0.40 +
                 least(greatest(entrada-lido,0),gravado)*10 + saida*40),0) / 1000000,
    coalesce(sum(reserva),0), (select ate from janela)
  from usos;
$$;
revoke all on function private.orcamento_ia_mes(uuid,timestamptz)
  from public, anon, authenticated, service_role;

create function private.reservar_assistente_geral(p_oficina uuid, p_chave uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_setor text;
  v_ramo text;
  v_agora timestamptz;
  v_reserva numeric;
  v_id uuid;
begin
  if p_chave is null or v_usuario is null
     or private.acesso_area(p_oficina,'integracoes',true) is not true
     or private.has_feature(p_oficina,'ai') is not true then
    raise insufficient_privilege;
  end if;
  select o.especialidade, o.ramo into v_setor, v_ramo from public.oficinas o
  join public.assinaturas_oficina a on a.oficina_id=o.id
  where o.id=p_oficina and a.codigo_plano='complete';
  if not found then raise insufficient_privilege; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_oficina::text,0));
  if exists(select 1 from public.execucoes_ia where oficina_id=p_oficina and chave_idempotencia=p_chave) then
    raise unique_violation;
  end if;
  v_agora := clock_timestamp();
  select least(0.20, limite_usd-usado_usd-reservado_usd) into strict v_reserva
    from private.orcamento_ia_mes(p_oficina,v_agora);
  if v_reserva <= 0 then
    raise exception 'Orçamento mensal de IA indisponível' using errcode='P0429';
  end if;
  insert into public.execucoes_ia(oficina_id,solicitado_por,tipo_tarefa,modelo,versao_instrucao_ia,
    chave_idempotencia,situacao,criado_em,resultado)
  values(p_oficina,v_usuario,'assistente_geral','gpt-6.3-astra','1',p_chave,'running',v_agora,
    jsonb_build_object('reserva_usd',v_reserva)) returning id into v_id;
  return jsonb_build_object('id',v_id,'setor',v_setor,'ramo',v_ramo,'reserva_usd',v_reserva);
end;
$$;
create function public.reservar_assistente_geral(p_oficina uuid,p_chave uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.reservar_assistente_geral(p_oficina,p_chave);
$$;
revoke all on function private.reservar_assistente_geral(uuid,uuid), public.reservar_assistente_geral(uuid,uuid)
  from public, anon, service_role;
grant execute on function private.reservar_assistente_geral(uuid,uuid), public.reservar_assistente_geral(uuid,uuid)
  to authenticated;
