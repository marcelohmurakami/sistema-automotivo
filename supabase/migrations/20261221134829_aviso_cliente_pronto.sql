begin;

-- O aviso pertence ao ciclo atual de retirada. NULL significa "a avisar".
alter table public.ordens_servico add column cliente_avisado_em timestamptz;
alter table public.atendimentos_servicos add column cliente_avisado_em timestamptz;

create function private.limpar_aviso_cliente_pronto() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.cliente_avisado_em := null;
  return new;
end $$;
revoke all on function private.limpar_aviso_cliente_pronto() from public, anon, authenticated;

create trigger limpar_aviso_cliente_pronto
before update of situacao, cliente_id on public.ordens_servico
for each row when (old.cliente_avisado_em is not null and
  (new.situacao is distinct from old.situacao or new.cliente_id is distinct from old.cliente_id))
execute function private.limpar_aviso_cliente_pronto();

create trigger limpar_aviso_cliente_pronto
before update of situacao, cliente_id, ficha_especialidade on public.atendimentos_servicos
for each row when (old.cliente_avisado_em is not null and
  (new.situacao is distinct from old.situacao or new.cliente_id is distinct from old.cliente_id
   or new.ficha_especialidade->>'etapa' in ('Entregue','Aceite registrado')))
execute function private.limpar_aviso_cliente_pronto();

-- As listagens de OS e assistência já retornam a linha completa. No mapa,
-- trazer a marcação na mesma consulta, inclusive na atualização de um só cartão.
create or replace function public.consultar_mapa_acesso(p_oficina uuid,p_apos uuid default null,p_os uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.conferir_operacao(p_oficina,'consultar_ordem_servico');
 return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (
 select o.id,o.numero,o.revisao,o.situacao,o.cliente_avisado_em,o.tipo_servico,o.veiculo_id,o.dados_cliente,o.dados_veiculo,o.responsavel,o.queixa_cliente,o.recebido_em,o.entrega_prevista_em,
 (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'motivo',p.motivo,'detalhes',p.detalhes,'encerrado_em',p.encerrado_em)),'[]') from public.paradas_ordem_servico p where p.oficina_id=o.oficina_id and p.ordem_servico_id=o.id) paradas
 from public.ordens_servico o where o.oficina_id=p_oficina and o.arquivado_em is null and private.documento_atribuido(p_oficina,o.id)
 and (p_os=o.id or (p_os is null and o.situacao in ('open','in_progress','quality_check','ready')))
 and (p_apos is null or o.id>p_apos) order by o.id limit 200) x);
end $$;
revoke all on function public.consultar_mapa_acesso(uuid,uuid,uuid) from public,anon;
grant execute on function public.consultar_mapa_acesso(uuid,uuid,uuid) to authenticated;

insert into private.operacoes_acesso (nome, modulo, leitura, dono, funcionario)
values ('registrar_aviso_cliente_pronto', 'atendimentos', false, false, true);

-- O horário anterior impede que uma aba antiga desfaça um aviso mais recente.
-- Não alterar a revisão da OS nem disparar o fluxo de entrega/pagamento.
create function private.registrar_aviso_cliente_pronto(
  p_oficina uuid, p_id uuid, p_revisao integer, p_avisado boolean, p_anterior timestamptz
) returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  ramo_empresa text;
  marcado_em timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  perform private.conferir_operacao(p_oficina, 'registrar_aviso_cliente_pronto');
  if not private.documento_atribuido(p_oficina, p_id) then
    raise exception 'Atendimento não atribuído a este funcionário.' using errcode = '42501';
  end if;
  if p_avisado is null or p_avisado = (p_anterior is not null) then
    raise exception 'Confira a marcação do aviso.' using errcode = '22023';
  end if;
  select ramo into ramo_empresa from public.oficinas where id = p_oficina;
  marcado_em := case when p_avisado then statement_timestamp() end;
  if ramo_empresa = 'automotivo' then
    update public.ordens_servico
      set cliente_avisado_em = marcado_em
      where oficina_id = p_oficina and id = p_id and revisao = p_revisao
        and situacao = 'ready' and arquivado_em is null
        and cliente_avisado_em is not distinct from p_anterior;
  elsif ramo_empresa = 'assistencia_tecnica' then
    update public.atendimentos_servicos
      set cliente_avisado_em = marcado_em
      where oficina_id = p_oficina and id = p_id and revisao = p_revisao
        and private.etapa_painel_assistencia(situacao, dados, ficha_especialidade) = 'prontos'
        and cliente_avisado_em is not distinct from p_anterior;
  else
    raise exception 'A retirada não está disponível neste setor.' using errcode = '42501';
  end if;
  if not found then
    raise exception 'A OS ou o aviso mudou. Confira a situação atual.' using errcode = 'PT409';
  end if;
  return marcado_em;
end $$;

create function public.registrar_aviso_cliente_pronto(
  p_oficina uuid, p_id uuid, p_revisao integer, p_avisado boolean, p_anterior timestamptz
) returns timestamptz language sql security invoker set search_path = '' as $$
  select private.registrar_aviso_cliente_pronto(p_oficina, p_id, p_revisao, p_avisado, p_anterior);
$$;

revoke all on function private.registrar_aviso_cliente_pronto(uuid,uuid,integer,boolean,timestamptz),
  public.registrar_aviso_cliente_pronto(uuid,uuid,integer,boolean,timestamptz) from public, anon;
grant execute on function private.registrar_aviso_cliente_pronto(uuid,uuid,integer,boolean,timestamptz),
  public.registrar_aviso_cliente_pronto(uuid,uuid,integer,boolean,timestamptz) to authenticated;

commit;
