import {mkdir as prepararPasta} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {writeFile} from 'node:fs/promises';
import {recursosPorPlano,modulosAcesso} from '../../src/lib/planosAcesso.ts';
import {especialidades} from '../../src/lib/especialidades.ts';
process.env.DB_VALIDATION_RUNTIME ||= resolve('node_modules/@electric-sql/pglite/dist/index.js');
process.env.DB_VALIDATION_MIGRATION_LIMIT ||= '99999999999999';
const {criarCenarioSubsistemas}=await import('./subsistemas-fixture.mjs');
let db;const results=[];let stage='fixture';
await prepararPasta('output/planos-permissoes-20261207',{recursive:true});
try{
 const f=await criarCenarioSubsistemas();db=f.db;await db.exec('reset role');
 const one=async(s,p=[])=>Object.values((await db.query(s,p)).rows[0])[0];
 const call=async(n,p=[])=>{
  await db.query("select set_config('request.path',$1,false)",['/rpc/'+n]);
  try { return await one(`select public.${n}(${p.map((_,i)=>'$'+(i+1)).join(',')})`,p); }
  finally { await db.query("select set_config('request.path','',false)"); }
 };
 const manager=randomUUID(),staff=randomUUID();
 await db.query('insert into auth.users(id,email) values($1,$2),($3,$4)',[manager,'manager@plans.test',staff,'staff@plans.test']);
 for(const [sector,r] of Object.entries(f.registros)){
  const checks=[];const ok=(v,n)=>{assert.ok(v,sector+': '+n);checks.push(n)};
  const deny=async(fn,n)=>{await assert.rejects(fn,e=>e.code==='42501',sector+': '+n);checks.push(n)};
  const start=performance.now(),auto=especialidades[sector].ramo==='automotivo';
  await db.exec('reset role');
  await db.query("insert into public.membros_oficina(oficina_id,usuario_id,perfil) values($1,$2,'manager'),($1,$3,'staff')",[r.w,manager,staff]);
  const titulo=randomUUID();
  const conferirTitulo=async(quantidade,nome)=>ok(await one("select count(*)::int from public.titulos_financeiros where oficina_id=$1 and id=$2",[r.w,titulo])===quantidade,nome);
  await f.login(f.ids[sector]);
  await call("salvar_titulo_financeiro",[r.w,titulo,{natureza:'pagar',categoria:'outras_despesas',descricao:'Teste RLS',competencia:r.hoje,vencimento:r.hoje,valor_centavos:1234}]);
  let doc=r.atendimento;
  for(const plan of ['basic','intermediate','complete']){
   stage=`${sector}/${plan}`;await db.exec('reset role');await db.query('update public.assinaturas_oficina set codigo_plano=$2 where oficina_id=$1',[r.w,plan]);await f.login(f.ids[sector]);
   await conferirTitulo(plan==='basic'?0:1,plan+' leitura do título pelo dono');
   const a=(await call('consultar_meu_acesso')).find(x=>x.id===r.w);
   ok(JSON.stringify([...a.recursos].sort())===JSON.stringify([...recursosPorPlano[plan]].sort()),`${plan}: matriz integral do proprietário`);
   await deny(()=>call('consultar_automacoes',[r.w]),'Automações antigas desativadas inclusive no Completo');
   for(const [op,modulo] of [['consultar_alertas','administracao'],['consultar_calendario_operacao','agenda'],['consultar_contas_clientes','contas_clientes'],['consultar_oportunidades','oportunidades'],['resumo_catalogo','catalogo']]){
    const feature=modulosAcesso[modulo].recurso;
    if(feature&&!recursosPorPlano[plan].includes(feature)) await deny(()=>call(op,[r.w]),`${plan}: ${op} bloqueada`);
    else {await call(op,[r.w]);checks.push(`${plan}: ${op} liberada`)}
   }
   await call('listar_clientes',[r.w]);checks.push(`${plan}: consulta clientes`);
   await call('listar_estoque',[r.w]);checks.push(`${plan}: consulta estoque`);
   await call('consultar_historico_gestao',[r.w,'2026-12-01','2026-12-31','','',0]);checks.push(`${plan}: histórico`);
   if(auto){
    await call('consultar_orcamento',[r.w,r.proposta.id]);checks.push(`${plan}: orçamento existente`);
    if(!doc){doc=(await call('salvar_ordem_servico',[r.w,{cliente_id:r.cliente,veiculo_id:r.objeto},randomUUID()])).id;checks.push('basic: cria OS');}
    await call('consultar_ordem_servico',[r.w,doc]);checks.push(`${plan}: detalhe OS`);
   }else{
    await call('consultar_detalhes_atendimento',[r.w,doc]);checks.push(`${plan}: detalhe atendimento`);
    await call('pagina_servicos',[r.w,{tela:'atendimentos'}]);checks.push(`${plan}: listagem atendimentos`);
   }
   if(plan==='basic'){
    await deny(()=>call('consultar_contas_financeiras',[r.w]),'basic: nega financeiro');
    await deny(()=>call('listar_funcionarios',[r.w]),'basic: nega funcionários');
    await deny(()=>call('listar_fornecedores',[r.w]),'basic: nega fornecedores');
    await deny(()=>call('listar_laudos',[r.w]),'basic: nega laudos');
    await deny(()=>call('consultar_conta_cliente',[r.w,r.cliente]),'basic: nega conta do cliente');
   }else{
    await call('consultar_contas_financeiras',[r.w]);checks.push(`${plan}: financeiro`);
    await call('listar_funcionarios',[r.w]);checks.push(`${plan}: funcionários`);
    await call('listar_fornecedores',[r.w]);checks.push(`${plan}: fornecedores`);
    await call('listar_laudos',[r.w]);checks.push(`${plan}: laudos`);
    await call('consultar_conta_cliente',[r.w,r.cliente]);checks.push(`${plan}: conta do cliente`);
   }
  }
  stage=`${sector}/staff`;
  const detail=()=>auto?call('consultar_ordem_servico',[r.w,doc]):call('consultar_detalhes_atendimento',[r.w,doc]);
  const d=await detail();
  await call('atribuir_responsavel_documento',[r.w,doc,staff,auto?d.revisao:d.atendimento.revisao]);
  await f.login(staff);await conferirTitulo(0,'Funcionário sem leitura direta de títulos');
  ok(!!(await detail()),'Funcionário consulta atribuído');
  const list=auto?await call('listar_ordens_servico',[r.w]):await call('pagina_servicos',[r.w,{tela:'atendimentos'}]);
  ok(auto?list.total===1:list.atendimentos.length===1,'Funcionário lista somente atribuído');
  await call('consultar_alertas',[r.w]);checks.push('Sininho do funcionário sem acesso à gestão');
  await deny(()=>call('consultar_contas_financeiras',[r.w]),'Funcionário não lê financeiro no Completo');
  await deny(()=>call('salvar_restricoes_acesso',[r.w,staff,{},0]),'Funcionário não eleva privilégios');
  await f.login(manager);await conferirTitulo(1,'Gerente vê título da empresa');
  await call('listar_clientes',[r.w]);checks.push('Gerente consulta operação');
  await deny(()=>call('salvar_restricoes_acesso',[r.w,staff,{},0]),'Gerente não administra permissões');
  await f.login(f.ids[sector]);
  await call('salvar_restricoes_acesso',[r.w,manager,{clientes:'leitura',financeiro:'nenhum'},0]);
  await f.login(manager);
  await call('listar_clientes',[r.w]);checks.push('Gerente leitura mantém consulta');
  await deny(()=>call('salvar_cliente',[r.w,{nome:'Tentativa negada'}]),'Gerente leitura não grava');
  await conferirTitulo(0,'Bloqueio financeiro restringe seletor do gerente');
  await f.login(f.ids.stranger);await conferirTitulo(0,'Outra empresa não vê título');await deny(detail,'Outro tenant não lê documento');
  results.push({sector,checks,ms:performance.now()-start});console.log('PASS',sector,checks.length);
 }
}catch(e){console.error(JSON.stringify({stage,message:e.message,code:e.code,where:e.where},null,2));process.exitCode=1}
finally{await writeFile('output/planos-permissoes-20261207/testes-26.json',JSON.stringify({ok:!process.exitCode,checks:results.reduce((n,r)=>n+r.checks.length,0),results},null,2));await db?.close()}
