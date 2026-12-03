begin;
set local lock_timeout='5s';

-- Receber dinheiro e liquidar documentos são fatos distintos. O caixa recebe
-- uma única baixa; a aplicação do crédito nunca cria uma segunda entrada.
create table private.recebimentos_cliente (
 id uuid primary key, oficina_id uuid not null, cliente_id uuid not null,
 titulo_id uuid not null unique, baixa_id uuid not null unique,
 valor_centavos bigint not null check(valor_centavos>0),
 data date not null, criado_em timestamptz not null default now(),
 estornado_em timestamptz, motivo_estorno text, autor uuid not null,
 unique(oficina_id,id),
 foreign key(oficina_id,cliente_id) references public.clientes(oficina_id,id),
 foreign key(oficina_id,titulo_id) references public.titulos_financeiros(oficina_id,id),
 foreign key(baixa_id) references public.baixas_financeiras(id)
);
create index recebimentos_cliente_saldo on private.recebimentos_cliente(oficina_id,cliente_id,data,criado_em,id) where estornado_em is null;
create table private.aplicacoes_credito_cliente (
 id uuid primary key default gen_random_uuid(), oficina_id uuid not null,
 recebimento_id uuid not null, titulo_id uuid not null,
 valor_centavos bigint not null check(valor_centavos>0),
 operacao_id uuid not null, criado_em timestamptz not null default now(),
 estornado_em timestamptz,
 foreign key(oficina_id,recebimento_id) references private.recebimentos_cliente(oficina_id,id),
 foreign key(oficina_id,titulo_id) references public.titulos_financeiros(oficina_id,id)
);
create index aplicacoes_credito_cliente_titulo on private.aplicacoes_credito_cliente(oficina_id,titulo_id) where estornado_em is null;
create index aplicacoes_credito_cliente_origem on private.aplicacoes_credito_cliente(recebimento_id) where estornado_em is null;
create table private.operacoes_conta_cliente (
 id uuid primary key, oficina_id uuid not null, cliente_id uuid not null,
 assinatura text not null, resultado jsonb not null,
 criado_em timestamptz not null default now(), autor uuid not null,
 foreign key(oficina_id,cliente_id) references public.clientes(oficina_id,id)
);
alter table private.recebimentos_cliente enable row level security;
alter table private.aplicacoes_credito_cliente enable row level security;
alter table private.operacoes_conta_cliente enable row level security;
revoke all on private.recebimentos_cliente,private.aplicacoes_credito_cliente,private.operacoes_conta_cliente from public,anon,authenticated;

alter table public.titulos_financeiros drop constraint titulos_financeiros_categoria_check;
alter table public.titulos_financeiros add constraint titulos_financeiros_categoria_check check(categoria in (
 'servicos','outras_receitas','pecas_externas','pessoal','aluguel','agua_luz','impostos','terceiros','outras_despesas','compra_estoque','aporte','retirada','saldo_inicial','transferencia','adiantamento_cliente'));
alter table public.titulos_financeiros drop constraint titulos_financeiros_check;
alter table public.titulos_financeiros add constraint titulos_financeiros_check check(not automatico or
 (natureza='receber' and ((ordem_servico_id is not null and categoria='servicos') or (ordem_servico_id is null and categoria='adiantamento_cliente'))));

-- Mantém o saldo canônico, incluindo pagamentos importados já existentes.
do $$declare s text; n text; begin
 s:=pg_get_viewdef('private.financeiro_saldos'::regclass,true);
 n:=replace(s,'COALESCE(b.baixado, 0::numeric)','(COALESCE(b.baixado, 0::numeric) + COALESCE(cc.valor,0))');
 if n=s then raise exception 'Contrato financeiro_saldos mudou';end if;
 n:=replace(n,'t.credito_fornecedor_centavos','t.credito_fornecedor_centavos, coalesce(cc.valor,0)::bigint as credito_cliente_centavos');
 n:=regexp_replace(n,';\s*$','')||' left join lateral (select sum(a.valor_centavos) valor from private.aplicacoes_credito_cliente a where a.oficina_id=t.oficina_id and a.titulo_id=t.id and a.estornado_em is null) cc on true';
 execute 'create or replace view private.financeiro_saldos as '||n;
