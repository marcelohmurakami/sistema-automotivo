-- Planos e acesso por funcionário. Nenhuma assinatura ou pagamento é alterado.
begin;

create table private.modulos_acesso(codigo text primary key,recurso text not null);
create table private.operacoes_acesso(nome text primary key,modulo text not null references private.modulos_acesso,leitura boolean not null,dono boolean not null default false,funcionario boolean not null default false);
create table private.tabelas_acesso(nome text primary key,modulo text not null references private.modulos_acesso);
revoke all on private.modulos_acesso,private.operacoes_acesso,private.tabelas_acesso from public,anon,authenticated;
alter table public.membros_oficina add column funcionario_id uuid references public.funcionarios(id);
create unique index membros_funcionario_vinculado on public.membros_oficina(oficina_id,funcionario_id) where funcionario_id is not null;
alter table public.ordens_servico add column responsavel_usuario_id uuid references auth.users(id);
alter table public.atendimentos_servicos add column responsavel_usuario_id uuid references auth.users(id);
create index os_usuario_responsavel on public.ordens_servico(oficina_id,responsavel_usuario_id) where responsavel_usuario_id is not null;
create index atendimento_usuario_responsavel on public.atendimentos_servicos(oficina_id,responsavel_usuario_id) where responsavel_usuario_id is not null;

create or replace function private.modulo_recurso(r text) returns text language sql immutable set search_path='' as $$
 select case r when 'customers' then 'clientes' when 'catalog' then 'catalogo' when 'quotes' then 'orcamentos'
 when 'inventory' then 'estoque' when 'history' then 'historico' when 'service_media' then 'arquivos'
 when 'finance' then 'financeiro' when 'customer_accounts' then 'contas_clientes' when 'employees' then 'equipe'
 when 'locations' then 'localizacao' when 'purchasing' then 'compras' when 'suppliers' then 'fornecedores'
 when 'technical_reports' then 'laudos' when 'warranty' then 'garantias' when 'scheduling' then 'agenda'
 when 'reports' then 'relatorios' when 'offline' then 'offline' when 'employee_reports' then 'comissoes'
 when 'contracts' then 'contratos' when 'opportunities' then 'oportunidades'
 when 'website' then 'site' when 'customer_portal' then 'site' when 'parts_requests' then 'site'
 when 'automations' then 'integracoes' when 'ai' then 'integracoes' else 'atendimentos' end;
$$;
create or replace function private.perfil_acesso(w uuid) returns text language sql stable security definer set search_path='' as $$
 select perfil from public.membros_oficina where oficina_id=w and usuario_id=auth.uid() and ativo;
$$;
create or replace function private.acesso_area(w uuid,area text,escrita boolean default false) returns boolean language plpgsql stable security definer set search_path='' as $$
declare perfil text:=private.perfil_acesso(w); recurso text; nivel text;begin
 if perfil is null or not private.segundo_fator_ok() then return false;end if;
 select m.recurso into recurso from private.modulos_acesso m where m.codigo=area;
 if recurso is null or (recurso<>'' and not private.has_feature(w,recurso)) then return false;end if;
 if perfil='owner' then return true;end if;
 select regras->>area into nivel from public.restricoes_acesso where oficina_id=w and usuario_id=auth.uid();
 if nivel='nenhum' or (escrita and nivel='leitura') then return false;end if;
 if perfil='staff' then
   return area in ('atendimentos','arquivos') or (not escrita and area in ('catalogo','agenda'));
 end if;
 return true;
end $$;
create or replace function private.modulo_operacao(nome text) returns text language sql stable security definer set search_path='' as $$
 select modulo from private.operacoes_acesso where operacoes_acesso.nome=$1;
$$;
create or replace function private.conferir_operacao(w uuid,nome text) returns void language plpgsql stable security definer set search_path='' as $$
declare op private.operacoes_acesso; perfil text:=private.perfil_acesso(w);begin
 perform private.exigir_segundo_fator();
 if nome in ('consultar_alertas','marcar_alertas_lidos','excluir_alerta','excluir_alertas') and perfil is not null then return;end if;
 if nome in ('aprovar_meu_atendimento','pedir_itens_catalogo','responder_meu_orcamento_servico') and private.has_feature(w,'customer_portal') then return;end if;
 select * into op from private.operacoes_acesso where operacoes_acesso.nome=$2;
 if perfil is null or op.nome is null then raise exception 'Operação não liberada para este acesso.' using errcode='42501';end if;
 if op.dono and perfil<>'owner' then raise exception 'Somente o proprietário pode administrar os acessos e a assinatura.' using errcode='42501';end if;
 if perfil='staff' and not op.funcionario then raise exception 'Seu perfil permite apenas os atendimentos atribuídos a você.' using errcode='42501';end if;
 if perfil='staff' and nome in ('consultar_configuracoes_oficina','consultar_identidade') then return;end if;
 if not private.acesso_area(w,op.modulo,not op.leitura) then raise exception 'Recurso indisponível no plano ou nas permissões do funcionário.' using errcode='42501';end if;
