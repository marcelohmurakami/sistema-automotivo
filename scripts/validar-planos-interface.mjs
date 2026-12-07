import {chromium} from 'playwright';
import {mkdir,writeFile,readFile,stat} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {especialidades} from '../src/lib/especialidades.ts';
const pasta='output/planos-permissoes-20261207/interface';await mkdir(pasta,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});const resultados=[];
try{
 for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
  const context=await browser.newContext({viewport});
  await context.route(/supabase\.(co|in)\//,r=>r.abort());
  const root=resolve(process.env.QA_PREVIEW_ROOT || 'output/planos-permissoes-20261207/preview');
  await context.route('http://patio.local/**',async route=>{
    const pathname=decodeURIComponent(new URL(route.request().url()).pathname);
    let file=resolve(root,'.'+pathname);
    if(!file.startsWith(root))return route.abort();
    if(!(await stat(file).catch(()=>null))?.isFile())file=resolve(root,'index.html');
    const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
    await route.fulfill({body:await readFile(file),contentType:types[extname(file)]||'application/octet-stream'});
  });
  await context.addInitScript(()=>{
    const p=new URLSearchParams(location.search);
    if(!p.has('qa_plano'))return;
    const ramo=p.get('qa_ramo');
    sessionStorage.setItem('patio_demo','sim');sessionStorage.setItem('patio_plano_demo',p.get('qa_plano'));sessionStorage.setItem('patio_ramo_demo',ramo);
    localStorage.setItem(`patio_especialidade:${ramo==='automotivo'?'demonstracao':`demo-${ramo}`}`,p.get('qa_setor'));
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const [setor,def] of Object.entries(especialidades))for(const plano of ['basic','intermediate','complete']){
   const start=performance.now();await page.goto(`http://patio.local/planos?qa_plano=${plano}&qa_ramo=${def.ramo}&qa_setor=${setor}`);
   await page.getByRole('heading',{name:'Seu plano.'}).waitFor({timeout:45000});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
   const cards=await page.locator('.cartao-plano').count();
   if(overflow||cards!==3||errors.length)throw Error(JSON.stringify({setor,plano,viewport,overflow,cards,errors}));
   await page.goto('http://patio.local/financeiro');
   if(plano==='basic')await page.getByRole('heading',{name:'Este recurso não está disponível para seu acesso.'}).waitFor();
   else await page.getByRole('heading').first().waitFor();
   if(['mecanica','assistencia_geral','manutencao_geral','limpeza_geral'].includes(setor)){
    await page.goto('http://patio.local/planos');await page.locator('.grade-planos').waitFor();
    await page.screenshot({path:`${pasta}/${setor}-${plano}-${viewport.width}.png`,fullPage:true});
   }
   resultados.push({setor,plano,largura:viewport.width,ms:performance.now()-start,cards,overflow});console.log('PASS',setor,plano,viewport.width);
  }
  await context.close();
 }
}catch(e){console.error(e.message);process.exitCode=1}
finally{await writeFile(`${pasta}/resultados.json`,JSON.stringify({ok:!process.exitCode,resultados},null,2));await browser.close()}
