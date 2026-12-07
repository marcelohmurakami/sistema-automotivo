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