end $$;

create view private.documentos_conta_cliente as
 select t.*,o.cliente_id,o.id documento_id,'os'::text documento_tipo,o.numero,
 coalesce(o.data_servico,(o.recebido_em at time zone 'America/Sao_Paulo')::date,t.competencia) data_documento,
 coalesce(o.dados_veiculo->>'modelo','') detalhe
 from private.financeiro_saldos t join public.ordens_servico o on o.oficina_id=t.oficina_id and o.id=t.ordem_servico_id
 where t.natureza='receber' and t.cancelado_em is null and not t.provisorio and t.transferencia_id is null and o.situacao<>'cancelled'
 union all
 select t.*,a.cliente_id,a.id,'atendimento',a.numero,coalesce(a.data_servico,t.competencia),a.titulo
 from private.financeiro_saldos t join public.cobrancas_atendimento c on c.oficina_id=t.oficina_id and c.titulo_id=t.id
 join public.atendimentos_servicos a on a.oficina_id=c.oficina_id and a.id=c.atendimento_id
 where t.natureza='receber' and t.cancelado_em is null and not t.provisorio and t.transferencia_id is null and a.situacao<>'cancelado' and coalesce(a.dados->>'documento','ordem')='ordem';

create function private.saldo_conta_cliente(w uuid,c uuid) returns bigint language sql stable set search_path='' as $$
 select coalesce(sum(r.valor_centavos-coalesce(a.usado,0)),0)::bigint from private.recebimentos_cliente r
 left join lateral(select sum(valor_centavos) usado from private.aplicacoes_credito_cliente where recebimento_id=r.id and estornado_em is null) a on true
 where r.oficina_id=w and r.cliente_id=c and r.estornado_em is null;
$$;
create function private.exigir_conta_cliente(w uuid,c uuid default null,escrita boolean default false) returns void language plpgsql set search_path='' as $$
begin
 perform private.exigir_financeiro(w);
 perform private.conferir_operacao(w,case when escrita then 'baixar_titulo_financeiro' else 'consultar_financeiro' end);
 perform private.conferir_operacao(w,'consultar_cliente');
 perform private.conferir_operacao(w,'consultar_ordem_servico');
 if c is not null and not exists(select 1 from public.clientes where oficina_id=w and id=c) then raise exception 'Cliente indisponível nesta empresa.' using errcode='42501';end if;
end $$;
create function private.assinatura_conta_cliente(w uuid,c uuid) returns text language sql stable set search_path='' as $$
 select md5(jsonb_build_array(private.saldo_conta_cliente(w,c),coalesce((select jsonb_agg(jsonb_build_array(id,valor_centavos,baixado_centavos,data_documento) order by id) from private.documentos_conta_cliente where oficina_id=w and cliente_id=c),'[]'::jsonb))::text);
$$;

