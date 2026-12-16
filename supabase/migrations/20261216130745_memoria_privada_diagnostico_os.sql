-- A memória é individual. A leitura e a reserva usam a mesma política de acesso.
set local lock_timeout = '4s';

create table private.memoria_diagnostico_os (
  oficina_id uuid not null,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  ordem_id uuid,
  atendimento_id uuid,
  documento_id uuid generated always as (coalesce(ordem_id, atendimento_id)) stored,
  versao bigint not null check (versao > 0),
  conversa jsonb,
  atualizado_em timestamptz not null default now(),
  primary key (oficina_id, usuario_id, documento_id),
  check (num_nonnulls(ordem_id, atendimento_id) = 1),
  check (jsonb_typeof(conversa) = 'object' and octet_length(conversa::text) <= 512000),
  foreign key (oficina_id, ordem_id) references public.ordens_servico(oficina_id, id) on delete cascade,
  foreign key (oficina_id, atendimento_id) references public.atendimentos_servicos(oficina_id, id) on delete cascade
);
create index memoria_diagnostico_usuario on private.memoria_diagnostico_os(usuario_id);
create index memoria_diagnostico_ordem on private.memoria_diagnostico_os(oficina_id, ordem_id);
create index memoria_diagnostico_atendimento on private.memoria_diagnostico_os(oficina_id, atendimento_id);
alter table private.memoria_diagnostico_os enable row level security;
revoke all on private.memoria_diagnostico_os from public, anon, authenticated, service_role;

create function private.setor_diagnostico_autorizado(p_oficina uuid, p_documento uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_perfil text := private.perfil_acesso(p_oficina);
  v_setor text;
  v_auto boolean;
begin
  if v_usuario is null or p_documento is null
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
  return v_setor;
end;
$$;
revoke all on function private.setor_diagnostico_autorizado(uuid,uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.reservar_diagnostico_os(p_oficina uuid, p_documento uuid, p_chave uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_setor text := private.setor_diagnostico_autorizado(p_oficina,p_documento);
  v_id uuid;
begin
  if p_chave is null then raise insufficient_privilege; end if;
  -- Serializa reservas por empresa, mantendo o limite diário e a idempotência.
  perform pg_advisory_xact_lock(hashtextextended(p_oficina::text,0));
  if exists(select 1 from public.execucoes_ia where oficina_id=p_oficina and chave_idempotencia=p_chave) then
    raise unique_violation;
  end if;
  if (select count(*) from public.execucoes_ia where oficina_id=p_oficina and criado_em>now()-interval '1 day')>=30 then
    raise exception 'Cota de IA atingida' using errcode='P0429';
  end if;
  insert into public.execucoes_ia(oficina_id,solicitado_por,tipo_tarefa,modelo,versao_instrucao_ia,chave_idempotencia,situacao)
    values(p_oficina,v_usuario,'diagnostico_os','gpt-6.3-astra','2',p_chave,'running') returning id into v_id;
  return jsonb_build_object('id',v_id,'setor',v_setor);
end;
$function$;

-- A versão também avança quando o usuário apaga o texto. Respostas antigas não o restauram.
create function private.conversa_diagnostico_os(p_oficina uuid, p_documento uuid, p_limpar_versao bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := auth.uid();
  v_estado jsonb;
begin
  perform private.setor_diagnostico_autorizado(p_oficina, p_documento);
  if p_limpar_versao is not null then
    update private.memoria_diagnostico_os set conversa=null, versao=versao+1, atualizado_em=now()
    where oficina_id=p_oficina and usuario_id=v_usuario and documento_id=p_documento
      and versao=p_limpar_versao and conversa is not null;
    if not found then raise exception 'Conversa alterada' using errcode='PT409'; end if;
  end if;
  select jsonb_build_object('versao',versao,'conversa',conversa) into v_estado
    from private.memoria_diagnostico_os
    where oficina_id=p_oficina and usuario_id=v_usuario and documento_id=p_documento;
  return coalesce(v_estado,jsonb_build_object('versao',0,'conversa',null));
end;
$$;
create function public.conversa_diagnostico_os(p_oficina uuid, p_documento uuid, p_limpar_versao bigint default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.conversa_diagnostico_os(p_oficina,p_documento,p_limpar_versao);
$$;
revoke all on function public.conversa_diagnostico_os(uuid,uuid,bigint), private.conversa_diagnostico_os(uuid,uuid,bigint) from public, anon, service_role;
grant execute on function public.conversa_diagnostico_os(uuid,uuid,bigint), private.conversa_diagnostico_os(uuid,uuid,bigint) to authenticated;

-- Só a Edge Function grava análises. O autor vem da reserva confirmada pelo banco.
create function private.gravar_conversa_diagnostico_os(p_oficina uuid, p_documento uuid, p_execucao uuid, p_versao bigint, p_conversa jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid;
  v_auto boolean;
  v_nova bigint;
begin
  select e.solicitado_por, o.ramo='automotivo' into strict v_usuario,v_auto
    from public.execucoes_ia e join public.oficinas o on o.id=e.oficina_id
    where e.oficina_id=p_oficina and e.id=p_execucao and e.tipo_tarefa='diagnostico_os' and e.situacao='running';
  if p_conversa is null or v_usuario is null then raise insufficient_privilege; end if;
  if p_versao=0 then
    insert into private.memoria_diagnostico_os(oficina_id,usuario_id,ordem_id,atendimento_id,versao,conversa)
      values(p_oficina,v_usuario,case when v_auto then p_documento end,
        case when not v_auto then p_documento end,1,p_conversa)
      on conflict do nothing returning versao into v_nova;
  else
    update private.memoria_diagnostico_os set conversa=p_conversa, versao=versao+1, atualizado_em=now()
      where oficina_id=p_oficina and usuario_id=v_usuario and documento_id=p_documento
        and versao=p_versao returning versao into v_nova;
  end if;
  if v_nova is null then raise exception 'Conversa alterada' using errcode='PT409'; end if;
  return v_nova;
end;
$$;
create function public.gravar_conversa_diagnostico_os(p_oficina uuid, p_documento uuid, p_execucao uuid, p_versao bigint, p_conversa jsonb)
returns bigint language sql security invoker set search_path = '' as $$
  select private.gravar_conversa_diagnostico_os(p_oficina,p_documento,p_execucao,p_versao,p_conversa);
$$;
revoke all on function public.gravar_conversa_diagnostico_os(uuid,uuid,uuid,bigint,jsonb), private.gravar_conversa_diagnostico_os(uuid,uuid,uuid,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.gravar_conversa_diagnostico_os(uuid,uuid,uuid,bigint,jsonb), private.gravar_conversa_diagnostico_os(uuid,uuid,uuid,bigint,jsonb) to service_role;

notify pgrst,'reload schema';
