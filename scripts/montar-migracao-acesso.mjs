import { readFile, writeFile } from 'node:fs/promises';
const sources=['controle-acesso-base.sql','politica-acesso-gerada.sql','controle-acesso-compatibilidade.sql','controle-acesso-api.sql','controle-acesso-equipe.sql'];
let sql='-- Planos e acesso por funcionário. Nenhuma assinatura ou pagamento é alterado.\nbegin;\n';
for(const source of sources) sql+='\n'+await readFile(`supabase/tests/${source}`,'utf8');
sql+="\nnotify pgrst,'reload schema';\ncommit;\n";
await writeFile('supabase/migrations/20261207134552_planos_modulos_permissoes_equipe.sql',sql);