end $$;
create or replace function private.documento_atribuido(w uuid,doc uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
declare perfil text:=private.perfil_acesso(w); f uuid;begin
 if perfil is null then return false;end if;
 if perfil<>'staff' then return true;end if;
 select m.funcionario_id into f from public.membros_oficina m join public.funcionarios e on e.oficina_id=m.oficina_id and e.id=m.funcionario_id and e.ativo
 where m.oficina_id=w and m.usuario_id=auth.uid() and m.ativo;
 return exists(select 1 from public.ordens_servico where oficina_id=w and id=doc and responsavel_usuario_id=auth.uid())
 or exists(select 1 from public.atendimentos_servicos where oficina_id=w and id=doc and responsavel_usuario_id=auth.uid())
 or (f is not null and (exists(select 1 from public.equipe_atendimento where oficina_id=w and atendimento_id=doc and funcionario_id=f)
 or exists(select 1 from public.atribuicoes_equipe where oficina_id=w and documento_id=doc and dados->'participantes' @> jsonb_build_array(jsonb_build_object('funcionario_id',f)))));
end $$;
create or replace function private.cliente_atribuido(w uuid,c uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.perfil_acesso(w) in ('owner','manager') or
 exists(select 1 from public.ordens_servico where oficina_id=w and cliente_id=c and private.documento_atribuido(w,id)) or
 exists(select 1 from public.atendimentos_servicos where oficina_id=w and cliente_id=c and private.documento_atribuido(w,id));
$$;
create or replace function private.agenda_atribuida(w uuid,g jsonb) returns boolean language sql stable security definer set search_path='' as $$
 select private.perfil_acesso(w) in ('owner','manager') or
 (coalesce(g->>'ordem_servico_id',g->>'atendimento_id') is not null and private.documento_atribuido(w,coalesce(g->>'ordem_servico_id',g->>'atendimento_id')::uuid)) or
 exists(select 1 from public.membros_oficina m join public.funcionarios f on f.oficina_id=m.oficina_id and f.id=m.funcionario_id and f.ativo
 where m.oficina_id=w and m.usuario_id=auth.uid() and m.ativo and g->'profissional'->>'funcionario_id'=m.funcionario_id::text);
$$;
create or replace function private.conferir_chamada(w uuid,nome text,args jsonb) returns void language plpgsql stable security definer set search_path='' as $$
declare doc uuid; anterior jsonb; campo text;begin
 perform private.conferir_operacao(w,nome);
 if nome='salvar_os_com_itens' and not private.acesso_area(w,'financeiro',true) and exists(
  select 1 from jsonb_array_elements(coalesce(args->'p_dados'->'itens','[]')) d
  left join public.itens_ordem_servico i on i.oficina_id=w and i.id=nullif(d->>'id','')::uuid and i.ordem_servico_id=(args->>'p_os')::uuid
  where d ? 'custo_unitario_previsto_centavos' and d->>'custo_unitario_previsto_centavos' is not null
  and (d->>'custo_unitario_previsto_centavos')::bigint is distinct from i.custo_unitario_previsto_centavos
 ) then raise exception 'Alterações de custos exigem acesso de edição ao financeiro.' using errcode='42501';end if;
 if nome='salvar_etapa_execucao' and not private.acesso_area(w,'financeiro',true) and (coalesce((args->'p_dados'->>'custo_centavos')::bigint,0)<>0 or nullif(args->'p_dados'->>'fornecedor_id','') is not null or coalesce((args->'p_dados'->>'gerar_conta')::boolean,false)) then raise exception 'Custos e fornecedores são administrados pelo financeiro.' using errcode='42501';end if;
 if private.perfil_acesso(w)<>'staff' then return;end if;
 doc:=coalesce(args->>'p_os',args->>'p_ordem_servico',args->>'p_atendimento')::uuid;
 if nome='salvar_atendimento_servico' then
  doc:=(args->>'p_id')::uuid;
  select to_jsonb(a) into anterior from public.atendimentos_servicos a where oficina_id=w and id=doc;
  if anterior is null or args->>'p_revisao' is null or args->'p_dados'->>'situacao' in ('concluido','cancelado') then raise exception 'Abertura, entrega e cancelamento são administrados pela gerência.' using errcode='42501';end if;
  foreach campo in array array['cliente_id','objeto_id','valor_centavos','vencimento','titulo','data_servico','mostrar_desconto_nota','responsavel_usuario_id'] loop
   if args->'p_dados' ? campo and args->'p_dados'->campo is distinct from anterior->campo then raise exception 'O funcionário pode atualizar a execução, preservando cliente, valores e responsável.' using errcode='42501';end if;
  end loop;
  if args->'p_dados' ? 'taxa_diagnostico' then raise exception 'Cobranças são administradas pela gerência.' using errcode='42501';end if;
 end if;
 if nome='resolver_parada_os' then select ordem_servico_id into doc from public.paradas_ordem_servico where oficina_id=w and id=(args->>'p_parada')::uuid;end if;
 if nome='confirmar_foto_os' then select ordem_servico_id into doc from public.anexos_ordem_servico where oficina_id=w and arquivo_id=(args->>'p_arquivo')::uuid;end if;
 if doc is not null and not private.documento_atribuido(w,doc) then raise exception 'Atendimento não atribuído a este funcionário.' using errcode='42501';end if;
 if nome='salvar_item_os' and args->>'p_item' is null then raise exception 'Peça ao gerente para incluir ou alterar preços e itens.' using errcode='42501';end if;
 if nome='salvar_etapa_execucao' and (coalesce((args->'p_dados'->>'custo_centavos')::bigint,0)<>0 or args->'p_dados'->>'fornecedor_id' is not null) then raise exception 'Custos e fornecedores são administrados pela gerência.' using errcode='42501';end if;
 if nome='atualizar_mapa_ordem_servico' and (args->>'p_situacao' in ('delivered','cancelled') or args->>'p_local' is not null) then raise exception 'A entrega, o cancelamento e a localização são administrados pela gerência.' using errcode='42501';end if;
end $$;

-- Matriz auditável gerada por scripts/gerar-politica-acesso.mjs.
insert into private.modulos_acesso(codigo,recurso) values
('atendimentos','work_orders'),
('orcamentos','quotes'),
('clientes','customers'),
('catalogo','catalog'),
('estoque','inventory'),
('historico','history'),
('arquivos','service_media'),
('financeiro','finance'),
('contas_clientes','customer_accounts'),
('equipe','employees'),
('localizacao','locations'),
('compras','purchasing'),
('fornecedores','suppliers'),
('laudos','technical_reports'),
('garantias','warranty'),
('agenda','scheduling'),
('relatorios','reports'),
('offline','offline'),
('comissoes','employee_reports'),
('contratos','contracts'),
('oportunidades','opportunities'),
('site','website'),
('integracoes','automations'),
('administracao','') on conflict(codigo) do update set recurso=excluded.recurso;
insert into public.recursos(codigo,descricao) values
('production_board','production_board'),
('work_orders','Mapa e ordens de serviço'),
('quotes','Orçamentos'),
('customers','Clientes e bens'),
('catalog','Produtos e serviços'),
('inventory','Estoque simples'),
('history','Histórico'),
('service_media','Fotos e documentos dos atendimentos'),
('simple_notes','simple_notes'),
('finance','Financeiro e custos'),
('customer_accounts','Contas dos clientes'),
('employees','Funcionários'),
('locations','Localização e etiquetas'),
('purchasing','Compras'),
('suppliers','Fornecedores'),
('technical_reports','Laudos técnicos'),
('warranty','Qualidade e garantia'),
('scheduling','Agenda'),
('reports','Relatórios'),
('offline','Trabalhar sem internet'),
('employee_reports','Comissões e produtividade da equipe'),
('contracts','Contratos'),
('opportunities','Clientes para contatar'),
('website','Site e portal do cliente'),
('customer_portal','customer_portal'),
('parts_requests','parts_requests'),
('automations','Automações e IA'),
('ai','ai') on conflict(codigo) do nothing;
delete from public.recursos_plano where codigo_plano in ('basic','intermediate','complete');
insert into public.recursos_plano(codigo_plano,codigo_recurso,habilitado) values
('basic','production_board',true),
('basic','work_orders',true),
('basic','quotes',true),
('basic','customers',true),
('basic','catalog',true),
('basic','inventory',true),
('basic','history',true),
('basic','service_media',true),
('basic','simple_notes',true),
('intermediate','production_board',true),
('intermediate','work_orders',true),
('intermediate','quotes',true),
('intermediate','customers',true),
('intermediate','catalog',true),
('intermediate','inventory',true),
('intermediate','history',true),
('intermediate','service_media',true),
('intermediate','simple_notes',true),
('intermediate','finance',true),
('intermediate','customer_accounts',true),
('intermediate','employees',true),
('intermediate','locations',true),
('intermediate','purchasing',true),
('intermediate','suppliers',true),
('intermediate','technical_reports',true),
('intermediate','warranty',true),
('intermediate','scheduling',true),
('intermediate','reports',true),
('intermediate','offline',true),
('complete','production_board',true),
('complete','work_orders',true),
('complete','quotes',true),
('complete','customers',true),
('complete','catalog',true),
('complete','inventory',true),
('complete','history',true),
('complete','service_media',true),
('complete','simple_notes',true),
('complete','finance',true),
('complete','customer_accounts',true),
('complete','employees',true),
('complete','locations',true),
('complete','purchasing',true),
('complete','suppliers',true),
('complete','technical_reports',true),
('complete','warranty',true),
('complete','scheduling',true),
('complete','reports',true),
('complete','offline',true),
('complete','employee_reports',true),
('complete','contracts',true),
('complete','opportunities',true),
('complete','website',true),
('complete','customer_portal',true),
('complete','parts_requests',true),
('complete','automations',true),
('complete','ai',true);
insert into private.operacoes_acesso(nome,modulo,leitura,dono,funcionario) values
('abater_vale_funcionario','comissoes',false,false,false),
('abrir_devolucao_fornecedor','compras',false,false,false),
('acompanhar_oportunidade','oportunidades',false,false,false),
('acompanhar_pesquisa_qualidade','garantias',false,false,false),
('adicionar_peca_estoque_os','estoque',false,false,false),
('adicionar_servico_catalogo_os','catalogo',false,false,false),
('administrar_site','site',false,false,false),
('agendar_serie_servico','agenda',false,false,false),
('alterar_membro_equipe','administracao',false,true,false),
('aplicar_credito_fornecedor','fornecedores',false,false,false),
('aplicar_escala_equipe','comissoes',false,false,false),
('aprovar_grupos_atendimento','atendimentos',false,false,false),
('aprovar_orcamento_interno','orcamentos',false,false,false),
('arquivar_fornecedor','fornecedores',false,false,false),
('arquivar_produto_estoque','estoque',false,false,false),
('atualizar_devolucao_fornecedor','compras',false,false,false),
('atualizar_lembretes_financeiros','financeiro',false,false,false),
('atualizar_mapa_ordem_servico','atendimentos',false,false,true),
('atualizar_pedido_site','site',false,false,false),
('autorizar_calculo_trajeto','agenda',false,false,false),
('autorizar_servico_pela_os','atendimentos',false,false,false),
('baixar_titulo_com_desconto_nota','financeiro',false,false,false),
('baixar_titulo_com_desconto_os','financeiro',false,false,false),
('baixar_titulo_com_restante','financeiro',false,false,false),
('baixar_titulo_financeiro','financeiro',false,false,false),
('buscar_cadastros_operacao','clientes',true,false,false),
('buscar_despesas_custeio','financeiro',true,false,false),
('buscar_documentos_qualidade','garantias',true,false,false),
('buscar_itens_nfe','compras',true,false,false),
('buscar_opcoes_analiticas','relatorios',true,false,false),
('buscar_origens_laudo','laudos',true,false,false),
('buscar_selecao_servicos','catalogo',true,false,true),
('cadastrar_veiculo_orcamento','orcamentos',false,false,false),
('cancelar_ajuste_apuracao','financeiro',false,false,false),
('cancelar_bloqueio_funcionario','agenda',false,false,false),
('cancelar_compra_estoque','compras',false,false,false),
('cancelar_horas_equipe','comissoes',false,false,false),
('cancelar_lancamento_dp','comissoes',false,false,false),
('cancelar_notinha','atendimentos',false,false,false),
('cancelar_orcamento','orcamentos',false,false,false),
('cancelar_proposta_assistente','integracoes',false,false,false),
('cancelar_serie_calendario','agenda',false,false,false),
('cancelar_titulo_financeiro','financeiro',false,false,false),
('combinar_pagamento_os','financeiro',false,false,false),
('combinar_pagamento_titulo','financeiro',false,false,false),
('compartilhar_atendimento_cliente','clientes',false,false,false),
('concluir_turno_assistente','integracoes',false,false,false),
('conferir_apuracao','financeiro',false,false,false),
('conferir_custeio_servico','financeiro',false,false,false),
('configurar_pesquisa_qualidade','garantias',false,false,false),
('configurar_planejamento_estoque','estoque',false,false,false),
('configurar_site','site',false,false,false),
('configurar_taxa_diagnostico','financeiro',false,false,false),
('confirmar_anexo_portabilidade','administracao',false,true,false),
('confirmar_assistente','integracoes',false,false,false),
('confirmar_foto_atendimento','arquivos',false,false,true),
('confirmar_foto_orcamento','arquivos',false,false,false),
('confirmar_foto_os','arquivos',false,false,true),
('confirmar_valor_recorrente','financeiro',false,false,false),
('consultar_acompanhamento_qualidade','garantias',true,false,false),
('consultar_alertas','administracao',true,false,false),
('consultar_analise_gerencial','relatorios',true,false,false),
('consultar_apuracao_completa','financeiro',true,false,false),
('consultar_assistente','integracoes',true,false,false),
('consultar_automacoes','integracoes',true,false,false),
('consultar_calendario_operacao','agenda',true,false,true),
('consultar_catalogo_fornecedor','compras',true,false,false),
('consultar_central_comissoes','comissoes',true,false,false),
('consultar_cobranca','administracao',true,true,false),
('consultar_cobranca_teste','administracao',true,true,false),
('consultar_cobrancas_contratos','contratos',true,false,false),
('consultar_cobrancas_pix','financeiro',true,false,false),
('consultar_comissoes','comissoes',true,false,false),
('consultar_comissoes_cursor','comissoes',true,false,false),
('consultar_compra_estoque','compras',true,false,false),
('consultar_conciliacao','financeiro',true,false,false),
('consultar_configuracoes_oficina','administracao',true,false,true),
('consultar_conta_cliente','contas_clientes',true,false,false),
('consultar_conta_financeira_cliente','contas_clientes',true,false,false),
('consultar_contas_clientes','contas_clientes',true,false,false),
('consultar_contas_financeiras','financeiro',true,false,false),
('consultar_contas_mensais_pendentes','financeiro',true,false,false),
('consultar_contas_recorrentes','financeiro',true,false,false),
('consultar_contratos','contratos',true,false,false),
('consultar_contribuicao_equipe','comissoes',true,false,false),
('consultar_cotacoes_compra','compras',true,false,false),
('consultar_creditos_titulo','contas_clientes',true,false,false),
('consultar_custeio_servico','financeiro',true,false,false),
('consultar_dados_empresa','administracao',true,true,false),
('consultar_demanda_equipe','comissoes',true,false,false),
('consultar_departamento_pessoal','comissoes',true,false,false),
('consultar_depositos_estoque','localizacao',true,false,false),
('consultar_detalhamento_apuracao','financeiro',true,false,false),
('consultar_detalhe_financeiro','financeiro',true,false,false),
('consultar_detalhes_atendimento','atendimentos',true,false,true),
('consultar_devolucoes_fornecedor','compras',true,false,false),
('consultar_distribuicao_agenda','agenda',true,false,false),
('consultar_equipe','administracao',true,true,false),
('consultar_etapas_execucao','atendimentos',true,false,true),
('consultar_evento_historico','historico',true,false,false),
('consultar_execucoes_aparelho','offline',true,false,false),
('consultar_ficha_cliente','clientes',true,false,false),
('consultar_ficha_servico','catalogo',true,false,false),
('consultar_financeiro','financeiro',true,false,false),
('consultar_financeiro_garantia','financeiro',true,false,false),
('consultar_financeiro_os','financeiro',true,false,false),
('consultar_gestao_funcionario','equipe',true,false,false),
('consultar_historico_gestao','historico',true,false,false),
('consultar_historico_importado','historico',true,false,false),
('consultar_historico_qualidade','garantias',true,false,false),
('consultar_identidade','administracao',true,false,true),
('consultar_item_fisico','localizacao',true,false,false),
('consultar_laudo','laudos',true,false,false),
('consultar_lembretes_financeiros','financeiro',true,false,false),
('consultar_lucro_cliente','financeiro',true,false,false),
('consultar_lucro_documento','financeiro',true,false,false),
('consultar_movimentacoes_estoque','estoque',true,false,false),
('consultar_movimentos_sem_extrato','financeiro',true,false,false),
('consultar_ocorrencias_servicos','atendimentos',true,false,false),
('consultar_oportunidades','oportunidades',true,false,false),
('consultar_orcamento','orcamentos',true,false,false),
('consultar_ordem_servico','atendimentos',true,false,true),
('consultar_origem_laudo','laudos',true,false,false),
('consultar_pagamentos_lista_os','financeiro',true,false,false),
('consultar_painel_financeiro','financeiro',true,false,false),
('consultar_parametros_custeio','financeiro',true,false,false),
('consultar_pedidos_compra','compras',true,false,false),
('consultar_produtividade','agenda',true,false,false),
('consultar_produtividade_periodo','agenda',true,false,true),
('consultar_produto_estoque','estoque',true,false,false),
('consultar_qualidade','garantias',true,false,false),
('consultar_qualificacoes_equipe','comissoes',true,false,false),
('consultar_recontatos_oleo','oportunidades',true,false,false),
('consultar_recursos_reserva','agenda',true,false,false),
('consultar_relatorio_financeiro','relatorios',true,false,false),
('consultar_relatorio_metas_equipe','comissoes',true,false,false),
('consultar_relatorio_oficina','relatorios',true,false,false),
('consultar_relatorios','relatorios',true,false,false),
('consultar_relatorios_gestao','relatorios',true,false,false),
('consultar_relatorios_servicos','relatorios',true,false,false),
('consultar_reservas_atendimento','atendimentos',true,false,false),
('consultar_restricoes_acesso','administracao',true,true,false),
('consultar_retiradas_qualidade','garantias',true,false,false),
('consultar_satisfacao_qualidade','garantias',true,false,false),
('consultar_servicos','atendimentos',true,false,false),
('consultar_sugestoes_ia','integracoes',true,false,false),
('consultar_suporte_empresa','administracao',true,true,false),
('consultar_taxa_diagnostico','financeiro',true,false,false),
('consultar_titulo_alerta','financeiro',true,false,false),
('consultar_transferencias_estoque','localizacao',true,false,false),
('consultar_unidades_deposito','localizacao',true,false,false),
('consultar_unidades_estoque','localizacao',true,false,false),
('consultar_versao_laudo','laudos',true,false,false),
('consultar_vinculo_analitico','relatorios',true,false,false),
('consultar_vinculo_localizacao','localizacao',true,false,false),
('converter_orcamento_em_os','orcamentos',false,false,false),
('corrigir_item_os','atendimentos',false,false,false),
('criar_atendimento_com_itens','atendimentos',false,false,false),
('criar_conta_parcelada','financeiro',false,false,false),
('criar_convite_equipe','administracao',false,true,false),
('criar_cotacao_compra','compras',false,false,false),
('criar_os_aguardando_orcamento','orcamentos',false,false,false),
('criar_os_pronta','atendimentos',false,false,false),
('criar_rascunho_servico_offline','offline',false,false,false),
('definir_acesso_portal','site',false,false,false),
('definir_arquivamento_cliente','clientes',false,false,false),
('definir_comissoes_os','comissoes',false,false,false),
('desvincular_custo_servico','financeiro',false,false,false),
('detalhar_conciliacao','financeiro',false,false,false),
('editar_identificacao_orcamento','orcamentos',false,false,false),
('editar_orcamento','orcamentos',false,false,false),
('emitir_notinha','atendimentos',false,false,false),
('emitir_notinha_detalhada','atendimentos',false,false,false),
('emitir_orcamento','orcamentos',false,false,false),
('encerrar_contrato','contratos',false,false,false),
('encerrar_pedido_compra','compras',false,false,false),
('encerrar_recontato_oleo','oportunidades',false,false,false),
('entregar_ordem_servico_com_pendencias','atendimentos',false,false,false),
('escolher_proposta_compra','compras',false,false,false),
('estornar_baixa_financeira','financeiro',false,false,false),
('estornar_movimentacao_estoque','estoque',false,false,false),
('estornar_recebimento_cliente','contas_clientes',false,false,false),
('estornar_transferencia_financeira','financeiro',false,false,false),
('excluir_alerta','administracao',false,false,false),
('excluir_alertas','administracao',false,false,false),
('excluir_orcamento','orcamentos',false,false,false),
('excluir_ordem_servico','atendimentos',false,false,false),
('exportar_apuracao_contabil','financeiro',false,false,false),
('exportar_dados_empresa','administracao',false,true,false),
('exportar_dados_titular','administracao',false,true,false),
('exportar_departamento_pessoal','comissoes',false,false,false),
('exportar_movimentos_contador','financeiro',false,false,false),
('faturar_atendimento_servico','financeiro',false,false,false),
('faturar_contrato','contratos',false,false,false),
('faturar_lote_contratos','contratos',false,false,false),
('gerar_comissao_atendimento','comissoes',false,false,false),
('gerar_link_orcamento','orcamentos',false,false,false),
('gerar_link_proposta_atendimento','orcamentos',false,false,false),
('gerar_pesquisa_qualidade','garantias',false,false,false),
('gerenciar_assinatura_calendario','agenda',false,false,false),
('historico_acompanhamento_qualidade','garantias',true,false,false),
('historico_contribuicao_equipe','comissoes',true,false,false),
('historico_financeiro','financeiro',true,false,false),
('historico_item_fisico','localizacao',true,false,false),
('importar_cadastros','catalogo',false,false,false),
('importar_catalogo_fornecedor','compras',false,false,false),
('importar_compra_nfe','compras',false,false,false),
('importar_extrato','financeiro',false,false,false),
('importar_pacote_empresa','administracao',false,true,false),
('informar_valor_conta_mensal','financeiro',false,false,false),
('iniciar_turno_assistente','integracoes',false,false,false),
('itens_do_pacote','atendimentos',true,false,false),
('lancar_comissao_avulsa','comissoes',false,false,false),
('lancar_departamento_pessoal','comissoes',false,false,false),
('listar_acompanhamentos_qualidade','garantias',true,false,false),
('listar_anexos_portabilidade','administracao',true,true,false),
('listar_bloqueios_funcionario','equipe',true,false,false),
('listar_catalogo_paginado','catalogo',true,false,true),
('listar_clientes','clientes',true,false,false),
('listar_compras_estoque','compras',true,false,false),
('listar_contas_clientes','contas_clientes',true,false,false),
('listar_contribuicoes_equipe','comissoes',true,false,false),
('listar_custeio_servicos','financeiro',true,false,false),
('listar_estoque','estoque',true,false,false),
('listar_fornecedores','fornecedores',true,false,false),
('listar_fotos_atendimento','arquivos',true,false,true),
('listar_fotos_orcamento','arquivos',true,false,false),
('listar_funcionarios','equipe',true,false,false),
('listar_itens_fisicos','localizacao',true,false,false),
('listar_laudos','laudos',true,false,false),
('listar_locais_fisicos','localizacao',true,false,false),
('listar_notinhas','atendimentos',true,false,false),
('listar_orcamentos','orcamentos',true,false,false),
('listar_orcamentos_gestao','orcamentos',true,false,false),
('listar_ordens_servico','atendimentos',true,false,true),
('listar_ordens_servico_gestao','atendimentos',true,false,true),
('listar_profissionais_agenda','agenda',true,false,false),
('listar_registros_funcionario','equipe',true,false,false),
('listar_series_calendario','agenda',true,false,false),
('listar_simulacoes_precos','financeiro',true,false,false),
('localizar_codigo_estoque','estoque',false,false,false),
('marcar_alertas_lidos','administracao',false,false,false),
('matriz_qualificacoes_equipe','comissoes',false,false,false),
('modelo_etapas_especialidade','atendimentos',true,false,true),
('modelo_funilaria','atendimentos',true,false,true),
('mover_ordem_no_mapa','atendimentos',false,false,true),
('movimentar_estoque','estoque',false,false,false),
('movimentar_estoque_deposito','localizacao',false,false,false),
('movimentar_itens_fisicos','localizacao',false,false,false),
('movimentar_unidades_estoque','localizacao',false,false,false),
('obter_exportacao_dp','comissoes',true,false,false),
('ocorrencia_da_analise','relatorios',false,false,false),
('opcoes_os_qualidade','garantias',true,false,false),
('operar_laudo','laudos',false,false,false),
('operar_mapa_rapido','atendimentos',false,false,true),
('operar_produtividade','agenda',false,false,false),
('pagar_comissoes_lote','comissoes',false,false,false),
('pagina_servicos','atendimentos',true,false,true),
('preparar_assistente','integracoes',false,false,false),
('preparar_etiqueta_estoque','localizacao',false,false,false),
('preparar_execucao_offline','offline',false,false,false),
('preparar_financeiro_os','financeiro',false,false,false),
('prever_escala_equipe','comissoes',true,false,false),
('prever_visitas_calendario','agenda',true,false,false),
('programar_agenda_calendario','agenda',false,false,false),
('programar_visitas_limpeza','agenda',false,false,false),
('publicar_produto_site','site',false,false,false),
('reabrir_atendimento_servico','atendimentos',false,false,false),
('receber_conta_cliente','contas_clientes',false,false,false),
('receber_pedido_com_pagamento','financeiro',false,false,false),
('receber_pedido_compra','compras',false,false,false),
('receber_pedido_deposito','localizacao',false,false,false),
('registrar_ajuste_apuracao','financeiro',false,false,false),
('registrar_anotacao_os','atendimentos',false,false,true),
('registrar_autorizacao_atendimento','atendimentos',false,false,false),
('registrar_autorizacao_orcamento','orcamentos',false,false,false),
('registrar_autorizacao_pela_os','atendimentos',false,false,false),
('registrar_bloqueio_funcionario','agenda',false,false,false),
('registrar_compra_com_pagamento','compras',false,false,false),
('registrar_compra_deposito','localizacao',false,false,false),
('registrar_compra_estoque','compras',false,false,false),
('registrar_conjunto_fisico','localizacao',false,false,false),
('registrar_consumo_contrato','contratos',false,false,false),
('registrar_contato_pesquisa','garantias',false,false,false),
('registrar_custo_servico','financeiro',false,false,false),
('registrar_desistencia_atendimento','atendimentos',false,false,false),
('registrar_evento_funcionario','equipe',false,false,false),
('registrar_horas_atendimento','atendimentos',false,false,false),
('registrar_horas_equipe','comissoes',false,false,false),
('registrar_parada_os','atendimentos',false,false,true),
('registrar_proposta_compra','compras',false,false,false),
('registrar_saldo_inicial_conta','financeiro',false,false,false),
('remover_foto_atendimento','arquivos',false,false,true),
('remover_foto_orcamento','arquivos',false,false,false),
('renovar_pesquisa_qualidade','garantias',false,false,false),
('repor_devolucao_fornecedor','compras',false,false,false),
('reservar_anexo_portabilidade','administracao',false,true,false),
('reservar_cobranca_pix','financeiro',false,false,false),
('reservar_estoque_atendimento','estoque',false,false,false),
('reservar_estoque_deposito','localizacao',false,false,false),
('reservar_foto_atendimento','arquivos',false,false,true),
('reservar_foto_orcamento','arquivos',false,false,false),
('reservar_foto_os','arquivos',false,false,true),
('reservar_foto_os_offline','offline',false,false,false),
('reservar_foto_servico_offline','offline',false,false,false),
('reservar_sugestao_ia','integracoes',false,false,false),
('resolver_aviso_incerto','administracao',false,false,false),
('resolver_conciliacao','financeiro',false,false,false),
('resolver_parada_os','atendimentos',false,false,true),
('restaurar_orcamento','orcamentos',false,false,false),
('restaurar_ordem_servico','atendimentos',false,false,false),
('resumo_catalogo','catalogo',true,false,true),
('resumo_contribuicao_equipe','comissoes',true,false,false),
('resumo_operacao_servicos','atendimentos',true,false,true),
('retirar_vinculo_analitico','relatorios',false,false,false),
('revisar_aviso','administracao',false,false,false),
('revisar_custos_financeiro','financeiro',false,false,false),
('revisar_orcamento','orcamentos',false,false,false),
('revogar_convite_equipe','administracao',false,true,false),
('revogar_links_proposta_atendimento','orcamentos',false,false,false),
('salvar_acompanhamento_qualidade','garantias',false,false,false),
('salvar_agenda_servico','agenda',false,false,false),
('salvar_atendimento_servico','atendimentos',false,false,false),
('salvar_ativo_agenda','agenda',false,false,false),
('salvar_atribuicao_equipe','comissoes',false,false,false),
('salvar_calendario_operacao','agenda',false,false,false),
('salvar_cliente','clientes',false,false,false),
('salvar_complemento_gestao','administracao',false,false,false),
('salvar_configuracao_dados','administracao',false,true,false),
('salvar_configuracoes_oficina','administracao',false,false,false),
('salvar_conta_financeira','financeiro',false,false,false),
('salvar_conta_recorrente','financeiro',false,false,false),
('salvar_contrato_preventivo','contratos',false,false,false),
('salvar_custo_item_documento','financeiro',false,false,false),
('salvar_deposito_estoque','localizacao',false,false,false),
('salvar_equipe_atendimento','equipe',false,false,false),
('salvar_especialidade_empresa','administracao',false,false,false),
('salvar_etapa_execucao','atendimentos',false,false,true),
('salvar_fornecedor','fornecedores',false,false,false),
('salvar_funcionario','equipe',false,false,false),
('salvar_gestao_funcionario','equipe',false,false,false),
('salvar_habilidade_equipe','comissoes',false,false,false),
('salvar_identidade','administracao',false,false,false),
('salvar_item_catalogo','catalogo',false,false,false),
('salvar_item_fisico','localizacao',false,false,false),
('salvar_item_os','atendimentos',false,false,true),
('salvar_itens_atendimento','atendimentos',false,false,false),
('salvar_itens_atendimento_nota','atendimentos',false,false,false),
('salvar_local_fisico','localizacao',false,false,false),
('salvar_meta_equipe','comissoes',false,false,false),
('salvar_objeto_atendimento','clientes',false,false,false),
('salvar_ocorrencia_qualidade','garantias',false,false,false),
('salvar_orcamento','orcamentos',false,false,false),
('salvar_ordem_servico','atendimentos',false,false,false),
('salvar_os_com_itens','atendimentos',false,false,false),
('salvar_parametros_custeio','financeiro',false,false,false),
('salvar_pedido_compra','compras',false,false,false),
('salvar_perfil_distribuicao','agenda',false,false,false),
('salvar_plano_apuracao','financeiro',false,false,false),
('salvar_produto_estoque','estoque',false,false,false),
('salvar_profissional_comissao','comissoes',false,false,false),
('salvar_qualidade_atendimento','garantias',false,false,false),
('salvar_qualificacao_equipe','comissoes',false,false,false),
('salvar_recurso_agenda','agenda',false,false,false),
('salvar_restricoes_acesso','administracao',false,true,false),
('salvar_servico_detalhado','catalogo',false,false,false),
('salvar_solicitacao_privacidade','administracao',false,true,false),
('salvar_titulo_financeiro','financeiro',false,false,false),
('salvar_vinculo_analitico','relatorios',false,false,false),
('simular_cobranca','administracao',false,true,false),
('simular_preco_servico','financeiro',false,false,false),
('sincronizar_contas_recorrentes','financeiro',false,false,false),
('sincronizar_documento_offline','offline',false,false,false),
('sincronizar_execucao_offline','offline',false,false,false),
('situacao_evento_funcionario','equipe',false,false,false),
('solicitar_pecas','site',false,false,false),
('sugerir_compras_estoque','compras',true,false,false),
('sugerir_tecnico_agenda','agenda',true,false,false),
('transferir_estoque','localizacao',false,false,false),
('transferir_financeiro','financeiro',false,false,false),
('vincular_catalogo_fornecedor','compras',false,false,false),
('vincular_estoque_item_os','estoque',false,false,false),
('vincular_itens_fisicos','localizacao',false,false,false);
insert into private.tabelas_acesso(nome,modulo) values
('acessos_portal_cliente','site'),
('acoes_agendadas','agenda'),
('acompanhamentos_comerciais','oportunidades'),
('acompanhamentos_qualidade','garantias'),
('adiamentos_lembretes_financeiros','financeiro'),
('agenda_atendimentos','agenda'),
('agenda_servicos','agenda'),
('ajustes_apuracao','financeiro'),
('alertas_lidos','administracao'),
('alocacoes_movimento_estoque','estoque'),
('anexos_orcamento','arquivos'),
('anexos_ordem_servico','arquivos'),
('anexos_portabilidade','arquivos'),
('apontamentos_tempo','administracao'),
('apropriacoes_custo','financeiro'),
('aprovacoes_orcamento','orcamentos'),
('arquivos','administracao'),
('assinaturas_calendario','agenda'),
('assinaturas_eventos','administracao'),
('assinaturas_oficina','administracao'),
('atendimentos_servicos','atendimentos'),
('ativos_agenda','agenda'),
('atribuicoes_equipe','comissoes'),
('avisos_automaticos','administracao'),
('baixas_financeiras','financeiro'),
('bloqueios_funcionario','equipe'),
('cadastros_oficina','administracao'),
('calendarios_operacao','agenda'),
('catalogo_fornecedor','compras'),
('chaves_api_integracao','integracoes'),
('clientes','clientes'),
('clientes_veiculos','clientes'),
('cobrancas_atendimento','financeiro'),
('cobrancas_pix','financeiro'),
('codigos_estoque','estoque'),
('comercial_atendimento','atendimentos'),
('comissoes_avulsas','comissoes'),
('comissoes_servico','comissoes'),
('complementos_gestao','administracao'),
('complementos_ordem_servico','atendimentos'),
('compras_estoque','compras'),
('conexoes_integracao','integracoes'),
('conexoes_whatsapp','integracoes'),
('conferencias_apuracao','financeiro'),
('conferencias_custeio','financeiro'),
('configuracao_dados_empresa','administracao'),
('configuracao_pesquisa_qualidade','garantias'),
('configuracoes_funcionario','equipe'),
('consumos_atendimento','atendimentos'),
('contas_cobranca','financeiro'),
('contas_financeiras','financeiro'),
('contas_mensais_pendentes','financeiro'),
('contas_recorrentes','financeiro'),
('contato_pesquisa_qualidade','garantias'),
('contratos_preventivos','contratos'),
('convites_equipe','administracao'),
('cotacoes_compra','compras'),
('depositos_estoque','localizacao'),
('devolucoes_fornecedor','compras'),
('documentos_orcamento','orcamentos'),
('entregas_evento','administracao'),
('equipe_atendimento','equipe'),
('estoque_produtos','estoque'),
('etapas_execucao_os','atendimentos'),
('etapas_producao','administracao'),
('eventos_atendimento','atendimentos'),
('eventos_cobranca_provedor','financeiro'),
('eventos_cobranca_teste','financeiro'),
('eventos_mensagem','integracoes'),
('eventos_negocio','administracao'),
('eventos_suprimentos','compras'),
('execucoes_automacao','integracoes'),
('execucoes_ia','integracoes'),
('execucoes_offline','offline'),
('exportacoes_departamento_pessoal','comissoes'),
('extratos_importados','financeiro'),
('fichas_servico_catalogo','catalogo'),
('fila_mensagens','integracoes'),
('fornecedores','fornecedores'),
('fotos_atendimento','arquivos'),
('fotos_servico_offline','offline'),
('funcionarios','equipe'),
('habilidades_equipe','comissoes'),
('historico_acompanhamento_qualidade','garantias'),
('historico_atribuicao_equipe','comissoes'),
('historico_complementos_gestao','administracao'),
('historico_conciliacao','financeiro'),
('historico_localizacao','administracao'),
('historico_ordem_servico','atendimentos'),
('historico_pesquisa_qualidade','garantias'),
('historico_qualidade','garantias'),
('historico_qualificacao_equipe','comissoes'),
('historico_vinculos_analiticos','relatorios'),
('horas_atendimento','atendimentos'),
('horas_producao_equipe','comissoes'),
('importacoes_catalogo_fornecedor','compras'),
('importacoes_oficina','administracao'),
('itens_atendimento_servico','atendimentos'),
('itens_catalogo','catalogo'),
('itens_compra_estoque','compras'),
('itens_fisicos','localizacao'),
('itens_nota_atendimento','atendimentos'),
('itens_orcamento','orcamentos'),
('itens_ordem_servico','atendimentos'),
('itens_pedido_compra','compras'),
('itens_pedido_pecas','site'),
('lancamentos_departamento_pessoal','comissoes'),
('laudos_eventos','laudos'),
('laudos_tecnicos','laudos'),
('laudos_versoes','laudos'),
('linhas_extrato','financeiro'),
('links_proposta_atendimento','orcamentos'),
('locais_fisicos','localizacao'),
('locais_oficina','atendimentos'),
('lotes_portabilidade','administracao'),
('manutencoes_programadas','administracao'),
('mapa_oficina','administracao'),
('membros_oficina','administracao'),
('metas_equipe','comissoes'),
('movimentacoes_estoque','estoque'),
('movimentos_credito_fornecedor','fornecedores'),
('notas_atendimento','atendimentos'),
('objetos_atendimento','clientes'),
('ocorrencias_da_analise','administracao'),
('ocorrencias_qualidade','garantias'),
('oficinas_cobranca_teste','financeiro'),
('operacoes_deposito','localizacao'),
('operacoes_localizacao','administracao'),
('orcamentos','orcamentos'),
('ordens_servico','atendimentos'),
('pacotes_servicos','atendimentos'),
('paradas_ordem_servico','atendimentos'),
('parametros_custeio','financeiro'),
('parcelamentos_financeiros','financeiro'),
('pedidos_compra','compras'),
('pedidos_pecas','site'),
('perfis_distribuicao','agenda'),
('pesquisas_qualidade','garantias'),
('plano_apuracao','financeiro'),
('planos_escala_equipe','comissoes'),
('preferencias_lembretes_financeiros','financeiro'),
('produtos_site','site'),
('profissionais_comissao','comissoes'),
('propostas_atendimento','atendimentos'),
('propostas_compra','compras'),
('qualidade_atendimento','garantias'),
('qualificacoes_equipe','comissoes'),
('recebimentos_pedido','administracao'),
('recontatos_oleo','oportunidades'),
('recursos_agenda','agenda'),
('registros_auditoria','historico'),
('registros_funcionario','equipe'),
('registros_importados','administracao'),
('reservas_estoque','estoque'),
('reservas_foto_offline','offline'),
('responsaveis_ordem_servico','atendimentos'),
('restricoes_acesso','administracao'),
('retornos_garantia','administracao'),
('saldos_deposito','localizacao'),
('series_calendario','agenda'),
('series_visitas_limpeza','agenda'),
('servicos_funcionario','equipe'),
('sessoes_assistente','integracoes'),
('simulacoes_precos','financeiro'),
('sites_oficina','site'),
('solicitacoes_privacidade','administracao'),
('taxas_diagnostico','administracao'),
('tentativas_entrega_evento','administracao'),
('tentativas_mensagem','administracao'),
('titulos_financeiros','financeiro'),
('tokens_acesso_orcamento','orcamentos'),
('transferencias_estoque','localizacao'),
('unidades_estoque','localizacao'),
('veiculos','clientes'),
('verificacoes_ordem_servico','atendimentos'),
('versoes_orcamento','orcamentos'),
('vinculos_analiticos','relatorios'),
('vinculos_conciliacao','financeiro'),
('vinculos_portabilidade','administracao'),
('vistorias_entrada','arquivos');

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

create or replace function public.consultar_meu_acesso() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 return (select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'nome',o.nome,'ramo',o.ramo,'especialidade',o.especialidade,'perfil',m.perfil,'padrao',m.empresa_padrao,
 'codigo_plano',s.codigo_plano,'nome_plano',p.nome,'situacao',s.situacao,'valido_ate',s.valido_ate,'funcionario_id',m.funcionario_id,
 'modulos',(select jsonb_object_agg(codigo,case when not private.acesso_area(o.id,codigo,false) then 'nenhum' when not private.acesso_area(o.id,codigo,true) then 'leitura' else 'padrao' end) from private.modulos_acesso),
 'recursos',(select coalesce(jsonb_agg(r.codigo order by r.codigo),'[]') from public.recursos r where private.has_feature(o.id,r.codigo) and private.acesso_area(o.id,private.modulo_recurso(r.codigo),false))) order by m.empresa_padrao desc,o.nome,o.id),'[]')
 from public.membros_oficina m join public.oficinas o on o.id=m.oficina_id left join public.assinaturas_oficina s on s.oficina_id=o.id left join public.planos p on p.codigo=s.codigo_plano
 where m.usuario_id=auth.uid() and m.ativo and o.arquivado_em is null);
