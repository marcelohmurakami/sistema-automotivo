import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.QA_BASE_URL||'https://sistema-automotivo.vercel.app',fase=process.argv[2]||'antes',out='output/inicio-autenticado-20261207';await mkdir(out,{recursive:true});
const c=JSON.parse(await readFile('output/contas-teste/20261019/credenciais.local.json','utf8')).contas.find(c=>c.especialidade==='assistencia_celulares');
if(!c?.empresa.startsWith('ZZ [TESTE'))throw Error('Conta QA obrigatória');
const browser=await chromium.launch({channel:'chrome',headless:true}),resultados=[];
try{
 for(const width of [1440,360]){
  const ctx=await browser.newContext({viewport:{width,height:800},serviceWorkers:'block'}),p=await ctx.newPage(),erros=[];
  p.on('pageerror',e=>erros.push(e.message));
  await p.goto(base+'/entrar');await p.getByLabel('E-mail',{exact:true}).fill(c.email);await p.getByLabel('Senha',{exact:true}).fill(c.senha);await p.getByRole('button',{name:'Entrar no sistema',exact:true}).click();await p.locator('.estrutura-sistema').waitFor();
  // Apenas a sessão fictícia deste contexto é envelhecida. Nenhuma credencial sai do navegador.
  await p.evaluate(()=>{const k=Object.keys(localStorage).find(k=>/^sb-.*-auth-token$/.test(k));if(!k)throw Error('Sem sessão QA');const s=JSON.parse(localStorage.getItem(k));s.expires_at=1;localStorage.setItem(k,JSON.stringify(s));localStorage.setItem('qa-preservar-rascunho','rascunho de teste');});
  const pendentes=[];let bloquear=true,abortadas=0;p.on('requestfailed',r=>{if(r.url().includes('/auth/v1/token'))abortadas++;});
  await p.route('**/auth/v1/token?grant_type=refresh_token',r=>{if(bloquear)pendentes.push(r);else return r.continue()});
  const inicio=performance.now();await p.reload({waitUntil:'domcontentloaded'});
  if(fase==='antes')await p.waitForTimeout(15000);else await p.getByText('Não conseguimos validar seu acesso.',{exact:true}).waitFor({timeout:16000});
  const ms=Math.round(performance.now()-inicio),carregando=await p.getByText('Carregando seu ambiente de trabalho…',{exact:true}).count(),erro=await p.getByText('Não conseguimos validar seu acesso.',{exact:true}).count();
  assert.equal(await p.locator('.estrutura-sistema').count(),0,'não pode liberar dados sem validar sessão');
  assert.equal(await p.evaluate(()=>localStorage.getItem('qa-preservar-rascunho')),'rascunho de teste');
  if(fase==='antes')assert.equal(carregando,1);else {assert.equal(erro,1);assert.equal(carregando,0);assert.ok(abortadas>=1,'fetch preso precisa ser cancelado');}
  await p.screenshot({path:`${out}/rede-presa-${fase}-${width}.png`});
  bloquear=false;const retomada=performance.now();for(const r of pendentes)await r.continue().catch(()=>{});
  if(fase!=='antes')await p.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await p.locator('.estrutura-sistema').waitFor({timeout:18000});
  assert.equal(await p.evaluate(()=>localStorage.getItem('qa-preservar-rascunho')),'rascunho de teste');
  assert.deepEqual(erros,[]);
  resultados.push({largura:width,esperaMs:ms,carregando:!!carregando,erroRecuperavel:!!erro,fetchCancelados:abortadas,recuperacaoMs:Math.round(performance.now()-retomada),ok:true});
  console.log(JSON.stringify(resultados.at(-1)));await ctx.close();
 }
}finally{await browser.close();await writeFile(`${out}/recuperacao-${fase}.json`,JSON.stringify({base,fase,cenario:'Rede de renovação deliberadamente sem resposta, SDK e sessão QA reais',resultados},null,2));}
