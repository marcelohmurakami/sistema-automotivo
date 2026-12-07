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
