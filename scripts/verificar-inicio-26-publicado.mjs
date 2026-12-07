import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
const fase = process.argv[2] || 'antes';
const base = process.env.QA_BASE_URL || 'https://sistema-automotivo.vercel.app';
const out = 'output/inicio-autenticado-20261207';
await mkdir(out, {recursive:true});
const contas = JSON.parse(await readFile('output/contas-teste/20261019/credenciais.local.json','utf8')).contas;
if(contas.length !== 26 || contas.some(c=>!c.empresa.startsWith('ZZ [TESTE 20261019] '))) throw Error('Apenas 26 contas QA autorizadas');
const browser=await chromium.launch({channel:'chrome',headless:true});
const resultados=[]; let proxima=0;
async function pronto(p){await p.locator('nav[aria-label="Atalhos do celular"], .menu-lateral').first().waitFor({state:'attached',timeout:25000});}
async function tarefa(){
  while(proxima<contas.length){const c=contas[proxima++];let login;
    try {
      login=await browser.newContext({serviceWorkers:'block'});const p=await login.newPage();await p.goto(base+'/entrar');
      await p.getByLabel('E-mail',{exact:true}).fill(c.email);await p.getByLabel('Senha',{exact:true}).fill(c.senha);
      await p.getByRole('button',{name:'Entrar no sistema',exact:true}).click();await pronto(p);
      const state=await login.storageState();await login.close();login=null;
      for(const width of [1440,360]){const ctx=await browser.newContext({storageState:state,viewport:{width,height:800},serviceWorkers:'allow'}),q=await ctx.newPage();const erros=[];q.on('pageerror',e=>erros.push(e.message));
        const t=performance.now();try{await q.goto(base);await pronto(q);const ms=performance.now()-t;
          resultados.push({setor:c.especialidade,largura:width,ok:true,ms:Math.round(ms),erros});
        }catch(e){resultados.push({setor:c.especialidade,largura:width,ok:false,erro:e.message,erros});}finally{await ctx.close();}
      }
      console.log(c.especialidade,JSON.stringify(resultados.slice(-2)));
    }catch(e){resultados.push({setor:c.especialidade,etapa:'login',ok:false,erro:e.message});if(login)await login.close();}
    await writeFile(`${out}/26-${fase}.json`,JSON.stringify({base,fase,resultados},null,2));
  }
}
try{await Promise.all([tarefa(),tarefa()]);}finally{await browser.close();}
if(resultados.length!==52 || resultados.some(r=>!r.ok||r.erros?.length))process.exitCode=1;