end $$;
do $$declare def text;begin
 def:=pg_get_functiondef('public.salvar_restricoes_acesso(uuid,uuid,jsonb,integer)'::regprocedure);
 def:=replace(def,'e.key not in (''financeiro'',''relatorios'',''estoque'',''equipe'',''clientes'',''catalogo'',''orcamentos'',''agenda'',''arquivos'',''site'',''integracoes'',''atendimentos'',''administracao'')', 'not exists(select 1 from private.modulos_acesso m where m.codigo=e.key)');
 execute def;
end $$;

insert into private.operacoes_acesso values
 ('consultar_vinculos_equipe','administracao',true,false,false),
 ('vincular_acesso_funcionario','administracao',false,true,false),
 ('atribuir_responsavel_documento','atendimentos',false,false,false),
 ('consultar_mapa_acesso','atendimentos',true,false,true);
insert into private.operacoes_acesso values
 ('configurar_nova_empresa','administracao',false,true,false),
 ('configurar_nova_oficina','administracao',false,true,false),
 ('criar_oficina','administracao',false,true,false);

create function public.consultar_vinculos_equipe(p_oficina uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.conferir_operacao(p_oficina,'consultar_vinculos_equipe');
 return jsonb_build_object('membros',(select coalesce(jsonb_agg(jsonb_build_object('usuario_id',m.usuario_id,'nome',coalesce(f.nome,u.email),'email',u.email,'perfil',m.perfil,'funcionario_id',m.funcionario_id,'revisao',m.revisao)),'[]')
 from public.membros_oficina m join auth.users u on u.id=m.usuario_id left join public.funcionarios f on f.oficina_id=m.oficina_id and f.id=m.funcionario_id where m.oficina_id=p_oficina and m.ativo),
 'funcionarios',case when private.perfil_acesso(p_oficina)='owner' then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'nome',nome) order by nome),'[]') from public.funcionarios where oficina_id=p_oficina and ativo) else '[]'::jsonb end);
