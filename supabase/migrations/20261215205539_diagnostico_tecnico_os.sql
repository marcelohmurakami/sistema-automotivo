-- Uma análise da OS não concede ao técnico acesso às demais integrações.
create function private.reservar_diagnostico_os(p_oficina uuid, p_documento uuid, p_chave uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
     or not private.has_feature(p_oficina, 'automations')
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

  -- Mesma chave de bloqueio e janela de reservar_sugestao_ia. Nunca salvar a queixa.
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
$$;
create function public.reservar_diagnostico_os(p_oficina uuid, p_documento uuid, p_chave uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.reservar_diagnostico_os(p_oficina,p_documento,p_chave);
$$;
revoke all on function public.reservar_diagnostico_os(uuid,uuid,uuid), private.reservar_diagnostico_os(uuid,uuid,uuid) from public, anon;
grant execute on function public.reservar_diagnostico_os(uuid,uuid,uuid), private.reservar_diagnostico_os(uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
