import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {criarBancoLocal} from '../supabase/tests/banco-local.mjs';
process.env.DB_VALIDATION_RUNTIME ||= resolve('node_modules/@electric-sql/pglite/dist/index.js');
const output='output/planos-permissoes-20261207';
await mkdir(output,{recursive:true});
let db;
try { db=await criarBancoLocal(process.env.ACCESS_MIGRATION_LIMIT || '20261206999999'); }
catch(e) { console.error(JSON.stringify({message:e.message,code:e.code,where:e.where,detail:e.detail}));process.exit(1); }
const functions=(await db.query(`select n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) args,p.proargnames names,p.prosrc source,pg_get_functiondef(p.oid) definition,l.lanname language,p.prosecdef security_definer,has_function_privilege('authenticated',p.oid,'execute') authenticated from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang where n.nspname in ('public','private') and p.prokind='f' order by n.nspname,p.proname`)).rows;
const columns=(await db.query(`select table_schema,table_name,column_name,data_type from information_schema.columns where table_schema in ('public','private') order by table_schema,table_name,ordinal_position`)).rows;
const policies=(await db.query(`select * from pg_policies where schemaname in ('public','private','storage')`)).rows;
const plans=(await db.query(`select * from public.recursos_plano order by codigo_plano,codigo_recurso`)).rows;
await writeFile(`${output}/${process.env.ACCESS_MIGRATION_LIMIT ? 'inventario-depois' : 'inventario'}.json`,JSON.stringify({functions,columns,policies,plans},null,2));
console.log(JSON.stringify({functions:functions.length,columns:columns.length,policies:policies.length,plans:plans.length}));
await db.close();
