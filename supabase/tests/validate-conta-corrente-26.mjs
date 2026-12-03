import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
process.env.DB_VALIDATION_RUNTIME ||= createRequire(import.meta.url).resolve('@electric-sql/pglite');
process.env.DB_VALIDATION_MIGRATION_LIMIT='20261203132151';
const {criarCenarioSubsistemas}=await import('./subsistemas-fixture.mjs');
let db;const resultados=[];
try {
 const fixture=await criarCenarioSubsistemas();db=fixture.db;const {registros,ids,login}=fixture;
 const one=async(s,a=[])=>Object.values((await db.query(s,a)).rows[0])[0];
 const call=(n,a)=>one(`select public.${n}(${a.map((_,i)=>'$'+(i+1)).join(',')})`,a);
 for(const [perfil,r] of Object.entries(registros)) {
  await login(ids[perfil]);const checks=[];const ok=(v,m)=>{assert(v,perfil+': '+m);checks.push(m)};
  const auto=['mecanica','retifica','autoeletrica','autocenter','borracharia','estetica','lava_rapido','troca_oleo','acessorios','funilaria'].includes(perfil);
  const read=()=>call('consultar_conta_cliente',[r.w,r.cliente]);
  const pay=async(value,selected=null,key=uuid())=>call('receber_conta_cliente',[r.w,r.cliente,key,value,r.hoje,'banco','pix',0,'QA 26',selected,(await read()).assinatura]);
  async function criar(valor,data,provisorio=false) {
   let doc;
   if(auto){const veiculo=await call('cadastrar_veiculo_orcamento',[r.w,r.cliente,'Veículo conta '+uuid(),null]);doc=(await call('salvar_ordem_servico',[r.w,{cliente_id:r.cliente,veiculo_id:veiculo,data_servico:data},uuid()])).id;}
   else{doc=uuid();await call('salvar_atendimento_servico',[r.w,doc,{cliente_id:r.cliente,objeto_id:r.objeto,titulo:'Conta QA '+data,situacao:'orcamento',valor_centavos:valor,data_servico:data,vencimento:r.hoje,dados:{documento:'ordem'}},null]);}
   await db.exec('reset role');
   const titulo=await one("insert into public.titulos_financeiros(oficina_id,ordem_servico_id,natureza,categoria,descricao,valor_centavos,competencia,vencimento,provisorio) values($1,$2,'receber','servicos','QA conta cliente',$3,$4,$4,$5) returning id",[r.w,auto?doc:null,valor,data,provisorio]);
   if(!auto)await db.query('insert into public.cobrancas_atendimento(oficina_id,atendimento_id,titulo_id) values($1,$2,$3)',[r.w,doc,titulo]);
   await login(ids[perfil]);return titulo;
  }
  const before=await read();const older=await criar(10000,'2026-01-01'),newer=await criar(10000,'2026-02-01');
  await db.exec('reset role');await db.query('insert into private.saldos_importados(oficina_id,titulo_id,valor_centavos) values($1,$2,2000)',[r.w,older]);await login(ids[perfil]);
  let c=await read();ok(c.documentos.find(d=>d.id===older).pago_centavos===2000,'Importados preservados');
  const req=uuid();let start=performance.now();c=await pay(12000,null,req);const receberMs=performance.now()-start;
  ok(c.documentos.find(d=>d.id===older).aberto_centavos===0,'Quitação da mais antiga');
  ok(c.documentos.find(d=>d.id===newer).pago_centavos===4000,'Abatimento parcial seguinte');
  c=await pay(12000,null,req);ok(c.documentos.find(d=>d.id===newer).pago_centavos===4000,'Reenvio sem duplicação');
  const total= c.aberto_centavos; c=await pay(total+5000);ok(c.credito_centavos===5000&&c.aberto_centavos===0,'Excesso como crédito');
  const future=await criar(8000,'2026-03-01');c=await read();ok(c.documentos.find(d=>d.id===future).aberto_centavos===3000&&c.credito_centavos===0,'Crédito automático em cobrança futura');
  const chosen=await criar(10000,'2026-04-01');c=await pay(1500,[chosen]);ok(c.documentos.find(d=>d.id===chosen).pago_centavos===1500&&c.documentos.find(d=>d.id===future).aberto_centavos===3000,'Escolha específica preservada');
  c=await pay(c.aberto_centavos+3000);const pending=await criar(7000,'2026-05-01',true);ok((await read()).credito_centavos===3000,'Cobrança provisória não consome crédito');
  await db.exec('reset role');await db.query('update public.titulos_financeiros set provisorio=false where id=$1',[pending]);await login(ids[perfil]);c=await read();ok(c.credito_centavos===0&&c.documentos.find(d=>d.id===pending).pago_centavos===3000,'Confirmação de cobrança consome crédito');
  const creditos=await call('consultar_creditos_titulo',[r.w,pending]);ok(creditos.reduce((n,a)=>n+a.valor_centavos,0)===3000,'Origem e data do crédito disponíveis na OS');
  await call('estornar_recebimento_cliente',[r.w,req,r.hoje,'Teste de estorno']);c=await read();ok(c.documentos.find(d=>d.id===older).pago_centavos===2000,'Estorno preserva pagamento importado');
  ok(c.documentos.find(d=>d.id===newer).aberto_centavos===4000,'Estorno reabre parte correta');
  await db.exec('reset role');const caixa=await one("select coalesce(sum(case when b.estorno_de is null then b.valor_centavos else -b.valor_centavos end),0)::bigint from public.baixas_financeiras b join private.recebimentos_cliente r on r.baixa_id=coalesce(b.estorno_de,b.id) where r.oficina_id=$1 and r.cliente_id=$2",[r.w,r.cliente]);const recebimentos=c.recebimentos.filter(x=>!x.estornado_em).reduce((n,x)=>n+x.valor_centavos,0);ok(Number(caixa)===recebimentos,'Caixa corresponde somente aos recebimentos efetivos');
  await login(ids.stranger);await assert.rejects(read);checks.push('Outra empresa sem acesso');await login(ids[perfil]);
  const lista=await call('listar_contas_clientes',[r.w,'','todas',0]);ok(lista.itens.some(x=>x.id===r.cliente),'Conta localizável na listagem');
  resultados.push({perfil,checks,receberMs,baseline:before.aberto_centavos});console.log('PASS',perfil,checks.length);
 }
}catch(e){console.error({message:e.message,code:e.code,where:e.where});process.exitCode=1}
finally{await mkdir('output/contas-clientes/evidencias',{recursive:true});await writeFile('output/contas-clientes/evidencias/banco-26.json',JSON.stringify({ok:!process.exitCode,total:resultados.reduce((n,r)=>n+r.checks.length,0),resultados},null,2));await db?.close()}
