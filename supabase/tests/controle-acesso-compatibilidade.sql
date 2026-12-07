insert into private.operacoes_acesso values
 ('consultar_catalogo','catalogo',true,false,true),('consultar_cliente','clientes',true,false,false),
 ('salvar_comissoes','comissoes',false,false,false),('consultar_relatorio_historico','historico',true,false,false),
 ('consultar_relatorio_equipe','comissoes',true,false,false),('salvar_relatorio_equipe','comissoes',false,false,false),('salvar_equipe','equipe',false,false,false);
update private.operacoes_acesso set funcionario=true where nome='salvar_atendimento_servico';
update private.operacoes_acesso set funcionario=true where nome='consultar_produtividade';
update private.operacoes_acesso set leitura=false where nome in ('modelo_etapas_especialidade','modelo_funilaria');
update private.operacoes_acesso set modulo='atendimentos' where nome='buscar_selecao_servicos';
update private.operacoes_acesso set modulo='integracoes' where nome in ('resolver_aviso_incerto','revisar_aviso');
update private.operacoes_acesso set modulo='relatorios' where nome='salvar_complemento_gestao';

-- Preservar restrições existentes quando uma área antiga é dividida em áreas menores.
update public.restricoes_acesso r set revisao=r.revisao+1,atualizado_em=now(),regras=r.regras || (
 select coalesce(jsonb_object_agg(novo,r.regras->antigo),'{}') from (values
 ('compras','estoque'),('fornecedores','estoque'),('contas_clientes','financeiro'),
 ('comissoes','equipe'),('historico','relatorios'),('localizacao','atendimentos'),
 ('laudos','atendimentos'),('garantias','atendimentos'),('offline','atendimentos'),
 ('contratos','financeiro'),('oportunidades','orcamentos')) m(novo,antigo)
 where r.regras->>antigo in ('leitura','nenhum') and not r.regras ? novo
);

-- O sininho combina fontes independentes: uma assinatura menor não deve
-- consultar módulos indisponíveis nem mostrar dados de outros responsáveis.
do $$declare f record;def text;begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('consultar_alertas_base','consultar_alertas_incluindo_excluidos','consultar_alertas_antes_qualidade','consultar_alertas_antes_contas_mensais') loop
  def:=pg_get_functiondef(f.oid);
  def:=replace(def,'financeiro:=private.has_feature(p_oficina,''finance'')','financeiro:=private.acesso_area(p_oficina,''financeiro'')');
  def:=replace(def,'if private.has_feature(p_oficina,''quotes'') then','if private.acesso_area(p_oficina,''oportunidades'') then');
  def:=replace(def,'if private.has_feature(p_oficina,''work_orders'') then','if private.acesso_area(p_oficina,''agenda'') then');
  if f.proname='consultar_alertas_antes_contas_mensais' then
   def:=replace(def,'not private.has_feature(p_oficina,''work_orders'')','not private.acesso_area(p_oficina,''garantias'')');
  end if;
  def:=replace(def,'o.oficina_id=p_oficina and o.arquivado_em','o.oficina_id=p_oficina and private.documento_atribuido(p_oficina,o.id) and o.arquivado_em');
  def:=replace(def,'a where oficina_id=p_oficina and situacao','a where oficina_id=p_oficina and private.documento_atribuido(p_oficina,a.id) and situacao');
  def:=replace(def,'where g.oficina_id=p_oficina','where private.acesso_area(p_oficina,''agenda'') and private.agenda_atribuida(p_oficina,to_jsonb(g)) and g.oficina_id=p_oficina');
  execute def;
 end loop;
end $$;
-- Atualizar uma etapa sem acesso aos custos não pode zerar valores ocultos.
do $$declare def text;begin
 def:=pg_get_functiondef('public.salvar_etapa_execucao(uuid,uuid,uuid,jsonb,integer)'::regprocedure);
 def:=replace(def,'if e.titulo_financeiro_id is not null and (', 'if not private.acesso_area(p_oficina,''financeiro'',true) then p_dados:=p_dados||jsonb_build_object(''custo_centavos'',coalesce(e.custo_centavos,0),''fornecedor_id'',e.fornecedor_id,''gerar_conta'',false); end if; if e.titulo_financeiro_id is not null and (');
 execute def;
end $$;

do $$declare f record;def text;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('consultar_historico_gestao','consultar_evento_historico') loop
  def:=pg_get_functiondef(f.oid);def:=replace(def,'private.exigir_gestao(p_oficina,''reports'')','private.exigir_gestao(p_oficina,''history'')');execute def;
 end loop;
end $$;
create or replace function private.historico_modulo_permitido(w uuid,tipo text) returns boolean language sql stable security definer set search_path='' as $$
 select private.acesso_area(w,case
 when tipo in ('ordem_servico','atendimento','atendimento_servico') then 'atendimentos'
 when tipo in ('cliente','veiculo','objeto') then 'clientes' when tipo in ('orcamento','proposta') then 'orcamentos'
 when tipo ~ 'comiss' then 'comissoes' when tipo ~ 'contrato' then 'contratos'
 when tipo ~ '(financeir|pagamento|recebimento|conta)' then 'financeiro'
 when tipo ~ 'compra' then 'compras' when tipo ~ 'fornecedor' then 'fornecedores'
 when tipo ~ '(estoque|produto)' then 'estoque' when tipo ~ '(funcionario|equipe)' then 'equipe'
 when tipo ~ '(localizacao|etiqueta)' then 'localizacao' when tipo ~ 'laudo' then 'laudos'
 when tipo ~ '(qualidade|garantia)' then 'garantias' else 'administracao' end,false);
$$;
create or replace function private.area_arquivo(bucket text,caminho text,escrita boolean) returns boolean language plpgsql stable security definer set search_path='' as $$
declare f public.arquivos;begin
 select * into f from public.arquivos where recipiente=bucket and caminho_arquivo=caminho limit 1;
 if not found then return bucket<>'workshop-files';end if;
 if not private.acesso_area(f.oficina_id,'arquivos',escrita) then return false;end if;
 if private.perfil_acesso(f.oficina_id)<>'staff' then return true;end if;
 return exists(select 1 from public.anexos_ordem_servico a where a.oficina_id=f.oficina_id and a.arquivo_id=f.id and private.documento_atribuido(f.oficina_id,a.ordem_servico_id))
 or exists(select 1 from public.fotos_atendimento a where a.oficina_id=f.oficina_id and a.arquivo_id=f.id and private.documento_atribuido(f.oficina_id,a.atendimento_id));
end $$;
-- Views expostas devem respeitar as RLS da tabela de origem.
do $$declare v record;begin
 for v in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='v' and has_table_privilege('authenticated',c.oid,'select') loop
  execute format('alter view public.%I set (security_invoker=true)',v.relname);
 end loop;
end $$;