create function public.consultar_conta_cliente(p_oficina uuid,p_cliente uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;begin
 perform private.exigir_conta_cliente(p_oficina,p_cliente);
 select jsonb_build_object('cliente',jsonb_build_object('id',c.id,'nome',c.nome),'credito_centavos',private.saldo_conta_cliente(p_oficina,p_cliente),
 'assinatura',private.assinatura_conta_cliente(p_oficina,p_cliente),
 'aberto_centavos',coalesce((select sum(greatest(aberto_centavos,0)) from private.documentos_conta_cliente where oficina_id=p_oficina and cliente_id=p_cliente),0),
 'documentos',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'documento_id',d.documento_id,'tipo',d.documento_tipo,'numero',d.numero,'data',d.data_documento,'descricao',d.detalhe,'total_centavos',d.valor_centavos,'pago_centavos',d.baixado_centavos,'aberto_centavos',greatest(d.aberto_centavos,0),'credito_centavos',d.credito_cliente_centavos) order by d.data_documento,d.numero,d.id) from private.documentos_conta_cliente d where d.oficina_id=p_oficina and d.cliente_id=p_cliente),'[]'::jsonb),
 'recebimentos',coalesce((select jsonb_agg(to_jsonb(x) order by x.criado_em desc,x.id) from (
 select r.id,r.data,r.criado_em,r.valor_centavos,r.estornado_em,r.motivo_estorno,b.conta,b.forma,b.observacao,
 coalesce((select sum(a.valor_centavos) from private.aplicacoes_credito_cliente a where a.recebimento_id=r.id and a.estornado_em is null),0)::bigint aplicado_centavos,
 coalesce((select jsonb_agg(jsonb_build_object('titulo_id',a.titulo_id,'valor_centavos',a.valor_centavos,'data',a.criado_em,'estornado_em',a.estornado_em,'descricao',t.descricao) order by a.criado_em,a.id) from private.aplicacoes_credito_cliente a join public.titulos_financeiros t on t.id=a.titulo_id where a.recebimento_id=r.id),'[]'::jsonb) aplicacoes
 from private.recebimentos_cliente r join public.baixas_financeiras b on b.id=r.baixa_id where r.oficina_id=p_oficina and r.cliente_id=p_cliente order by r.criado_em desc,r.id limit 100)x),'[]'::jsonb)) into r
 from public.clientes c where c.oficina_id=p_oficina and c.id=p_cliente;
 return r;
end $$;

