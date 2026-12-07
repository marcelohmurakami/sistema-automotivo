import assert from 'node:assert/strict';
import {ler,salvar,conexoes,conferir,lote,restricoes} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Confere o estado final das empresas QA, sem alterar dados. Use --publicado.');process.exit(0)}
const m=await ler('credenciais.local.json'),{admin}=await conexoes(),ids=m.empresas.map(e=>e.id),usuarios=new Map(),checks=[];
for(let page=1;;page++){
 const {users}=conferir(await admin.auth.admin.listUsers({page,perPage:1000}),'Usuários QA');
 for(const u of users)if(u.app_metadata?.qa_lote===lote)usuarios.set(u.id,u);
 if(users.length<1000)break;
}
const ass=conferir(await admin.from('assinaturas_oficina').select('oficina_id,codigo_plano,situacao,valido_ate,provedor_cobranca,assinatura_provedor_id').in('oficina_id',ids),'Assinaturas QA');
const membros=conferir(await admin.from('membros_oficina').select('oficina_id,usuario_id,perfil,ativo').in('oficina_id',ids),'Vínculos QA');
const regras=conferir(await admin.from('restricoes_acesso').select('oficina_id,usuario_id,regras').in('oficina_id',ids),'Restrições QA');
for(const e of m.empresas){
 const casos=[],caso=(nome,fn)=>{try{fn();casos.push({nome,ok:true})}catch(err){casos.push({nome,ok:false,erro:err.message})}};
 caso('Plano correto e sem cobrança externa',()=>{const a=ass.find(x=>x.oficina_id===e.id);assert.equal(a.codigo_plano,e.plano);assert.equal(a.situacao,'active');assert.equal(a.valido_ate,null);assert.equal(a.provedor_cobranca,null);assert.equal(a.assinatura_provedor_id,null)});
 for(const u of e.usuarios){
  caso(`${u.papel}: login confirmado, função e regras restauradas`,()=>{
   const a=usuarios.get(u.id),v=membros.filter(x=>x.usuario_id===u.id),r=regras.find(x=>x.usuario_id===u.id&&x.oficina_id===e.id);
   assert.ok(a);assert.equal(a.email,u.email);assert.ok(a.last_sign_in_at);assert.ok(a.email_confirmed_at);assert.equal(a.app_metadata.qa_setor,e.setor);assert.equal(a.app_metadata.qa_plano,e.plano);
   assert.equal(v.length,1);assert.equal(v[0].oficina_id,e.id);assert.equal(v[0].perfil,u.perfil);assert.equal(v[0].ativo,true);assert.deepEqual(r?.regras||{},restricoes(u.papel));
   if(u.papel==='tecnico')for(const chave of ['perfil','role','plano','oficina_id'])assert.ok(a.user_metadata[chave]==null,`Metadado ${chave} não restaurado`);
  });
 }
 checks.push({setor:e.setor,plano:e.plano,casos});
}
const falhas=checks.flatMap(e=>e.casos.filter(c=>!c.ok).map(c=>({setor:e.setor,plano:e.plano,...c})));
await salvar('estado-final.json',{data:new Date().toISOString(),empresas:m.empresas.length,usuarios:usuarios.size,verificacoes:checks.reduce((n,e)=>n+e.casos.length,0),falhas,checks});
console.log(JSON.stringify({empresas:m.empresas.length,usuarios:usuarios.size,verificacoes:checks.reduce((n,e)=>n+e.casos.length,0),falhas}));
if(falhas.length)process.exitCode=1;
