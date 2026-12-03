// Execução explícita: exige a bancada PostgreSQL local já preparada.
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {conectarPostgresLocal} from './postgres-contas-local.mjs';
const connections=await Promise.all(Array.from({length:4},()=>conectarPostgresLocal('patio_qa_contas_2'))),[admin,...users]=connections;
const one=async(db,s,a=[])=>Object.values((await db.query(s,a)).rows[0])[0];
const call=(db,n,a)=>one(db,`select public.${n}(${a.map((_,i)=>'$'+(i+1)).join(',')})`,a);
const checks=[];const timings=[];
try{
 const owner=uuid();await admin.query('insert into auth.users(id) values($1)',[owner]);
 for(const db of connections)await db.exec(`select set_config('request.jwt.claim.sub','${owner}',false);set role authenticated`);
 const w=await call(admin,'criar_oficina',['QA concorrência conta',null]);await admin.exec('reset role');await admin.query("update public.assinaturas_oficina set codigo_plano='complete' where oficina_id=$1",[w]);await admin.exec('set role authenticated');
 const today=await one(admin,"select (now() at time zone 'America/Sao_Paulo')::date::text");
 async function fixture(){const c=(await call(admin,'salvar_cliente',[w,{nome:'Concorrência '+uuid()}])).id;const v=await call(admin,'cadastrar_veiculo_orcamento',[w,c,'Gol',null]);const os=(await call(admin,'salvar_ordem_servico',[w,{cliente_id:c,veiculo_id:v,data_servico:today},uuid()])).id;await admin.exec('reset role');await admin.query("update public.ordens_servico set subtotal_centavos=10000,situacao='delivered',entregue_em=now() where id=$1",[os]);await admin.exec('set role authenticated');return {c,os,read:()=>call(admin,'consultar_conta_cliente',[w,c])}}
 const pay=(db,c,key,signature)=>call(db,'receber_conta_cliente',[w,c,key,8000,today,'banco','pix',0,'Concorrência',null,signature]);
 for(let iteration=0;iteration<5;iteration++){
  let f=await fixture(),before=await f.read(),key=uuid(),start=performance.now();
  await Promise.all(users.map(db=>pay(db,f.c,key,before.assinatura)));
  let after=await f.read();assert.equal(after.documentos[0].pago_centavos,8000);assert.equal(after.recebimentos.length,1);checks.push('3 envios simultâneos da mesma chave: 1 recebimento');timings.push({scenario:'reenvio',ms:performance.now()-start});
  f=await fixture();before=await f.read();start=performance.now();
  const raced=await Promise.allSettled(users.map(db=>pay(db,f.c,uuid(),before.assinatura)));
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);assert(raced.filter(r=>r.status==='rejected').every(r=>r.reason.code==='PT409'));
  after=await f.read();assert.equal(after.documentos[0].pago_centavos,8000);assert.equal(after.recebimentos.length,1);checks.push('3 operadores com saldo antigo: apenas 1 confirma, outros reconferem');timings.push({scenario:'operadores',ms:performance.now()-start});
  f=await fixture();before=await f.read();await pay(users[0],f.c,key=uuid(),before.assinatura);after=await f.read();start=performance.now();
  const race=await Promise.allSettled([call(users[0],'estornar_recebimento_cliente',[w,key,today,'Correção concorrente']),pay(users[1],f.c,uuid(),after.assinatura)]);
  assert(race.every(r=>r.status==='fulfilled'||['PT409','40P01'].includes(r.reason.code)));after=await f.read();assert(after.credito_centavos>=0&&after.documentos[0].aberto_centavos>=0);assert.equal(after.documentos[0].pago_centavos+after.credito_centavos,after.recebimentos.filter(r=>!r.estornado_em).reduce((n,r)=>n+r.valor_centavos,0));checks.push('Estorno e recebimento concorrentes mantêm conservação do saldo');timings.push({scenario:'estorno',ms:performance.now()-start});
 }
 console.log(JSON.stringify({ok:true,checks:checks.length,timings},null,2));await writeFile('../evidencias/concorrencia.json',JSON.stringify({ok:true,checks,timings},null,2));
}finally{await Promise.all(connections.map(db=>db.close()))}