create function public.listar_contas_clientes(p_oficina uuid,p_busca text default '',p_filtro text default 'saldo',p_pagina integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.exigir_conta_cliente(p_oficina);
 if p_filtro not in ('saldo','abertas','credito','todas') or p_pagina not between 0 and 100000 or length(p_busca)>120 then raise exception 'Confira os filtros.' using errcode='22023';end if;
 return (with devedores as (select cliente_id,sum(greatest(aberto_centavos,0))::bigint aberto,count(*) filter(where aberto_centavos>0) documentos from private.documentos_conta_cliente where oficina_id=p_oficina group by cliente_id),
 creditos as (select r.cliente_id,sum(r.valor_centavos-coalesce(a.usado,0))::bigint credito from private.recebimentos_cliente r left join lateral(select sum(valor_centavos) usado from private.aplicacoes_credito_cliente where recebimento_id=r.id and estornado_em is null)a on true where r.oficina_id=p_oficina and r.estornado_em is null group by r.cliente_id),
 elegiveis as materialized(select c.id,c.nome,coalesce(d.aberto,0) aberto_centavos,coalesce(k.credito,0) credito_centavos,coalesce(d.documentos,0) documentos from public.clientes c left join devedores d on d.cliente_id=c.id left join creditos k on k.cliente_id=c.id where c.oficina_id=p_oficina and (c.nome ilike '%'||p_busca||'%' or c.telefone_e164 ilike '%'||p_busca||'%') and
 (p_filtro='todas' or p_filtro='saldo' and (coalesce(d.aberto,0)>0 or coalesce(k.credito,0)>0) or p_filtro='abertas' and d.aberto>0 or p_filtro='credito' and k.credito>0)),
 pagina as(select * from elegiveis order by nome,id limit 30 offset p_pagina*30)
 select jsonb_build_object('total',(select count(*) from elegiveis),'itens',coalesce((select jsonb_agg(to_jsonb(p) order by nome,id) from pagina p),'[]'::jsonb)));
end $$;

create function private.aplicar_conta_cliente(w uuid,c uuid,operacao uuid,selecionados uuid[] default null) returns bigint language plpgsql set search_path='' as $$
declare d record;r record;valor bigint;restante bigint;usado bigint:=0;begin
 perform pg_advisory_xact_lock(hashtextextended('conta-cliente:'||w||':'||c,0));
 -- A mesma ordem das funções existentes: documento, depois cobrança.
 for d in select * from private.documentos_conta_cliente where oficina_id=w and cliente_id=c order by id loop
  perform private.travar_financeiro_os(w,d.id);
  if d.documento_tipo='atendimento' then perform 1 from public.atendimentos_servicos where id=d.documento_id for update;end if;
  perform 1 from public.titulos_financeiros where id=d.id for update;
 end loop;
 for d in select * from private.documentos_conta_cliente where oficina_id=w and cliente_id=c and aberto_centavos>0 and (selecionados is null or id=any(selecionados)) order by data_documento,numero,id loop
  restante:=d.aberto_centavos;
  for r in select x.*,x.valor_centavos-coalesce(a.usado,0) disponivel from private.recebimentos_cliente x left join lateral(select sum(valor_centavos) usado from private.aplicacoes_credito_cliente where recebimento_id=x.id and estornado_em is null)a on true where x.oficina_id=w and x.cliente_id=c and x.estornado_em is null and x.valor_centavos>coalesce(a.usado,0) order by x.data,x.criado_em,x.id loop
   valor:=least(restante,r.disponivel);if valor<=0 then exit;end if;
   insert into private.aplicacoes_credito_cliente(oficina_id,recebimento_id,titulo_id,valor_centavos,operacao_id) values(w,r.id,d.id,valor,operacao);
   restante:=restante-valor;usado:=usado+valor;
  end loop;
  if restante<d.aberto_centavos then update public.titulos_financeiros set revisao=revisao+1 where id=d.id;end if;
 end loop;
 return usado;
end $$;

create function public.receber_conta_cliente(p_oficina uuid,p_cliente uuid,p_chave uuid,p_valor bigint,p_data date,p_conta text,p_forma text,p_taxa bigint,p_observacao text,p_selecionados uuid[],p_assinatura text) returns jsonb language plpgsql security definer set search_path='' as $$
declare assinatura text;anterior private.operacoes_conta_cliente;titulo uuid;baixa uuid;resultado jsonb;d record;begin
 perform private.exigir_conta_cliente(p_oficina,p_cliente,true);
 if p_chave is null or p_valor is null or p_valor not between 0 and 10000000000 or p_taxa is null or p_taxa<0 or (p_valor=0 and p_taxa<>0) or (p_valor>0 and p_taxa>=p_valor) or p_data is null or not isfinite(p_data) or p_data>(now() at time zone 'America/Sao_Paulo')::date or length(coalesce(p_observacao,''))>2000 or (p_selecionados is not null and (cardinality(p_selecionados)=0 or cardinality(p_selecionados)>500 or array_position(p_selecionados,null) is not null)) then raise exception 'Confira valor, data e documentos selecionados.' using errcode='22023';end if;
 if p_taxa>0 and p_forma not in ('credito','debito') then raise exception 'Taxa disponível apenas para cartão.' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('conta-cliente:'||p_oficina||':'||p_cliente,0));
 assinatura:=md5(jsonb_build_array(p_oficina,p_cliente,p_valor,p_data,p_conta,p_forma,p_taxa,coalesce(p_observacao,''),p_selecionados)::text);
 select * into anterior from private.operacoes_conta_cliente where id=p_chave;
 if found then if anterior.oficina_id<>p_oficina or anterior.cliente_id<>p_cliente or anterior.assinatura<>assinatura then raise exception 'Este envio já foi usado com outros dados.' using errcode='PT409';end if;return anterior.resultado;end if;
 for d in select * from private.documentos_conta_cliente where oficina_id=p_oficina and cliente_id=p_cliente order by id loop
  perform private.travar_financeiro_os(p_oficina,d.id);
  if d.documento_tipo='atendimento' then perform 1 from public.atendimentos_servicos where id=d.documento_id for update;end if;
  perform 1 from public.titulos_financeiros where id=d.id for update;
 end loop;
 if p_assinatura is distinct from private.assinatura_conta_cliente(p_oficina,p_cliente) then raise exception 'A conta mudou. Confira os valores atualizados antes de confirmar.' using errcode='PT409';end if;
 if p_selecionados is not null and exists(select 1 from unnest(p_selecionados) x where not exists(select 1 from private.documentos_conta_cliente doc where doc.oficina_id=p_oficina and doc.cliente_id=p_cliente and doc.id=x and doc.aberto_centavos>0)) then raise exception 'Selecione somente cobranças em aberto deste cliente.' using errcode='22023';end if;
 if p_valor=0 and private.saldo_conta_cliente(p_oficina,p_cliente)=0 then raise exception 'Informe o valor recebido.' using errcode='22023';end if;
 if p_valor>0 then
  titulo:=gen_random_uuid();
  insert into public.titulos_financeiros(id,oficina_id,natureza,descricao,categoria,valor_centavos,competencia,vencimento,pessoa,automatico,criado_por)
  select titulo,p_oficina,'receber','Recebimento na conta · '||left(nome,150),'adiantamento_cliente',p_valor,p_data,p_data,left(nome,200),true,auth.uid() from public.clientes where oficina_id=p_oficina and id=p_cliente;
  baixa:=public.baixar_titulo_financeiro(p_oficina,titulo,p_chave,p_valor,p_taxa,p_data,p_conta,p_forma,coalesce(p_observacao,''));
  insert into private.recebimentos_cliente(id,oficina_id,cliente_id,titulo_id,baixa_id,valor_centavos,data,autor) values(p_chave,p_oficina,p_cliente,titulo,baixa,p_valor,p_data,auth.uid());
 end if;
 perform private.aplicar_conta_cliente(p_oficina,p_cliente,p_chave,p_selecionados);
 resultado:=public.consultar_conta_cliente(p_oficina,p_cliente);
 insert into private.operacoes_conta_cliente(id,oficina_id,cliente_id,assinatura,resultado,autor) values(p_chave,p_oficina,p_cliente,assinatura,resultado,auth.uid());
 return resultado;
