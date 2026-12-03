import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {writeFile,mkdir} from 'node:fs/promises';
const files=['validate-financeiro-completo.mjs','validate-pagamento-parcial.mjs','validate-pagamentos-lista-os.mjs','validate-custos-itens-lucro.mjs','validate-conta-ficha-cliente.mjs','validate-contas-clientes.mjs','validate-detalhe-financeiro.mjs','validate-comissoes.mjs'];
await mkdir('output/contas-clientes/evidencias',{recursive:true});const results=[];
for(let i=0;i<files.length;i+=2)await Promise.all(files.slice(i,i+2).map(file=>new Promise(done=>{
 const start=performance.now(),env={...process.env,DB_VALIDATION_RUNTIME:createRequire(import.meta.url).resolve('@electric-sql/pglite'),DB_VALIDATION_MIGRATION_LIMIT:'20261203132151'};delete env.DB_VALIDATION_PG_PORT;delete env.DB_VALIDATION_PG_DATABASE;
 const child=spawn(process.execPath,['supabase/tests/'+file],{windowsHide:true,env}),chunks=[];
 child.stdout.on('data',c=>chunks.push(c));child.stderr.on('data',c=>chunks.push(c));child.on('close',async code=>{const output=Buffer.concat(chunks).toString();await writeFile('output/contas-clientes/evidencias/'+file+'.log',output);results.push({file,code,ms:performance.now()-start});console.log(code===0?'PASS':'FAIL',file,output.slice(-300));done()});
})));
await writeFile('output/contas-clientes/evidencias/regressao-automotivo.json',JSON.stringify(results,null,2));if(results.some(r=>r.code!==0))process.exitCode=1;
