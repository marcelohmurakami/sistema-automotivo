import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {pasta,projeto,site,ler,salvar} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Percorre os módulos publicados em modo de consulta. Use --publicado.');process.exit(0)}
const m=await ler('credenciais.local.json'),b=await chromium.launch({channel:'chrome',headless:true});
const rodada=process.argv.find(x=>x.startsWith('--rodada='))?.split('=')[1]||'antes';
const mobile=process.argv.includes('--mobile'),width=mobile?360:1440;
const destino=`navegacao-consulta-${mobile?'mobile-':''}${rodada}`;
await mkdir(`${pasta}/${destino}`,{recursive:true});
const rotas=new Set(['/catalogo','/clientes','/estoque','/localizacao','/compras','/fornecedores','/funcionarios','/laudos','/agenda','/relatorios','/garantias','/historico','/meu-site','/execucao-offline','/contratos','/oportunidades','/comissoes','/contas','/financeiro','/orcamentos']);
try{
 for(const e of m.empresas.filter(e=>e.plano==='complete'&&(!process.argv.includes('--piloto')||['mecanica','assistencia_geral'].includes(e.setor)))){
  const file=`${destino}/${e.setor}.json`;try{if((await ler(file)).completo)continue}catch(err){if(err.code!=='ENOENT')throw err}
  const sessao=await ler(`sessoes.local/${e.setor}-${e.plano}-consulta.json`),ctx=await b.newContext({viewport:{width,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'}),p=await ctx.newPage(),casos=[];
  await ctx.addInitScript(({s,k})=>{if(!localStorage.getItem(k))localStorage.setItem(k,JSON.stringify(s))},{s:sessao,k:`sb-${projeto}-auth-token`});
  let rede=[],erros=[];
  p.on('response',r=>{if(r.status()>=400&&r.url().includes('/rest/v1/'))rede.push({status:r.status(),url:new URL(r.url()).pathname})});p.on('pageerror',e=>erros.push(e.message));
  try{
   await p.goto(site,{waitUntil:'domcontentloaded'});await p.locator('#conteudo h1').first().waitFor({timeout:25000});
   const hrefs=mobile?['/relatorios']:[...new Set(await p.locator('.sidebar-desktop a[href]').evaluateAll(as=>as.map(a=>a.getAttribute('href'))))].filter(h=>rotas.has(h));if(!mobile)assert.ok(hrefs.length>=14,'Menu incompleto para o plano Completo');
   for(const href of hrefs){
    rede=[];erros=[];const t=performance.now();let erro;
    try{
     await p.goto(site+href,{waitUntil:'domcontentloaded'});await p.locator(href==='/execucao-offline'?'h1':'#conteudo h1').first().waitFor({timeout:25000});await p.waitForLoadState('networkidle',{timeout:10000});
     assert.equal(await p.locator('#conteudo .estado-acesso').count(),0,'Acesso de leitura bloqueado');
     assert.equal(await p.getByText('Não conseguimos abrir esta tela.',{exact:true}).count(),0);
     assert.deepEqual(rede,[],'Requisição de leitura falhou');assert.deepEqual(erros,[]);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Página com rolagem horizontal');
    }catch(err){erro=err.message.slice(0,1000)}
    casos.push({nome:`Consulta ${href}`,ok:!erro,ms:Math.round(performance.now()-t),erro,rede:[...rede],erros:[...erros]});
   }
   await salvar(file,{setor:e.setor,plano:e.plano,perfil:'consulta',width,casos,completo:true});console.log(`NAVEGAÇÃO ${e.setor}/${width}: ${casos.length} rotas, ${casos.filter(c=>!c.ok).length} falhas`);
  }finally{await ctx.close()}
 }
}finally{await b.close()}