end $$;

-- Crédito futuro é consumido quando a cobrança passa a existir. Alterações de
-- revisão feitas pela aplicação de crédito não disparam este gatilho novamente.
create function private.aplicar_credito_nova_cobranca() returns trigger language plpgsql security definer set search_path='' as $$
declare c uuid;w uuid;begin
 w:=new.oficina_id;
 if tg_table_name='cobrancas_atendimento' then select cliente_id into c from public.atendimentos_servicos where oficina_id=w and id=new.atendimento_id;
 else
  if new.natureza<>'receber' or new.provisorio or new.cancelado_em is not null then return new;end if;
  if tg_op='UPDATE' and not old.provisorio then return new;end if;
  select cliente_id into c from public.ordens_servico where oficina_id=w and id=new.ordem_servico_id;
  if c is null then select a.cliente_id into c from public.cobrancas_atendimento b join public.atendimentos_servicos a on a.oficina_id=b.oficina_id and a.id=b.atendimento_id where b.oficina_id=w and b.titulo_id=new.id;end if;
 end if;
 if c is not null and private.saldo_conta_cliente(w,c)>0 then perform private.aplicar_conta_cliente(w,c,gen_random_uuid());end if;
 return new;
end $$;
create trigger conta_cliente_nova_cobranca after insert or update of provisorio on public.titulos_financeiros for each row execute function private.aplicar_credito_nova_cobranca();
create trigger conta_cliente_cobranca_atendimento after insert on public.cobrancas_atendimento for each row execute function private.aplicar_credito_nova_cobranca();

alter function public.estornar_baixa_financeira(uuid,uuid,date,text) rename to estornar_baixa_financeira_base_conta;
alter function public.estornar_baixa_financeira_base_conta(uuid,uuid,date,text) set schema private;
revoke all on function private.estornar_baixa_financeira_base_conta(uuid,uuid,date,text) from public,anon,authenticated;
create function public.estornar_baixa_financeira(p_oficina uuid,p_baixa uuid,p_data date,p_motivo text) returns uuid language plpgsql security definer set search_path='' as $$
declare r private.recebimentos_cliente;x uuid;d record;begin
 perform private.exigir_financeiro(p_oficina);
 select * into r from private.recebimentos_cliente where oficina_id=p_oficina and baixa_id=p_baixa;
 if not found then return private.estornar_baixa_financeira_base_conta(p_oficina,p_baixa,p_data,p_motivo);end if;
 perform private.exigir_conta_cliente(p_oficina,r.cliente_id,true);
 perform pg_advisory_xact_lock(hashtextextended('conta-cliente:'||p_oficina||':'||r.cliente_id,0));
 for d in select distinct titulo_id from private.aplicacoes_credito_cliente where recebimento_id=r.id order by titulo_id loop
  perform private.travar_financeiro_os(p_oficina,d.titulo_id);
  perform 1 from public.titulos_financeiros where id=d.titulo_id for update;
 end loop;
 x:=private.estornar_baixa_financeira_base_conta(p_oficina,p_baixa,p_data,p_motivo);
 update private.aplicacoes_credito_cliente set estornado_em=coalesce(estornado_em,now()) where recebimento_id=r.id;
 update private.recebimentos_cliente set estornado_em=coalesce(estornado_em,now()),motivo_estorno=coalesce(motivo_estorno,p_motivo) where id=r.id;
 update public.titulos_financeiros set cancelado_em=coalesce(cancelado_em,now()),motivo_cancelamento=p_motivo where id=r.titulo_id;
 return x;
