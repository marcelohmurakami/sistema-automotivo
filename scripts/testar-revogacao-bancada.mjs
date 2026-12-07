import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {setTimeout as esperar} from 'node:timers/promises';
import {pasta,ler,salvar,conexoes,autenticar,conferir,lote,authQA} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Altera e restaura permissões das empresas QA publicadas. Use --publicado explicitamente.');process.exit(0)}
// Executar após a matriz comum: altera temporariamente somente empresas QA.
// A restauração é obrigatória e preserva o estado original de cada cadastro.
const m=await ler('credenciais.local.json'),{novo,admin}=await conexoes();
await mkdir(`${pasta}/revogacao`,{recursive:true});
const limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78);
for(const e of m.empresas.slice(0,limite)){
 const file=`revogacao/${e.setor}-${e.plano}.json`;try{const antigo=await ler(file);if(antigo.completo&&antigo.casos.length>=20)continue}catch(err){if(err.code!=='ENOENT')throw err}
 if(process.argv.includes('--aguardar-ui')){
  for(;;){let pronta=true;for(const u of e.usuarios)for(const w of [360,1440])try{if(!(await ler(`ui-depois/${e.setor}-${e.plano}-${u.papel}-${w}.json`)).completo)pronta=false}catch{pronta=false}
   try{if(!(await ler(`fotos-depois/${e.setor}-${e.plano}.json`)).completo)pronta=false}catch{pronta=false}
   if(pronta)break;await esperar(5000);
  }
 }
 assert.ok(e.nome.startsWith('ZZ [QA PERMISSÕES 20261207]'));
 const dono=e.usuarios.find(x=>x.papel==='dono'),ger=e.usuarios.find(x=>x.papel==='gerente'),tec=e.usuarios.find(x=>x.papel==='tecnico');
 const auth=conferir(await admin.auth.admin.getUserById(ger.id),'Confirmar lote');assert.equal(auth.user.app_metadata.qa_lote,lote);
 const c=novo(),owner=novo(),staff=novo();await autenticar(c,ger);await autenticar(owner,dono);await autenticar(staff,tec);
 const assinatura=conferir(await admin.from('assinaturas_oficina').select('codigo_plano,situacao,valido_ate,provedor_cobranca,assinatura_provedor_id').eq('oficina_id',e.id).single(),'Assinatura');assert.equal(assinatura.provedor_cobranca,null);assert.equal(assinatura.assinatura_provedor_id,null);
 const original=conferir(await admin.from('restricoes_acesso').select('regras,revisao').eq('oficina_id',e.id).eq('usuario_id',ger.id).maybeSingle(),'Restrições');
 const membro=conferir(await admin.from('membros_oficina').select('ativo').eq('oficina_id',e.id).eq('usuario_id',ger.id).single(),'Membro');
 const dados=await ler(`dados/${e.setor}-${e.plano}.json`),casos=[];
 const rpc=(client,n,args={})=>client.rpc(n,{p_oficina:e.id,...args});
 const detail=(client)=>rpc(client,e.ramo==='automotivo'?'consultar_ordem_servico':'consultar_detalhes_atendimento',{[e.ramo==='automotivo'?'p_os':'p_atendimento']:dados.documentos[0].id});
 async function caso(nome,fn){const t=performance.now();try{await fn();casos.push({nome,ok:true,ms:Math.round(performance.now()-t)})}catch(err){casos.push({nome,ok:false,ms:Math.round(performance.now()-t),erro:err.message.slice(0,800)})}}
 async function negar(pendente){const res=await pendente;assert.equal(res.error?.code,'42501',res.error?.message||'Operação aceita indevidamente')}
 async function regras(regras){const r=conferir(await admin.from('restricoes_acesso').select('revisao').eq('oficina_id',e.id).eq('usuario_id',ger.id).maybeSingle(),'Revisão');conferir(await rpc(owner,'salvar_restricoes_acesso',{p_usuario:ger.id,p_regras:regras,p_revisao:r?.revisao||0}),'Alterar restrições QA')}
 async function plano(d){conferir(await admin.from('assinaturas_oficina').update(d).eq('oficina_id',e.id).is('provedor_cobranca',null).select('oficina_id'),'Plano QA')}
 try{
  await caso('Sem login não consulta clientes',()=>negar(rpc(novo(),'listar_clientes')));
  await caso('Sessão inicial consulta clientes',async()=>conferir(await rpc(c,'listar_clientes'),'Clientes'));
  await regras({...(original?.regras||{}),clientes:'nenhum'});
  await caso('Revogação vale imediatamente no mesmo JWT',()=>negar(rpc(c,'listar_clientes')));
  await caso('Matriz atualiza para nenhum sem novo login',async()=>assert.equal(conferir(await c.rpc('consultar_meu_acesso'),'Matriz')[0].modulos.clientes,'nenhum'));
  await regras({...(original?.regras||{}),clientes:'leitura'});
  await caso('Permissão leitura permite consultar',async()=>conferir(await rpc(c,'listar_clientes'),'Leitura'));
  await caso('Permissão leitura impede gravar no mesmo JWT',()=>negar(rpc(c,'salvar_cliente',{p_dados:{nome:'Tentativa QA deve bloquear'}})));
  await regras(original?.regras||{});
  await caso('Restauração de acesso funciona sem novo login',async()=>conferir(await rpc(c,'listar_clientes'),'Restaurado'));
  const atual=conferir(await admin.from('restricoes_acesso').select('revisao').eq('oficina_id',e.id).eq('usuario_id',ger.id).single(),'Revisão atual');
  await caso('Revisão antiga não sobrescreve permissão nova',async()=>assert.equal((await rpc(owner,'salvar_restricoes_acesso',{p_usuario:ger.id,p_regras:{},p_revisao:atual.revisao-1})).error?.code,'PT409'));
  await caso('Módulo desconhecido é rejeitado',async()=>assert.equal((await rpc(owner,'salvar_restricoes_acesso',{p_usuario:ger.id,p_regras:{modulo_inventado:'padrao'},p_revisao:atual.revisao})).error?.code,'22023'));
  const outro=m.empresas.find(x=>x.id!==e.id);
  await caso('Dono não altera permissões de outra empresa',()=>negar(owner.rpc('salvar_restricoes_acesso',{p_oficina:outro.id,p_usuario:outro.usuarios[1].id,p_regras:{},p_revisao:0})));
  conferir(await admin.from('membros_oficina').update({ativo:false}).eq('oficina_id',e.id).eq('usuario_id',ger.id),'Suspender QA');
  await caso('Usuário desativado perde acesso no mesmo JWT',()=>negar(detail(c)));
  await caso('Usuário desativado deixa de listar a empresa',async()=>assert.equal(conferir(await c.rpc('consultar_meu_acesso'),'Matriz suspensa').length,0));
  conferir(await admin.from('membros_oficina').update({ativo:membro.ativo}).eq('oficina_id',e.id).eq('usuario_id',ger.id),'Restaurar QA');
  await caso('Reativação recupera acesso no mesmo JWT',async()=>conferir(await detail(c),'Reativado'));
  await plano({codigo_plano:'basic'});
  await caso('Plano Básico bloqueia financeiro no mesmo JWT',()=>negar(rpc(c,'consultar_contas_financeiras')));
  await caso('Plano Básico mantém a OS operacional',async()=>conferir(await detail(c),'OS no Básico'));
  await caso('Plano Básico bloqueia site mesmo para o dono',()=>negar(rpc(owner,'administrar_site')));
  await plano({codigo_plano:e.plano,valido_ate:'2020-01-01T00:00:00Z'});
  await caso('Assinatura expirada bloqueia consulta operacional',()=>negar(detail(c)));
  await plano(assinatura);
  await caso('Assinatura restaurada libera somente o plano original',async()=>{const a=conferir(await c.rpc('consultar_meu_acesso'),'Restaurado')[0];assert.equal(a.codigo_plano,e.plano);assert.equal(a.modulos.financeiro,e.plano==='basic'?'nenhum':'padrao')});
  const meta=conferir(await staff.auth.getUser(),'Metadados').user.user_metadata;
  try{
   await authQA('Metadados QA',()=>staff.auth.updateUser({data:{perfil:'owner',role:'owner',plano:'complete',oficina_id:outro.id}}));
   await caso('Metadados editáveis não elevam perfil nem trocam empresa',async()=>{const a=conferir(await staff.rpc('consultar_meu_acesso'),'Verificar perfil')[0];assert.equal(a.perfil,'staff');assert.equal(a.id,e.id);assert.equal(a.codigo_plano,e.plano)});
   await caso('Metadados adulterados não liberam administração',()=>negar(rpc(staff,'consultar_equipe')));
  }finally{conferir(await admin.auth.admin.updateUserById(tec.id,{user_metadata:{...meta,perfil:null,role:null,plano:null,oficina_id:null}}),'Restaurar metadados QA')}
 }finally{
  await plano(assinatura);
  conferir(await admin.from('membros_oficina').update({ativo:membro.ativo}).eq('oficina_id',e.id).eq('usuario_id',ger.id),'Restaurar membro');
  await regras(original?.regras||{});
  await salvar(file,{setor:e.setor,plano:e.plano,casos,completo:casos.length===20});
 }
 console.log(`REVOGAÇÃO ${e.setor}/${e.plano}: ${casos.length} verificações; ${casos.filter(x=>!x.ok).length} falhas`);
}
