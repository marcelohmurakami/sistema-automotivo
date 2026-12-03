begin;
set local lock_timeout = '3s';

-- Uma consulta por página, somente para os registros visíveis. Não cria títulos
-- nem registra baixas. SECURITY INVOKER preserva as políticas RLS das tabelas.
create function public.consultar_pagamentos_lista_os(p_oficina uuid, p_ordens uuid[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_ordens is null or cardinality(p_ordens) = 0 then return '[]'::jsonb; end if;
  if cardinality(p_ordens) > 24 or array_position(p_ordens, null) is not null then
    raise exception 'Consulte no máximo 24 OS por página.' using errcode = '22023';
  end if;
  -- Reutiliza a entrada pública existente para validar acesso ao financeiro e
  -- às OS, inclusive MFA. Nenhuma permissão de função privada é ampliada.
  perform public.consultar_financeiro_os(p_oficina, p_ordens[1]);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id,
      'valor_centavos', coalesce(t.valor_centavos, w.total_centavos),
      'baixado_centavos', coalesce(b.recebido, 0),
      'cancelado_em', null
    )), '[]'::jsonb)
    from public.ordens_servico w
    left join public.titulos_financeiros t
      on t.oficina_id = w.oficina_id and t.ordem_servico_id = w.id
      and t.automatico and t.cancelado_em is null
    left join lateral (
      select sum(case when f.estorno_de is null then f.valor_centavos else -f.valor_centavos end) as recebido
      from public.baixas_financeiras f
      where f.oficina_id = t.oficina_id and f.titulo_id = t.id
    ) b on true
    where w.oficina_id = p_oficina and w.id = any(p_ordens) and w.situacao = 'delivered'
  );
end;
$$;
revoke all on function public.consultar_pagamentos_lista_os(uuid,uuid[]) from public, anon;
grant execute on function public.consultar_pagamentos_lista_os(uuid,uuid[]) to authenticated;
commit;
