-- Aplicado também às consultas diretas; as APIs retornam apenas os campos necessários.
create or replace function private.linha_area(w uuid,t text,escrita boolean default false) returns boolean language plpgsql stable security definer set search_path='' as $$
declare m text;begin
 if private.perfil_acesso(w)='staff' then return false;end if;
 -- Somente as leituras diretas usadas pelos seletores. Documentos completos,
 -- auditoria e dados compostos passam pelas RPCs que filtram campos e atribuições.
 if escrita or t not in ('clientes','veiculos','clientes_veiculos','itens_catalogo','estoque_produtos','titulos_financeiros') then return false;end if;
 select modulo into m from private.tabelas_acesso where nome=t;
 return private.acesso_area(w,m,escrita);
end $$;
do $$declare t record; p record;begin
 for t in select a.* from private.tabelas_acesso a join pg_class c on c.relname=a.nome join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') loop
  for p in select policyname from pg_policies where schemaname='public' and tablename=t.nome and policyname like 'area_%' loop
   execute format('drop policy %I on public.%I',p.policyname,t.nome);
  end loop;
  execute format('create policy area_consulta on public.%I as restrictive for select to authenticated using (private.linha_area(oficina_id,%L,false))',t.nome,t.nome);
  execute format('create policy area_insercao on public.%I as restrictive for insert to authenticated with check (private.linha_area(oficina_id,%L,true))',t.nome,t.nome);
  execute format('create policy area_edicao on public.%I as restrictive for update to authenticated using (private.linha_area(oficina_id,%L,true)) with check (private.linha_area(oficina_id,%L,true))',t.nome,t.nome,t.nome);
  execute format('create policy area_exclusao on public.%I as restrictive for delete to authenticated using (private.linha_area(oficina_id,%L,true))',t.nome,t.nome);
 end loop;
end $$;

create or replace function private.redigir_json_acesso(d jsonb,padrao text) returns jsonb language plpgsql immutable set search_path='' as $$
declare r jsonb; k text; v jsonb;begin
 if jsonb_typeof(d)='array' then
  select coalesce(jsonb_agg(private.redigir_json_acesso(value,padrao)),'[]') into r from jsonb_array_elements(d);return r;
 elsif jsonb_typeof(d)='object' then
  r:='{}';for k,v in select * from jsonb_each(d) loop
   if k !~ padrao then
    r:=r||jsonb_build_object(k,private.redigir_json_acesso(v,padrao));
   elsif jsonb_typeof(v)='array' then r:=r||jsonb_build_object(k,'[]'::jsonb);
   elsif jsonb_typeof(v)='object' then r:=r||jsonb_build_object(k,'{}'::jsonb);
   end if;
  end loop;return r;
 end if;return d;