end $$;
create function public.vincular_acesso_funcionario(p_oficina uuid,p_usuario uuid,p_funcionario uuid,p_revisao integer) returns void language plpgsql security definer set search_path='' as $$
declare m public.membros_oficina;begin
 perform private.conferir_operacao(p_oficina,'vincular_acesso_funcionario');
 select * into m from public.membros_oficina where oficina_id=p_oficina and usuario_id=p_usuario and ativo and perfil<>'owner' for update;
 if not found then raise exception 'Selecione um funcionário ou gerente ativo desta empresa.' using errcode='42501';end if;
 if m.revisao is distinct from p_revisao then raise exception 'O acesso mudou. Atualize a lista.' using errcode='PT409';end if;
 if p_funcionario is not null and not exists(select 1 from public.funcionarios where oficina_id=p_oficina and id=p_funcionario and ativo) then raise exception 'Funcionário indisponível nesta empresa.' using errcode='42501';end if;
 update public.membros_oficina set funcionario_id=p_funcionario,revisao=revisao+1,atualizado_em=now() where oficina_id=p_oficina and usuario_id=p_usuario;
 insert into public.registros_auditoria(oficina_id,usuario_autor_id,tipo_autor,acao,tipo_entidade,entidade_id,correlacao_id) values(p_oficina,auth.uid(),'user','acesso.funcionario_vinculado','membro',p_usuario,gen_random_uuid());
