import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {pasta,site,projeto,ler,salvar,nivelEsperado} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Teste do site publicado com usuários QA. Use --publicado explicitamente.');process.exit(0)}
const rodada=process.argv.find(x=>x.startsWith('--rodada='))?.split('=')[1]||'antes',limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78);
const manifesto=await ler('credenciais.local.json');await mkdir(`${pasta}/ui-${rodada}/imagens`,{recursive:true});
const rotas={'/':'atendimentos','/atendimentos':'atendimentos','/ordens-servico':'atendimentos','/orcamentos':'orcamentos','/documentos':'orcamentos','/clientes':'clientes','/objetos':'clientes','/catalogo':'catalogo','/estoque':'estoque','/historico':'historico','/financeiro':'financeiro','/contas':'contas_clientes','/funcionarios':'equipe','/localizacao':'localizacao','/compras':'compras','/suprimentos':'compras','/fornecedores':'fornecedores','/laudos':'laudos','/garantias':'garantias','/agenda':'agenda','/produtividade':'agenda','/relatorios':'relatorios','/execucao-offline':'offline','/comissoes':'comissoes','/contratos':'contratos','/oportunidades':'oportunidades','/meu-site':'site'};
const browser=await chromium.launch({channel:'chrome',headless:true});
async function testar(e,u,width){
 const tag=`${e.setor}-${e.plano}-${u.papel}-${width}`,arquivo=`ui-${rodada}/${tag}.json`;try{if((await ler(arquivo)).completo)return}catch(err){if(err.code!=='ENOENT')throw err}
 const sessao=await ler(`sessoes.local/${e.setor}-${e.plano}-${u.papel}.json`),ctx=await browser.newContext({viewport:{width,height:900},isMobile:width===360,hasTouch:width===360,serviceWorkers:'block'}),p=await ctx.newPage(),casos=[],erros=[],falhasRede=[];
 const goto=url=>p.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
 p.on('pageerror',err=>erros.push(err.message));p.on('response',res=>{if(res.status()>=400&&res.url().includes('/rest/v1/'))falhasRede.push({status:res.status(),rota:new URL(res.url()).pathname})});
 await ctx.addInitScript(({s,k,host})=>{if(location.origin===host&&!localStorage.getItem(k))localStorage.setItem(k,JSON.stringify(s));},{s:sessao,k:`sb-${projeto}-auth-token`,host:site});
 const caso=async(nome,f)=>{const t=performance.now();try{await f();casos.push({nome,ok:true,ms:Math.round(performance.now()-t)})}catch(err){casos.push({nome,ok:false,ms:Math.round(performance.now()-t),erro:err.message.slice(0,700)})}};
 try{
  await caso('Abre o sistema com sessão real',async()=>{await goto(site);await p.locator('.estrutura-sistema').waitFor({timeout:25000});await p.locator('#conteudo h1').first().waitFor({timeout:20000});assert.equal(await p.getByText('Não conseguimos abrir esta tela.',{exact:true}).count(),0);assert.equal(await p.locator('#conteudo .estado-acesso').count(),0,'Tela inicial bloqueada indevidamente')});
  await caso('Página não ultrapassa a largura da tela',async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)));
  await caso('Menu respeita o plano e a função',async()=>{
   if(width===360)await p.getByRole('button',{name:'Abrir menu',exact:true}).click();
   const menu=width===360?p.getByRole('dialog'):p.locator('.sidebar-desktop');
   const hrefs=await menu.locator('a[href]').evaluateAll(as=>as.map(a=>a.getAttribute('href')));
   assert.ok(hrefs.length>0,'Menu vazio');
   for(const href of hrefs)if(rotas[href])assert.notEqual(nivelEsperado(e.plano,u.papel,rotas[href]),'nenhum',`Menu expõe ${href}`);
   if(width===360)await p.keyboard.press('Escape');
  });
  await caso('Acesso direto à rota financeira respeita permissão',async()=>{
   await goto(site+'/financeiro');
   if(nivelEsperado(e.plano,u.papel,'financeiro')==='nenhum')await p.getByRole('heading',{name:u.papel==='tecnico'?'Disponível à gerência da empresa.':'Este recurso não está disponível para seu acesso.'}).waitFor({timeout:20000});
   else{await p.locator('#conteudo h1').first().waitFor({timeout:20000});assert.equal(await p.getByRole('heading',{name:'Este recurso não está disponível para seu acesso.'}).count(),0);}
  });
  await caso('Retorna às ordens e exibe os dados da bancada',async()=>{
   await goto(site+(e.ramo==='automotivo'?'/ordens-servico':'/atendimentos'));
   await p.locator('#conteudo').getByText('QA Permissões - Ana',{exact:false}).filter({visible:true}).first().waitFor({timeout:22000});
   if(u.papel==='tecnico'){assert.equal(await p.locator('#conteudo').getByText('QA Permissões - Bruno',{exact:false}).count(),0);assert.equal(await p.locator('#conteudo').getByText('QA Permissões - Carla',{exact:false}).count(),0);}
  });
  await caso('Sem falha de JavaScript',async()=>assert.deepEqual(erros,[]));
  if(u.papel==='dono'||u.papel==='tecnico'||casos.some(c=>!c.ok))await p.screenshot({path:`${pasta}/ui-${rodada}/imagens/${tag}.png`,fullPage:true});
 }finally{await salvar(arquivo,{setor:e.setor,plano:e.plano,perfil:u.papel,width,casos,erros,falhasRede,completo:true});await ctx.close();console.log(`UI ${tag}: ${casos.filter(c=>!c.ok).length} falhas`)}
}
try{let cursor=0;const setor=process.argv.find(x=>x.startsWith('--setor='))?.split('=')[1];const jobs=manifesto.empresas.filter(e=>!setor||e.setor===setor).slice(0,limite).flatMap(e=>e.usuarios.flatMap(u=>[360,1440].map(w=>({e,u,w}))));const workers=Number(process.argv.find(x=>x.startsWith('--workers='))?.split('=')[1]||1);await Promise.all(Array.from({length:workers},async()=>{while(cursor<jobs.length){const j=jobs[cursor++];await testar(j.e,j.u,j.w)}}))}finally{await browser.close()}
