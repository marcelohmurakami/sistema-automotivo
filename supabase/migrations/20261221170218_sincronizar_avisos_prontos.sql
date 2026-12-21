begin;

-- O canal transmite apenas um sinal. Os dados continuam sujeitos à autorização
-- de cada documento na leitura, inclusive após revogação do acesso de um membro.
create function private.canal_avisos_prontos(p_topico text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_topico is null or
     p_topico !~ '^avisos-prontos:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return private.acesso_area(split_part(p_topico, ':', 2)::uuid, 'atendimentos');
end $$;
revoke all on function private.canal_avisos_prontos(text) from public, anon;
grant execute on function private.canal_avisos_prontos(text) to authenticated;

create function private.sinalizar_aviso_pronto()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'mudou', 'avisos-prontos:' || new.oficina_id::text, true);
  return null;
exception when others then
  -- A confirmação na OS continua válida se o transporte estiver indisponível.
  raise warning 'Falha ao sinalizar aviso de retirada (%)', sqlstate;
  return null;
end $$;
revoke all on function private.sinalizar_aviso_pronto() from public, anon, authenticated;

-- A bancada PostgreSQL sem o serviço Realtime também executa as migrações.
do $setup$
begin
  if to_regclass('realtime.messages') is not null then
    create policy receber_avisos_prontos on realtime.messages
      for select to authenticated
      using (extension = 'broadcast' and (select private.canal_avisos_prontos(realtime.topic())));

    create trigger sinalizar_aviso_pronto after update on public.ordens_servico
      for each row when (old.cliente_avisado_em is distinct from new.cliente_avisado_em)
      execute function private.sinalizar_aviso_pronto();

    create trigger sinalizar_aviso_pronto after update on public.atendimentos_servicos
      for each row when (old.cliente_avisado_em is distinct from new.cliente_avisado_em)
      execute function private.sinalizar_aviso_pronto();
  end if;
end $setup$;

insert into private.operacoes_acesso (nome, modulo, leitura, dono, funcionario)
values ('consultar_avisos_prontos', 'atendimentos', true, false, true);

create function private.consultar_avisos_prontos(p_oficina uuid, p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ramo_empresa text;
begin
  if auth.uid() is null then
    raise exception 'Acesso não autorizado.' using errcode='42501';
  end if;
  perform private.conferir_operacao(p_oficina, 'consultar_avisos_prontos');
  if p_ids is null or cardinality(p_ids) > 200 then
    raise exception 'Consulte até 200 avisos por vez.' using errcode='22023';
  end if;
  select ramo into ramo_empresa from public.oficinas where id = p_oficina;
  if ramo_empresa = 'automotivo' then
    return (select coalesce(jsonb_agg(jsonb_build_array(o.id, o.revisao, o.cliente_avisado_em)), '[]')
            from public.ordens_servico o
            where o.oficina_id=p_oficina and o.id=any(p_ids)
              and o.arquivado_em is null and o.situacao='ready'
              and private.documento_atribuido(p_oficina,o.id));
  elsif ramo_empresa = 'assistencia_tecnica' then
    return (select coalesce(jsonb_agg(jsonb_build_array(a.id, a.revisao, a.cliente_avisado_em)), '[]')
            from public.atendimentos_servicos a
            where a.oficina_id=p_oficina and a.id=any(p_ids)
              and private.etapa_painel_assistencia(a.situacao,a.dados,a.ficha_especialidade)='prontos'
              and private.documento_atribuido(p_oficina,a.id));
  end if;
  return '[]'::jsonb;
end $$;
create function public.consultar_avisos_prontos(p_oficina uuid, p_ids uuid[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.consultar_avisos_prontos(p_oficina,p_ids);
$$;
revoke all on function private.consultar_avisos_prontos(uuid,uuid[]),
  public.consultar_avisos_prontos(uuid,uuid[]) from public, anon;
grant execute on function private.consultar_avisos_prontos(uuid,uuid[]),
  public.consultar_avisos_prontos(uuid,uuid[]) to authenticated;
commit;
