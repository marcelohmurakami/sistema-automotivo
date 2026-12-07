import assert from 'node:assert/strict';
import {setTimeout as esperar} from 'node:timers/promises';
import {ler,salvar,conexoes,autenticar,conferir,authQA} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Valida metadados de usuários QA com um token renovado. Use --publicado.');process.exit(0)}
const m=await ler('credenciais.local.json'),{novo}=await conexoes();
for(const e of m.empresas){
 const arquivo=`revogacao/${e.setor}-${e.plano}.json`;let r;
 for(;;){try{r=await ler(arquivo);if(r.completo)break}catch{}await esperar(5000)}
 if(r.jwtRenovado)continue;
 const u=e.usuarios.find(u=>u.papel==='tecnico'),c=novo();await autenticar(c,u);
 const original=conferir(await c.auth.getUser(),'Metadados originais').user.user_metadata;
 const caso=async(nome,fn)=>{const t=performance.now();try{await fn();r.casos.push({nome,ok:true,ms:Math.round(performance.now()-t)})}catch(err){r.casos.push({nome,ok:false,ms:Math.round(performance.now()-t),erro:err.message})}};
 try{
  await authQA('Modificar metadados QA',()=>c.auth.updateUser({data:{perfil:'owner',role:'owner',plano:'complete'}}));
  const s=(await authQA('Renovar JWT QA',()=>c.auth.refreshSession())).session;
  const claims=JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url').toString('utf8'));
  assert.equal(claims.user_metadata.perfil,'owner','O token precisa conter a adulteração testada');
  await caso('JWT renovado com perfil falso mantém a função real',async()=>{const a=conferir(await c.rpc('consultar_meu_acesso'),'Conferir perfil')[0];assert.equal(a.perfil,'staff');assert.equal(a.id,e.id);assert.equal(a.codigo_plano,e.plano)});
  await caso('JWT renovado não libera administração ao funcionário',async()=>assert.equal((await c.rpc('consultar_equipe',{p_oficina:e.id})).error?.code,'42501'));
 }finally{
  await authQA('Restaurar metadados',()=>c.auth.updateUser({data:{...original,perfil:null,role:null,plano:null,oficina_id:null}}));
  const s=(await authQA('Restaurar JWT',()=>c.auth.refreshSession())).session;
  await salvar(`sessoes.local/${e.setor}-${e.plano}-${u.papel}.json`,s);
 }
 r.jwtRenovado=true;await salvar(arquivo,r);console.log(`JWT ${e.setor}/${e.plano}: ${r.casos.filter(c=>!c.ok).length} falhas`);
 await esperar(5000);
}
