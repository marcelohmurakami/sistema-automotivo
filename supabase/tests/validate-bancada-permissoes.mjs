import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
process.env.DB_VALIDATION_RUNTIME=resolve('node_modules/@electric-sql/pglite/dist/index.js');
process.env.DB_VALIDATION_MIGRATION_LIMIT='20261206999999';
const {criarCenarioSubsistemas}=await import('./subsistemas-fixture.mjs');
let db;const checks=[];let etapa='preparar';
try{
 const f=await criarCenarioSubsistemas();db=f.db;await db.exec('reset role');
 await db.exec(await readFile('supabase/migrations/20261207134552_planos_modulos_permissoes_equipe.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261207181708_bancada_permissoes_consulta_arquivos.sql','utf8'));
 const one=async(sql,p=[])=>Object.values((await db.query(sql,p)).rows[0])[0];
 const call=async(n,p=[])=>{await one("select set_config('request.path',$1,false)",['/rpc/'+n]);try{return await one(`select public.${n}(${p.map((_,i)=>'$'+(i+1)).join(',')})`,p)}finally{await one("select set_config('request.path','',false)")}};
 const manager=randomUUID(),restrito=randomUUID();await db.query('insert into auth.users(id,email) values($1,$2),($3,$4)',[manager,'leitura@bancada.test',restrito,'restrito@bancada.test']);
 const rules=await one("select jsonb_object_agg(codigo,'leitura'::text) from private.modulos_acesso");
 for(const [setor,r]of Object.entries(f.registros)){
  etapa=setor;await db.exec('reset role');await db.query("insert into public.membros_oficina(oficina_id,usuario_id,perfil) values($1,$2,'manager'),($1,$3,'manager')",[r.w,manager,restrito]);
  await f.login(f.ids[setor]);await call('salvar_restricoes_acesso',[r.w,manager,rules,0]);await call('salvar_restricoes_acesso',[r.w,restrito,{arquivos:'nenhum',administracao:'nenhum',orcamentos:'nenhum'},0]);
  await f.login(manager);await call('administrar_site',[r.w]);checks.push(`${setor}: site somente consulta`);
  await call('consultar_painel_financeiro',[r.w,'2026-12-01','2026-12-31']);checks.push(`${setor}: financeiro somente consulta`);
  await assert.rejects(()=>call('sincronizar_contas_recorrentes',[r.w]),e=>e.code==='42501');checks.push(`${setor}: leitura não sincroniza nem grava contas`);
  await f.login(restrito);await call('consultar_identidade',[r.w]);checks.push(`${setor}: identidade operacional sem acesso à administração`);
  await db.exec('reset role');const fotos=await one('select private.redigir_dados_acesso($1,$2::jsonb)',[r.w,{id:'teste',fotos:[{legenda:'SEGREDO',caminho_arquivo:'PRIVADO'}],itens:[]}]);assert.deepEqual(fotos.fotos,[]);checks.push(`${setor}: sem arquivos não recebe metadados de fotos`);
  if(r.atendimento){
   await db.query("update public.atendimentos_servicos set dados=dados||'{\"documento\":\"orcamento\"}'::jsonb where oficina_id=$1 and id=$2",[r.w,r.atendimento]);
   await f.login(restrito);
   await assert.rejects(()=>call('pagina_servicos',[r.w,{tela:'atendimentos',documento:'orcamento'}]),e=>e.code==='42501');checks.push(`${setor}: orçamento bloqueado pela API de listagem`);
   await assert.rejects(()=>call('consultar_detalhes_atendimento',[r.w,r.atendimento]),e=>e.code==='42501');checks.push(`${setor}: orçamento bloqueado pela API de detalhe`);
   const all=await call('pagina_servicos',[r.w,{tela:'atendimentos'}]);assert.ok(!all.atendimentos.some(x=>x.id===r.atendimento));checks.push(`${setor}: listagem geral filtra orçamentos sem autorização`);
   await assert.rejects(()=>call('salvar_atendimento_servico',[r.w,r.atendimento,{titulo:'Tentativa'},1]),e=>e.code==='42501');checks.push(`${setor}: edição de orçamento bloqueada pela API de OS`);
  }
 }
 console.log(`PASS ${checks.length} verificações locais nos 26 subsistemas`);
}catch(e){console.error(JSON.stringify({etapa,erro:e.message,code:e.code,where:e.where}));process.exitCode=1}
finally{await mkdir('output/bancada-permissoes-20261207',{recursive:true});await writeFile('output/bancada-permissoes-20261207/correcao-local.json',JSON.stringify({ok:!process.exitCode,checks},null,2));await db?.close()}
