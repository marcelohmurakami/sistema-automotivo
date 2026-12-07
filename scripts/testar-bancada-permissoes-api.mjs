import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {pasta,ler,salvar,conexoes,autenticar,nivelEsperado,modulos,conferir} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Teste com gravações nas empresas QA publicadas. Use --publicado explicitamente.');process.exit(0)}
const rodada=process.argv.find(x=>x.startsWith('--rodada='))?.split('=')[1]||'antes';
if(!/^[a-z0-9-]+$/.test(rodada))throw Error('Rodada inválida');
const limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78);
const m=await ler('credenciais.local.json'),{novo}=await conexoes();
await mkdir(`${pasta}/api-${rodada}`,{recursive:true});await mkdir(`${pasta}/sessoes.local`,{recursive:true});
const periodo={p_inicio:'2026-12-01',p_fim:'2026-12-31'};
async function empresa(e){
 const arq=`api-${rodada}/${e.setor}-${e.plano}.json`;try{const old=await ler(arq);if(old.completo){console.log(`EXISTE API ${e.setor}/${e.plano}`);return}}catch(err){if(err.code!=='ENOENT')throw err}
 const s=await ler(`dados/${e.setor}-${e.plano}.json`);if(!s.completo)throw Error('Fixture não concluída');
 const outro=m.empresas.find(x=>x.id!==e.id&&x.setor!==e.setor),sd=await ler(`dados/${outro.setor}-${outro.plano}.json`);
 const auto=e.ramo==='automotivo',r={setor:e.setor,plano:e.plano,empresa:e.id,rodada,inicio:new Date().toISOString(),casos:[]};
 for(const u of e.usuarios){
  const c=novo();let data;const rpc=(fn,args={})=>c.rpc(fn,{p_oficina:e.id,...args});
  async function caso(nome,esperado,f,validar){const t=performance.now();try{const out=await f();const error=out?.error;if(esperado==='nega'){assert.equal(error?.code,'42501',error?`${error.code}: ${error.message}`:'Operação aceita indevidamente')}else{if(error)throw Error(`${error.code}: ${error.message}`);data=out&&Object.hasOwn(out,'data')?out.data:out;validar?.(data)}r.casos.push({perfil:u.papel,nome,esperado,ok:true,ms:Math.round(performance.now()-t)})}catch(err){r.casos.push({perfil:u.papel,nome,esperado,ok:false,ms:Math.round(performance.now()-t),erro:err.message.slice(0,900)})}}
  const perm=(mod,write=false)=>nivelEsperado(e.plano,u.papel,mod)!=='nenhum'&&(!write||nivelEsperado(e.plano,u.papel,mod)!=='leitura');
  const exp=(mod,write=false)=>perm(mod,write)?'permite':'nega';
  await caso('Login real com e-mail e senha','permite',async()=>({data:await autenticar(c,u)}));
  const session=conferir(await c.auth.getSession(),'Sessão QA').session;if(!session){await salvar(arq,r);continue}
  await salvar(`sessoes.local/${e.setor}-${e.plano}-${u.papel}.json`,session);
  await caso('Empresa, função e plano da sessão','permite',()=>c.rpc('consultar_meu_acesso'),a=>{assert.equal(a.length,1);assert.equal(a[0].id,e.id);assert.equal(a[0].perfil,u.perfil);assert.equal(a[0].codigo_plano,e.plano)});
  const acesso=data?.[0];
  for(const mod of Object.keys(modulos))await caso(`Matriz: ${mod}`,'permite',async()=>({data:acesso?.modulos?.[mod]}),v=>assert.equal(v,nivelEsperado(e.plano,u.papel,mod)));
  const consultas=[
   ['atendimentos',auto?'consultar_mapa_acesso':'pagina_servicos',auto?{}:{p_filtros:{tela:'atendimentos'}}],
   ['orcamentos',auto?'listar_orcamentos':'pagina_servicos',auto?{}:{p_filtros:{tela:'atendimentos',documento:'orcamento'}}],
   ['clientes','listar_clientes',{}],['catalogo','resumo_catalogo',{}],['estoque','listar_estoque',{}],
   ['historico','consultar_historico_gestao',periodo],...(!auto?[['arquivos','listar_fotos_atendimento',{p_atendimento:s.documentos[0].id}]]:[]),
   ['financeiro','consultar_contas_financeiras',{}],['financeiro','consultar_painel_financeiro',periodo],['contas_clientes','consultar_contas_clientes',{}],
   ['equipe','listar_funcionarios',{}],['localizacao','listar_locais_fisicos',{}],['compras','consultar_pedidos_compra',{}],
   ['fornecedores','listar_fornecedores',{}],['laudos','listar_laudos',{}],['garantias','consultar_qualidade',periodo],
   ['agenda','consultar_calendario_operacao',{}],['relatorios','consultar_relatorios',periodo],
   ['offline','consultar_execucoes_aparelho',{p_documento:s.documentos[0].id}],
   ['comissoes','consultar_comissoes',periodo],['contratos','consultar_contratos',{}],
   ['oportunidades','consultar_oportunidades',{}],['site','administrar_site',{}],
   ['integracoes','consultar_automacoes',{}],['administracao','consultar_vinculos_equipe',{}],
  ];
  for(const [mod,fn,args]of consultas)await caso(`Consulta ${mod}: ${fn}`,exp(mod),()=>rpc(fn,args));
  const detail=(id=s.documentos[0].id,w=e.id)=>c.rpc(auto?'consultar_ordem_servico':'consultar_detalhes_atendimento',auto?{p_oficina:w,p_os:id}:{p_oficina:w,p_atendimento:id});
  await caso('Detalhe da ordem atribuída',exp('atendimentos'),()=>detail(),d=>assert.equal(auto?d.id:d.atendimento.id,s.documentos[0].id));
  await caso('Detalhe da ordem do colega',u.papel==='tecnico'?'nega':exp('atendimentos'),()=>detail(s.documentos[1].id));
  await caso('Detalhe da ordem sem responsável',u.papel==='tecnico'?'nega':exp('atendimentos'),()=>detail(s.documentos[2].id));
  if(!auto)await caso('Orçamento não contorna a permissão pela ficha da OS',exp('orcamentos'),()=>detail(s.documentos[3].id));
  await caso('Identidade para cabeçalho e impressão','permite',()=>rpc('consultar_identidade'));
  await caso('API: leitura de outra empresa','nega',()=>c.rpc('listar_clientes',{p_oficina:outro.id}));
  // Mesma família de documento: IDOR com empresa própria e documento de outro tenant.
  await caso('API: ID de ordem de outra empresa','nega',()=>detail(sd.documentos[0].id,outro.id));
  await caso('RLS: clientes visíveis pertencem somente à empresa','permite',()=>c.from('clientes').select('id,oficina_id').limit(1000),rows=>{assert.ok(rows.every(x=>x.oficina_id===e.id));if(!perm('clientes'))assert.equal(rows.length,0)});
  await caso('RLS: busca direta de empresa alheia','permite',()=>c.from('clientes').select('id').eq('oficina_id',outro.id),rows=>assert.equal(rows.length,0));
  await caso('RLS: alteração de cliente de outra empresa','permite',async()=>{const res=await c.from('clientes').update({nome:'Tentativa QA bloqueada'}).eq('oficina_id',outro.id).eq('id',sd.clientes[0]).select('id');if(res.error?.code==='42501')return {data:[]};return res},rows=>assert.equal(rows.length,0));
  const nome=`QA Teste ${u.papel} ${rodada}`;
  const writes=[
   ['clientes','salvar_cliente',{p_dados:{nome}}],
   ['catalogo','salvar_item_catalogo',{p_id:randomUUID(),p_dados:{descricao:nome,tipo:'service',unidade:'un',preco_padrao_centavos:12000}}],
   ['estoque','salvar_produto_estoque',{p_id:randomUUID(),p_dados:{descricao:nome,unidade:'un',custo_centavos:1200,preco_padrao_centavos:2400}}],
   ['equipe','salvar_funcionario',{p_id:randomUUID(),p_dados:{nome,funcao:'Teste de permissões',ativo:true}}],
   ['localizacao','salvar_local_fisico',{p_id:randomUUID(),p_nome:nome}],
   ['fornecedores','salvar_fornecedor',{p_id:randomUUID(),p_dados:{nome,observacoes:'Fictício, não contatar'}}],
   ['financeiro','salvar_titulo_financeiro',{p_id:randomUUID(),p_dados:{natureza:'pagar',descricao:nome,categoria:'outras_despesas',valor_centavos:10000,competencia:'2026-12-07',vencimento:'2026-12-20'}}],
  ];
  for(const [mod,fn,args]of writes)await caso(`Gravação ${mod}: ${fn}`,exp(mod,true),()=>rpc(fn,args));
  await caso('Gravação agenda: salvar_calendario_operacao',exp('agenda',true),async()=>{const q=await rpc('consultar_calendario_operacao');return rpc('salvar_calendario_operacao',{p_feriados:q.data?.feriados||[],p_revisao:q.data?.revisao||0})});
  await caso('Administração de equipe exclusiva do dono',u.papel==='dono'?'permite':'nega',()=>rpc('consultar_equipe'));
  if(u.papel!=='dono')await caso('Bloqueia autoelevação de permissões','nega',()=>rpc('salvar_restricoes_acesso',{p_usuario:u.id,p_regras:{},p_revisao:1}));
  if(u.papel==='tecnico'){
   const d=conferir(await detail(),'Detalhe técnico'),rev=auto?d.revisao:d.atendimento.revisao;
   if(auto){
    await caso('Técnico: preço injetado é rejeitado ou ignorado','permite',async()=>{const res=await rpc('salvar_item_os',{p_os:s.documentos[0].id,p_revisao:rev,p_item:s.documentos[0].item,p_dados:{descricao:'QA preço',tipo:'service',unidade:'un',quantidade:1,preco_unitario_centavos:1,situacao:'pending'}});if(res.error&&res.error.code!=='42501')return res;const novo=conferir(await detail(),'Conferir preço');assert.equal(novo.itens.find(i=>i.id===s.documentos[0].item).preco_unitario_centavos,d.itens.find(i=>i.id===s.documentos[0].item).preco_unitario_centavos);return {data:true}});
    const prePausa=conferir(await detail(),'Revisão atual');
    await caso('Técnico pausa serviço atribuído','permite',()=>rpc('operar_mapa_rapido',{p_os:s.documentos[0].id,p_revisao:prePausa.revisao,p_acao:'parar',p_motivo:'other',p_detalhes:'Pausa fictícia para teste'}));
    const novoD=conferir(await detail(),'Reabrir técnico');await caso('Técnico retoma serviço atribuído','permite',()=>rpc('operar_mapa_rapido',{p_os:s.documentos[0].id,p_revisao:novoD.revisao,p_acao:'retomar'}));
   }else{
    await caso('Técnico não muda valor de atendimento','nega',()=>rpc('salvar_atendimento_servico',{p_id:s.documentos[0].id,p_revisao:rev,p_dados:{...d.atendimento,valor_centavos:1}}));
   }
  }
  if(u.papel==='consulta'){
   const d=conferir(await detail(),'Detalhe somente leitura');await caso('Somente consulta não altera a ordem','nega',()=>auto?rpc('operar_mapa_rapido',{p_os:s.documentos[0].id,p_revisao:d.revisao,p_acao:'parar',p_motivo:'other',p_detalhes:'Deve bloquear'}):rpc('salvar_atendimento_servico',{p_id:s.documentos[0].id,p_revisao:d.atendimento.revisao,p_dados:{...d.atendimento,titulo:'Deve bloquear'}}));
  }
  await salvar(arq,r);
 }
 r.completo=new Date().toISOString();r.falhas=r.casos.filter(c=>!c.ok).length;await salvar(arq,r);console.log(`API ${e.setor}/${e.plano}: ${r.casos.length} verificações; ${r.falhas} falhas`);
}
// Duas empresas em paralelo; cada conta mantém as suas operações em sequência.
let cursor=0;const empresas=m.empresas.slice(0,limite);await Promise.all([0,1].map(async()=>{while(cursor<empresas.length){const e=empresas[cursor++];await empresa(e)}}));
