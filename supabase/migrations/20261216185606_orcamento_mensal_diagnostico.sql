-- Teto por empresa no mês civil de São Paulo. Apenas o servidor consulta os valores.
set local lock_timeout = '4s';

create index if not exists execucoes_ia_oficina_mes_idx
  on public.execucoes_ia (oficina_id, criado_em);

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
      and e.tipo_tarefa='diagnostico_os'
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

-- Reutiliza a autorização e a chave de idempotência da OS. O bloqueio dura
-- somente a transação de reserva, nunca a chamada ao provedor.
create or replace function private.reservar_diagnostico_os(p_oficina uuid, p_documento uuid, p_chave uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_setor text := private.setor_diagnostico_autorizado(p_oficina,p_documento);
  v_id uuid;
  v_saldo numeric;
  v_reserva numeric;
  v_bytes integer;
  v_agora timestamptz;
begin
  if p_chave is null then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_oficina::text,0));
  if exists(select 1 from public.execucoes_ia where oficina_id=p_oficina and chave_idempotencia=p_chave) then
    raise unique_violation;
  end if;
  v_agora := clock_timestamp();
  select limite_usd-usado_usd-reservado_usd into strict v_saldo
  from private.orcamento_ia_mes(p_oficina,v_agora);
  if v_saldo <= 0 then
    raise exception 'Orçamento mensal de IA indisponível' using errcode='P0429';
  end if;
  -- Margem para instruções, mídia normalizada e saída, mais o histórico.
  -- O servidor limita a saída à reserva e a substitui pelos tokens medidos.
  select octet_length(m.conversa::text) into v_bytes
  from private.memoria_diagnostico_os m where m.oficina_id=p_oficina
    and m.usuario_id=v_usuario and m.documento_id=p_documento;
  v_reserva := least(v_saldo,0.41 + coalesce(v_bytes,0)::numeric * 0.000010);
  insert into public.execucoes_ia(oficina_id,solicitado_por,tipo_tarefa,modelo,versao_instrucao_ia,
    chave_idempotencia,situacao,criado_em,resultado)
  values(p_oficina,v_usuario,'diagnostico_os','gpt-6.3-astra','3',p_chave,'running',v_agora,
    jsonb_build_object('reserva_usd',v_reserva))
  returning id into v_id;
  return jsonb_build_object('id',v_id,'setor',v_setor,'reserva_usd',v_reserva);
end;
$$;
