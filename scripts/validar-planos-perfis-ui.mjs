import {mkdir as prepararPasta} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {createServer} from 'vite';
import {writeFile} from 'node:fs/promises';
import {especialidades} from '../src/lib/especialidades.ts';
import {recursosPorPlano,modulosAcesso} from '../src/lib/planosAcesso.ts';
const server=await createServer({configFile:false,envDir:false,appType:'custom',server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true,include:[]}});
const results=[];
await prepararPasta('output/planos-permissoes-20261207',{recursive:true});
try {
 const {ContextoAcesso}=await server.ssrLoadModule('/src/auth/contexto.ts');
 const {PermissoesEquipe}=await server.ssrLoadModule('/src/components/PermissoesEquipe.tsx');
 const {podeAlterar}=await server.ssrLoadModule('/src/auth/permissoes.ts');
 for(const [setor,def] of Object.entries(especialidades))for(const plano of Object.keys(recursosPorPlano))for(const perfil of ['manager','staff']){
  const a={demo:true,usuario:'teste',oficina:{id:'demo',ramo:def.ramo,especialidade:setor,perfil:'owner',codigo_plano:plano,recursos:recursosPorPlano[plano]},permite:r=>recursosPorPlano[plano].includes(r)};
  const qc=new QueryClient();
  const html=renderToStaticMarkup(h(QueryClientProvider,{client:qc},h(ContextoAcesso.Provider,{value:a},h(PermissoesEquipe,{membro:{usuario_id:'funcionario',email:'ficticio@example.test',perfil}}))));
  for(const [modulo,m] of Object.entries(modulosAcesso)){
   const esperado=(!m.recurso||a.permite(m.recurso))&&(perfil!=='staff'||['atendimentos','arquivos','agenda','catalogo'].includes(modulo));
   assert.equal(html.includes(`name="${modulo}"`),esperado,`${setor}/${plano}/${perfil}/${modulo}`);
  }
  assert.match(html,/Somente consultar/);assert.match(html,/Sem acesso/);
  assert.equal(podeAlterar({...a,oficina:{...a.oficina,modulos:{atendimentos:'leitura'}}},'work_orders'),false);
  assert.equal(podeAlterar({...a,oficina:{...a.oficina,modulos:{atendimentos:'padrao'}}},'work_orders'),true);
  results.push({setor,plano,perfil});qc.clear();
 }
 console.log('PASS',results.length,'formulários de permissão, planos e perfis nos 26 subsistemas');
}finally{await writeFile('output/planos-permissoes-20261207/perfis-ui.json',JSON.stringify({results},null,2));await server.close()}
