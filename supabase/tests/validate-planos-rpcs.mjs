import {mkdir as prepararPasta} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {criarBancoLocal} from './banco-local.mjs';
process.env.DB_VALIDATION_RUNTIME ||= resolve('node_modules/@electric-sql/pglite/dist/index.js');
let db;const checks=[];
await prepararPasta('output/planos-permissoes-20261207',{recursive:true});let current='iniciar';
try {
 db=await criarBancoLocal('20261207999999');
 const one=async(s,p=[])=>Object.values((await db.query(s,p)).rows[0])[0];
 const owner=randomUUID(),manager=randomUUID(),staff=randomUUID();
 const login=async u=>{await db.exec('reset role');await one("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('set role authenticated')};
 await db.query('insert into auth.users(id) values($1),($2),($3)',[owner,manager,staff]);
 await login(owner);const w=await one("select public.criar_oficina('Políticas QA',null)");await db.exec('reset role');
 await db.query("update public.assinaturas_oficina set codigo_plano='complete' where oficina_id=$1",[w]);
 await db.query("insert into public.membros_oficina(oficina_id,usuario_id,perfil) values($1,$2,'manager'),($1,$3,'staff')",[w,manager,staff]);
 const ops=(await db.query(`select o.*,p.proargnames names,pg_get_function_identity_arguments(p.oid) args
 from private.operacoes_acesso o join pg_proc p on p.proname=o.nome join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and 'p_oficina'=any(p.proargnames) order by o.nome`)).rows;
 const rules=await one("select jsonb_object_agg(codigo,'leitura'::text) from private.modulos_acesso");
 await login(owner);await one('select public.salvar_restricoes_acesso($1,$2,$3,0)',[w,manager,rules]);
 for(const [u,profile] of [[manager,'manager'],[staff,'staff']]){
  await login(u);
  for(const op of ops.filter(o=>profile==='manager'?!o.leitura:!o.funcionario)){
   if(['consultar_alertas','marcar_alertas_lidos','excluir_alerta','excluir_alertas'].includes(op.nome))continue;
   current=profile+'/'+op.nome;
   await one("select set_config('request.path',$1,false)",['/rpc/'+op.nome]);
   const args=op.names.map(n=>n==='p_oficina'?'$1':'null').join(',');
   await assert.rejects(()=>db.query(`select public.${op.nome}(${args})`,[w]),e=>e.code===(op.nome==='reservar_sugestao_ia'?'0A000':'42501'),current);
   checks.push(current);
  }
 }
 console.log('PASS',checks.length,'entradas de API bloqueiam alteração em consulta e acesso indevido do funcionário');
}catch(e){console.error(JSON.stringify({current,message:e.message,code:e.code,where:e.where}));process.exitCode=1}
finally{await writeFile('output/planos-permissoes-20261207/testes-rpcs.json',JSON.stringify({ok:!process.exitCode,checks},null,2));await db?.close()}