end $$;
create or replace function private.redigir_dados_acesso(w uuid,d jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare padrao text:='(?!)';begin
 -- Calcular as permissões uma vez por resposta, não uma vez por campo/linha.
 if not private.acesso_area(w,'financeiro') then padrao:=padrao||'|custo|lucro|margem|salario|financeiro|financeira|saldo_devedor|valor_pago|total_pago|^(cobrancas|pagamentos|baixas|titulos|recebimentos)$';end if;
 if not private.acesso_area(w,'contas_clientes') then padrao:=padrao||'|conta_cliente|credito_disponivel|total_servicos_centavos|ticket_medio_centavos|^conta$';end if;
 if not private.acesso_area(w,'equipe') then padrao:=padrao||'|^(equipe|horas|funcionarios)$';end if;
 if not private.acesso_area(w,'comissoes') then padrao:=padrao||'|comiss';end if;
 if not private.acesso_area(w,'agenda') then padrao:=padrao||'|^(agenda|recursos|agendamentosHoje)$';end if;
 if not private.acesso_area(w,'garantias') then padrao:=padrao||'|^(qualidade|ocorrencias|garantias|retornos)$';end if;
 if not private.acesso_area(w,'orcamentos') then padrao:=padrao||'|^(propostas|adicionais)$';end if;
 if padrao='(?!)' then return d;end if;
 return private.redigir_json_acesso(d,padrao);
end $$;

-- Todas as entradas autenticadas que recebem uma empresa passam pela mesma política.
-- As regras de negócio, revisão, idempotência e validações de tenant permanecem nas funções.
do $$declare f record; def text; guard text; args text; body text;begin
 for f in select p.oid,p.proname,p.proargnames,p.prosrc,l.lanname,pg_get_function_result(p.oid) result
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 join private.operacoes_acesso o on o.nome=p.proname where n.nspname='public' loop
  select string_agg(format('%L,to_jsonb(%I)',a,a),',') into args from unnest(f.proargnames)a;
  guard:=format('perform private.conferir_chamada(p_oficina,%L,jsonb_build_object(%s));',f.proname,args);
  def:=pg_get_functiondef(f.oid);
  if f.lanname='plpgsql' then
   def:=regexp_replace(def,'\m[Bb][Ee][Gg][Ii][Nn]\M','begin '||guard);
  elsif f.lanname='sql' and f.result in ('jsonb','uuid','void','integer','boolean') then
   body:=regexp_replace(trim(f.prosrc),';\s*$','');
   def:=replace(def,'LANGUAGE sql','LANGUAGE plpgsql');
   if f.result='void' then
    body:=regexp_replace(body,'^select\s+','perform ','i');
    def:=replace(def,'$function$'||f.prosrc||'$function$','$function$begin '||guard||body||';end $function$');
   else
    def:=replace(def,'$function$'||f.prosrc||'$function$','$function$begin '||guard||' return ('||body||');end $function$');
   end if;
  else raise exception 'Revisar assinatura da operação %',f.proname;
  end if;
  execute def;
 end loop;
end $$;

-- Filtros antes da paginação: contagens e cursores nunca incluem dados de colegas.
do $$declare f record; def text;begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('listar_ordens_servico_gestao','pagina_servicos','resumo_operacao_servicos','consultar_produtividade_periodo','consultar_produtividade','buscar_selecao_servicos') loop
  def:=pg_get_functiondef(f.oid);
  if f.proname='listar_ordens_servico_gestao' then
   def:=replace(def,'w.oficina_id=p_oficina and (w.arquivado_em','w.oficina_id=p_oficina and private.documento_atribuido(p_oficina,w.id) and (w.arquivado_em');
  elsif f.proname='buscar_selecao_servicos' then
   def:=replace(def,'where a.oficina_id=p_oficina','where a.oficina_id=p_oficina and private.documento_atribuido(p_oficina,a.id)');
   def:=replace(def,'o where oficina_id=p_oficina','o where oficina_id=p_oficina and private.cliente_atribuido(p_oficina,o.cliente_id)');
  elsif f.proname='pagina_servicos' then
   def:=replace(def,'where a.oficina_id=p_oficina','where a.oficina_id=p_oficina and private.documento_atribuido(p_oficina,a.id)');
   def:=replace(def,'where g.oficina_id=p_oficina','where g.oficina_id=p_oficina and private.has_feature(p_oficina,''scheduling'') and private.agenda_atribuida(p_oficina,to_jsonb(g))');
   def:=replace(def,'where o.oficina_id=p_oficina','where o.oficina_id=p_oficina and private.cliente_atribuido(p_oficina,o.cliente_id)');
   def:=replace(def,'from public.clientes c where c.oficina_id=p_oficina','from public.clientes c where c.oficina_id=p_oficina and private.cliente_atribuido(p_oficina,c.id)');
   def:=replace(def,'if tela=''objetos'' then','if tela=''agenda'' and not private.acesso_area(p_oficina,''agenda'') then raise exception ''Agenda indisponível para este acesso.'' using errcode=''42501'';end if; if tela=''objetos'' then');
  elsif f.proname='resumo_operacao_servicos' then
   def:=replace(def,'where a.oficina_id=p_oficina','where a.oficina_id=p_oficina and private.documento_atribuido(p_oficina,a.id)');
   def:=replace(def,'from public.clientes where oficina_id=p_oficina','from public.clientes where oficina_id=p_oficina and private.cliente_atribuido(p_oficina,id)');
   def:=replace(def,'from public.objetos_atendimento where oficina_id=p_oficina','from public.objetos_atendimento where oficina_id=p_oficina and private.cliente_atribuido(p_oficina,cliente_id)');
   def:=replace(def,'from public.agenda_servicos where oficina_id=p_oficina','from public.agenda_servicos g where oficina_id=p_oficina and private.has_feature(p_oficina,''scheduling'') and private.agenda_atribuida(p_oficina,to_jsonb(g))');
  else
   def:=replace(def,'where a.oficina_id=p_oficina','where a.oficina_id=p_oficina and private.agenda_atribuida(p_oficina,to_jsonb(a))');
   def:=replace(def,'where m.oficina_id=p_oficina','where m.oficina_id=p_oficina and private.documento_atribuido(p_oficina,m.ordem_servico_id)');
   def:=replace(def,'where a.oficina_id = p_oficina','where a.oficina_id = p_oficina and private.agenda_atribuida(p_oficina,to_jsonb(a))');
   def:=replace(def,'where m.oficina_id = p_oficina','where m.oficina_id = p_oficina and private.documento_atribuido(p_oficina,m.ordem_servico_id)');
  end if;
  execute def;
 end loop;
end $$;

-- Redação no limite da API: não enviar custos/contas ocultos para o navegador.
do $$declare f record; def text; args text; wrapper text;begin
 for f in select p.oid,p.proname,p.proargnames,pg_get_function_arguments(p.oid) arguments,pg_get_function_identity_arguments(p.oid) identity_args,p.provolatile
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join private.operacoes_acesso o on o.nome=p.proname
 where n.nspname='public' and pg_get_function_result(p.oid)='jsonb' and o.leitura loop
  def:=pg_get_functiondef(f.oid);
  def:=replace(def,'FUNCTION public.'||f.proname||'(','FUNCTION private.acesso_'||f.proname||'(');
  execute def;
  execute format('revoke all on function private.%I(%s) from public,anon,authenticated','acesso_'||f.proname,f.identity_args);
  select string_agg(format('%I',a),',') into args from unnest(f.proargnames)a;
  if f.proname in ('listar_estoque','consultar_produto_estoque','consultar_movimentacoes_estoque') then
   wrapper:=format('create or replace function public.%I(%s) returns jsonb language plpgsql %s security definer set search_path='''' as $wrap$ begin return private.%I(%s);end $wrap$',f.proname,f.arguments,case when f.provolatile='s' then 'stable' else '' end,'acesso_'||f.proname,args);
  else
   wrapper:=format('create or replace function public.%I(%s) returns jsonb language plpgsql %s security definer set search_path='''' as $wrap$ begin return private.redigir_dados_acesso(p_oficina,private.%I(%s));end $wrap$',f.proname,f.arguments,case when f.provolatile='s' then 'stable' else '' end,'acesso_'||f.proname,args);
  end if;
  execute wrapper;
 end loop;
end $$;

create or replace function public.consultar_mapa_acesso(p_oficina uuid,p_apos uuid default null,p_os uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.conferir_operacao(p_oficina,'consultar_ordem_servico');
 return (select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (
 select o.id,o.numero,o.revisao,o.situacao,o.tipo_servico,o.veiculo_id,o.dados_cliente,o.dados_veiculo,o.responsavel,o.queixa_cliente,o.recebido_em,o.entrega_prevista_em,
 (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'motivo',p.motivo,'detalhes',p.detalhes,'encerrado_em',p.encerrado_em)),'[]') from public.paradas_ordem_servico p where p.oficina_id=o.oficina_id and p.ordem_servico_id=o.id) paradas
 from public.ordens_servico o where o.oficina_id=p_oficina and o.arquivado_em is null and private.documento_atribuido(p_oficina,o.id)
 and (p_os=o.id or (p_os is null and o.situacao in ('open','in_progress','quality_check','ready')))
 and (p_apos is null or o.id>p_apos) order by o.id limit 200) x);
end $$;
revoke all on function public.consultar_mapa_acesso(uuid,uuid,uuid) from public,anon;
grant execute on function public.consultar_mapa_acesso(uuid,uuid,uuid) to authenticated;
