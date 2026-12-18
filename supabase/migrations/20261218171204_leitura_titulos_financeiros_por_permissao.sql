-- O seletor de contas mensais consulta o título da competência exata.
-- A leitura direta de membros é restrita. Verificar o vínculo por meio da
-- mesma função das RPCs mantém empresa, membro ativo, plano, perfil, MFA
-- e restrições individuais, sem dar acesso à tabela de membros.
begin;
set local lock_timeout = '3s';

alter policy financeiro_titulos_leitura on public.titulos_financeiros
  using (
    private.has_feature(oficina_id, 'finance')
    and private.acesso_area(oficina_id, 'financeiro', false)
  );

-- Na conversão dos wrappers para PL/pgSQL, o SELECT da função void
-- deixou de descartar o resultado. Manter o controle do documento na entrada.
create or replace function public.salvar_itens_atendimento_nota(
  p_oficina uuid, p_atendimento uuid, p_revisao integer, p_itens jsonb,
  p_mostrar_desconto_nota boolean, p_desconto bigint default 0,
  p_custo_extra bigint default 0, p_motivo text default ''
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform private.conferir_chamada(p_oficina, 'salvar_itens_atendimento_nota',
    jsonb_build_object('p_oficina', p_oficina, 'p_atendimento', p_atendimento,
      'p_revisao', p_revisao, 'p_itens', p_itens, 'p_mostrar_desconto_nota', p_mostrar_desconto_nota,
      'p_desconto', p_desconto, 'p_custo_extra', p_custo_extra, 'p_motivo', p_motivo));
  perform private.salvar_itens_atendimento_nota(p_oficina,p_atendimento,p_revisao,
    p_itens,p_mostrar_desconto_nota,p_desconto,p_custo_extra,p_motivo);
end;
$$;

-- O pedido é do cliente autenticado no portal. A própria RPC confere
-- empresa, cliente vinculado, peça, assinatura e site habilitado.
-- Preservar MFA e todas as demais verificações da função já instalada.
do $$
declare
  assinatura regprocedure := 'private.conferir_operacao(uuid,text)'::regprocedure;
  corpo text := pg_get_functiondef(assinatura);
  portal text := $p$if nome in ('aprovar_meu_atendimento',$p$;
begin
  if position(portal in corpo) = 0 or
    position('private.has_portal_access(p_oficina,p_cliente)' in
      pg_get_functiondef('public.solicitar_pecas(uuid,uuid,uuid,jsonb,text)'::regprocedure)) = 0 then
    raise exception 'Revise o contrato do portal antes de atualizar o acesso';
  end if;
  execute replace(corpo, portal,
    $p$if nome = 'solicitar_pecas' and private.has_feature(w,'customer_portal')
         and private.has_feature(w,'parts_requests') then return; end if;
 $p$ || portal);
end $$;

-- A retirada dos disparos desligou também o registro das etapas. Este
-- gatilho cuida só do histórico, inclusive para OS de cliente sem cadastro.
create function private.historico_etapa_os()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.historico_ordem_servico(
    oficina_id, ordem_servico_id, tipo_evento, descricao, visivel_ao_cliente, usuario_autor_id
  ) values (
    new.oficina_id, new.id, 'status_changed',
    case new.situacao
      when 'received' then 'Veículo recebido'
      when 'in_progress' then 'Serviço em andamento'
      when 'waiting' then 'Aguardando continuidade'
      when 'quality_check' then 'Serviço em conferência'
      when 'ready' then 'Pronto para entrega'
      when 'delivered' then 'Veículo entregue'
      when 'cancelled' then 'Atendimento cancelado'
      else 'Situação do atendimento atualizada'
    end, true, auth.uid()
  );
  return new;
end;
$$;
revoke all on function private.historico_etapa_os() from public, anon, authenticated;
create trigger historico_etapa_os after update of situacao on public.ordens_servico
  for each row when (old.situacao is distinct from new.situacao)
  execute function private.historico_etapa_os();

commit;