end $$;
create function public.atribuir_responsavel_documento(p_oficina uuid,p_documento uuid,p_usuario uuid,p_revisao integer) returns void language plpgsql security definer set search_path='' as $$
declare nome text;n integer;begin
 perform private.conferir_operacao(p_oficina,'atribuir_responsavel_documento');
 if p_usuario is not null then
  select coalesce(f.nome,u.email) into nome from public.membros_oficina m join auth.users u on u.id=m.usuario_id left join public.funcionarios f on f.oficina_id=m.oficina_id and f.id=m.funcionario_id where m.oficina_id=p_oficina and m.usuario_id=p_usuario and m.ativo;
  if not found then raise exception 'Escolha um acesso ativo desta empresa.' using errcode='42501';end if;
 end if;
 update public.ordens_servico set responsavel_usuario_id=p_usuario,responsavel=nome,revisao=revisao+1,atualizado_em=now() where oficina_id=p_oficina and id=p_documento and revisao=p_revisao and arquivado_em is null;
 get diagnostics n=row_count;
 if n=0 then
  update public.atendimentos_servicos set responsavel_usuario_id=p_usuario,revisao=revisao+1 where oficina_id=p_oficina and id=p_documento and revisao=p_revisao;
  get diagnostics n=row_count;
 end if;
 if n=0 then raise exception 'Atendimento indisponível ou alterado. Atualize a ficha.' using errcode='PT409';end if;
 insert into public.registros_auditoria(oficina_id,usuario_autor_id,tipo_autor,acao,tipo_entidade,entidade_id,correlacao_id) values(p_oficina,auth.uid(),'user','atendimento.responsavel_alterado','atendimento',p_documento,gen_random_uuid());