end $$;
create function public.estornar_recebimento_cliente(p_oficina uuid,p_recebimento uuid,p_data date,p_motivo text) returns void language plpgsql security definer set search_path='' as $$
declare r private.recebimentos_cliente;begin
 select * into r from private.recebimentos_cliente where oficina_id=p_oficina and id=p_recebimento;
 if not found then raise exception 'Recebimento indisponível.' using errcode='42501';end if;
 perform public.estornar_baixa_financeira(p_oficina,r.baixa_id,p_data,p_motivo);
end $$;

-- A coluna da lista deve usar o mesmo saldo do resumo, incluindo valores
-- importados e crédito aplicado, mantendo apenas uma requisição por página.
create or replace function public.consultar_pagamentos_lista_os(p_oficina uuid,p_ordens uuid[]) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare o record;t jsonb;r jsonb:='[]';begin
 if p_ordens is null or cardinality(p_ordens)=0 then return r;end if;
 if cardinality(p_ordens)>24 or array_position(p_ordens,null) is not null then raise exception 'Consulte no máximo 24 OS por página.' using errcode='22023';end if;
 perform public.consultar_financeiro_os(p_oficina,p_ordens[1]);
 for o in select id,total_centavos from public.ordens_servico where oficina_id=p_oficina and id=any(p_ordens) and situacao='delivered' loop
  t:=public.consultar_financeiro_os(p_oficina,o.id);
  r:=r||jsonb_build_array(jsonb_build_object('id',o.id,'valor_centavos',coalesce((t->>'valor_centavos')::bigint,o.total_centavos),'baixado_centavos',coalesce((t->>'baixado_centavos')::bigint,0),'cancelado_em',null));
 end loop;return r;
end $$;

create function public.consultar_creditos_titulo(p_oficina uuid,p_titulo uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.exigir_conta_cliente(p_oficina);
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'cliente_id',r.cliente_id,'recebimento_id',r.id,'valor_centavos',a.valor_centavos,'recebido_em',r.data,'aplicado_em',a.criado_em,'conta',b.conta,'forma',b.forma) order by a.criado_em desc,a.id)
 from private.aplicacoes_credito_cliente a join private.recebimentos_cliente r on r.id=a.recebimento_id join public.baixas_financeiras b on b.id=r.baixa_id
 where a.oficina_id=p_oficina and a.titulo_id=p_titulo and a.estornado_em is null),'[]'::jsonb);
end $$;
revoke all on function public.consultar_creditos_titulo(uuid,uuid) from public,anon;
grant execute on function public.consultar_creditos_titulo(uuid,uuid) to authenticated;

