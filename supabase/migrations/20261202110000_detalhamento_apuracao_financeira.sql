begin;

-- A mesma fonte da DRE, agregada no banco para não enviar milhares de lançamentos
-- ao navegador. A classificação pode ser alterada pela empresa no plano contábil.
create function public.consultar_detalhamento_apuracao(
  p_oficina uuid,
  p_inicio date,
  p_fim date
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.conferir_operacao(p_oficina, 'consultar_financeiro');
  perform private.exigir_financeiro(p_oficina);
  perform private.validar_periodo_apuracao(p_inicio, p_fim);

  return (
    select coalesce(jsonb_agg(to_jsonb(item) order by item.grupo, item.categoria), '[]'::jsonb)
    from (
      select grupo, categoria, sum(valor)::bigint as valor, count(*)::integer as quantidade
      from private.linhas_apuracao(p_oficina, p_inicio, p_fim)
      group by grupo, categoria
    ) item
  );
end;
$$;

revoke all on function public.consultar_detalhamento_apuracao(uuid, date, date)
  from public, anon, authenticated;
grant execute on function public.consultar_detalhamento_apuracao(uuid, date, date)
  to authenticated;

notify pgrst, 'reload schema';
commit;