end $$;
revoke all on function public.consultar_vinculos_equipe(uuid),public.vincular_acesso_funcionario(uuid,uuid,uuid,integer),public.atribuir_responsavel_documento(uuid,uuid,uuid,integer) from public,anon;
grant execute on function public.consultar_vinculos_equipe(uuid),public.vincular_acesso_funcionario(uuid,uuid,uuid,integer),public.atribuir_responsavel_documento(uuid,uuid,uuid,integer) to authenticated;
create function public.consultar_atalho_os(p_oficina uuid,p_os uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.conferir_chamada(p_oficina,'consultar_ordem_servico',jsonb_build_object('p_os',p_os));
 return (select jsonb_build_object('id',id,'revisao',revisao,'situacao',situacao,'tipo_servico',tipo_servico,'queixa_cliente',queixa_cliente,'diagnostico',diagnostico,'observacoes_internas',observacoes_internas,'resumo_cliente',resumo_cliente,'responsavel',responsavel,'prioridade',prioridade,'quilometragem_entrada',quilometragem_entrada,'quilometragem_saida',quilometragem_saida,'combustivel_percentual',combustivel_percentual,'pertences',pertences,'entrega_prevista_em',entrega_prevista_em,'condicoes_garantia',condicoes_garantia,'garantia_ate',garantia_ate,'checklist',checklist) from public.ordens_servico where oficina_id=p_oficina and id=p_os and arquivado_em is null);
end $$;
revoke all on function public.consultar_atalho_os(uuid,uuid) from public,anon;
grant execute on function public.consultar_atalho_os(uuid,uuid) to authenticated;
revoke all on function private.conferir_chamada(uuid,text,jsonb),private.documento_atribuido(uuid,uuid),private.cliente_atribuido(uuid,uuid),private.agenda_atribuida(uuid,jsonb),private.perfil_acesso(uuid),private.linha_area(uuid,text,boolean),private.redigir_dados_acesso(uuid,jsonb) from public,anon;
grant execute on function private.conferir_chamada(uuid,text,jsonb) to authenticated;
-- Funções usadas pelas RLS precisam ser executáveis; não expõem dados de negócio.
grant execute on function private.linha_area(uuid,text,boolean),private.acesso_area(uuid,text,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