revoke all on function private.saldo_conta_cliente(uuid,uuid),private.exigir_conta_cliente(uuid,uuid,boolean),private.assinatura_conta_cliente(uuid,uuid),private.aplicar_conta_cliente(uuid,uuid,uuid,uuid[]),private.aplicar_credito_nova_cobranca() from public,anon,authenticated;
revoke all on function public.consultar_conta_cliente(uuid,uuid),public.listar_contas_clientes(uuid,text,text,integer),public.receber_conta_cliente(uuid,uuid,uuid,bigint,date,text,text,bigint,text,uuid[],text),public.estornar_recebimento_cliente(uuid,uuid,date,text),public.estornar_baixa_financeira(uuid,uuid,date,text) from public,anon;
grant execute on function public.consultar_conta_cliente(uuid,uuid),public.listar_contas_clientes(uuid,text,text,integer),public.receber_conta_cliente(uuid,uuid,uuid,bigint,date,text,text,bigint,text,uuid[],text),public.estornar_recebimento_cliente(uuid,uuid,date,text),public.estornar_baixa_financeira(uuid,uuid,date,text) to authenticated;
-- Uma taxa cobrada no recebimento aparece no custo de cada OS pela parcela
-- efetivamente abatida. O arredondamento acumulado conserva os centavos.
alter function private.fontes_brutas_custeio(uuid,uuid) rename to fontes_brutas_antes_conta_cliente;
create function private.fontes_brutas_custeio(w uuid,d uuid)
returns table(chave text,categoria text,descricao text,valor bigint,financeiro boolean,pendente boolean)
language sql stable set search_path='' as $$
 select * from private.fontes_brutas_antes_conta_cliente(w,d)
 union all
 select 'taxa-conta:'||a.id,'impostos','Taxa de recebimento pela conta do cliente',
 (round(a.acumulado*b.taxa_centavos/r.valor_centavos)-round((a.acumulado-a.valor_centavos)*b.taxa_centavos/r.valor_centavos))::bigint,true,false
 from (select x.*,sum(x.valor_centavos) over(partition by x.recebimento_id order by x.criado_em,x.id) acumulado
       from private.aplicacoes_credito_cliente x where x.oficina_id=w and x.estornado_em is null) a
 join private.recebimentos_cliente r on r.id=a.recebimento_id and r.estornado_em is null
 join public.baixas_financeiras b on b.id=r.baixa_id and b.taxa_centavos>0
 join public.titulos_financeiros t on t.id=a.titulo_id
 where t.ordem_servico_id=d or exists(select 1 from public.cobrancas_atendimento c where c.oficina_id=w and c.atendimento_id=d and c.titulo_id=t.id);
$$;
revoke all on function private.fontes_brutas_antes_conta_cliente(uuid,uuid),private.fontes_brutas_custeio(uuid,uuid) from public,anon,authenticated;

-- Uma edição nunca pode apagar crédito já aplicado ou trocar seu destinatário.
-- Cancelar a cobrança devolve o crédito à conta, sem alterar o caixa novamente.
create function private.proteger_credito_cliente_titulo() returns trigger language plpgsql security definer set search_path='' as $$
declare pago bigint;c uuid;begin
 if not exists(select 1 from private.aplicacoes_credito_cliente where titulo_id=old.id and estornado_em is null) then return new;end if;
 for c in select distinct r.cliente_id from private.aplicacoes_credito_cliente a join private.recebimentos_cliente r on r.id=a.recebimento_id where a.titulo_id=old.id and a.estornado_em is null order by r.cliente_id loop
  perform pg_advisory_xact_lock(hashtextextended('conta-cliente:'||old.oficina_id||':'||c,0));
 end loop;
 if new.oficina_id<>old.oficina_id or new.ordem_servico_id is distinct from old.ordem_servico_id or new.natureza<>old.natureza then raise exception 'Desfaça os abatimentos na conta do cliente antes de alterar o vínculo da cobrança.' using errcode='23514';end if;
 if old.cancelado_em is null and new.cancelado_em is not null then
  update private.aplicacoes_credito_cliente set estornado_em=now() where titulo_id=old.id and estornado_em is null;
 elsif new.valor_centavos<old.valor_centavos then
  select baixado_centavos into pago from private.financeiro_saldos where id=old.id;
  if new.valor_centavos<pago then raise exception 'O valor não pode ficar abaixo do que já foi pago, incluindo crédito da conta do cliente.' using errcode='23514';end if;
 end if;
 return new;
end $$;
create trigger proteger_credito_cliente_titulo before update of valor_centavos,cancelado_em,ordem_servico_id,natureza,oficina_id on public.titulos_financeiros for each row execute function private.proteger_credito_cliente_titulo();
revoke all on function private.proteger_credito_cliente_titulo() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
