-- Achados reproduzidos em empresas fictícias da bancada de permissões.
-- Preserva assinaturas, saldos, registros e as regras de isolamento/MFA.
begin;

-- Esta operação apenas retorna configurações, produtos, pedidos e acessos.
update private.operacoes_acesso set leitura=true where nome='administrar_site';

do $patch$ declare def text; begin
 def:=pg_get_functiondef('private.redigir_dados_acesso(uuid,jsonb)'::regprocedure);
 if position('if padrao=''(?!)'' then return d;end if;' in def)=0 then raise exception 'Formato inesperado da redação de dados';end if;
 def:=replace(def,'if padrao=''(?!)'' then return d;end if;',
 'if not private.acesso_area(w,''arquivos'') then padrao:=padrao||''|^(fotos|anexos|arquivos)$'';end if; if padrao=''(?!)'' then return d;end if;');
 execute def;

 def:=pg_get_functiondef('private.acesso_consultar_painel_financeiro(uuid,date,date,text,text,text,integer,uuid,uuid)'::regprocedure);
 if position('perform public.sincronizar_contas_recorrentes(p_oficina);' in def)=0 then raise exception 'Sincronização financeira não encontrada';end if;
 def:=replace(def,'perform public.sincronizar_contas_recorrentes(p_oficina);',
 'if private.acesso_area(p_oficina,''financeiro'',true) then perform public.sincronizar_contas_recorrentes(p_oficina);end if;');
 execute def;

 -- A identidade usada no cabeçalho e na impressão é leitura operacional.
 -- Não concede edição das configurações nem consulta aos demais dados de gestão.
 def:=pg_get_functiondef('private.conferir_operacao(uuid,text)'::regprocedure);
 if position('select * into op from private.operacoes_acesso' in def)=0 then raise exception 'Validação de operação não encontrada';end if;
 def:=replace(def,'select * into op from private.operacoes_acesso',
 'if nome=''consultar_identidade'' and (private.acesso_area(w,''atendimentos'') or private.acesso_area(w,''orcamentos'')) then return;end if; select * into op from private.operacoes_acesso');
 execute def;

 -- OS e orçamento de assistência compartilham a tabela, mas não a permissão.
 -- A mesma função já participa dos filtros anteriores à paginação/contagem.
 def:=pg_get_functiondef('private.documento_atribuido(uuid,uuid)'::regprocedure);
 if position('if perfil<>''staff'' then return true;end if;' in def)=0 then raise exception 'Filtro de documento não encontrado';end if;
 def:=replace(def,'if perfil<>''staff'' then return true;end if;',
 'if not private.acesso_area(w,''orcamentos'') and exists(select 1 from public.atendimentos_servicos a where a.oficina_id=w and a.id=doc and a.dados->>''documento''=''orcamento'') then return false;end if; if perfil<>''staff'' then return true;end if;');
 execute def;

 def:=pg_get_functiondef('private.conferir_chamada(uuid,text,jsonb)'::regprocedure);
 if position('perform private.conferir_operacao(w,nome);' in def)=0 then raise exception 'Validação de chamada não encontrada';end if;
 def:=replace(def,'perform private.conferir_operacao(w,nome);', $inserir$
 perform private.conferir_operacao(w,nome);
 if nome='pagina_servicos' and args->'p_filtros'->>'documento'='orcamento' and not private.acesso_area(w,'orcamentos') then
  raise exception 'Orçamentos indisponíveis para este acesso.' using errcode='42501';
 end if;
 doc:=coalesce(args->>'p_atendimento',case when nome in ('salvar_atendimento_servico','criar_atendimento_com_itens') then args->>'p_id' end)::uuid;
 if (doc is not null and exists(select 1 from public.atendimentos_servicos a where a.oficina_id=w and a.id=doc and a.dados->>'documento'='orcamento'))
 or (nome in ('salvar_atendimento_servico','criar_atendimento_com_itens') and args->'p_dados'->'dados'->>'documento'='orcamento') then
  if not private.acesso_area(w,'orcamentos',coalesce((select not o.leitura from private.operacoes_acesso o where o.nome=conferir_chamada.nome),true)) then
   raise exception 'Orçamentos indisponíveis para este acesso.' using errcode='42501';
  end if;
 end if;
 $inserir$);
 execute def;
end $patch$;

notify pgrst,'reload schema';
commit;
