import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {ler,conexoes,autenticar,projeto,site} from './lib/bancada-permissoes.mjs';

// Usa exclusivamente as empresas fictícias já existentes; restaura o prazo pela UI.
const base=process.env.QA_URL||'http://127.0.0.1:5191';
assert(['http://127.0.0.1:5191',site].includes(base),'Destino não autorizado');
const rodada=process.env.QA_RODADA||'local';
assert(/^[a-z0-9-]+$/.test(rodada));
const out=`output/correcao-cliques-os-20261211/${rodada}`;
await mkdir(out,{recursive:true});
const m=await ler('credenciais.local.json'),conn=await conexoes();
const setores=process.env.QA_SETORES?.split(',');
const papel=process.env.QA_PAPEL||'dono',plano=process.env.QA_PLANO||'complete';
const empresas=m.empresas.filter(e=>e.plano===plano&&(!setores||setores.includes(e.setor)));
const b=await chromium.launch({headless:true,channel:'chrome'}),resultados=[];
async function testar(e,u,session,width,c){
 const tag=`${e.setor}-${plano}-${papel}-${width}`,casos=[],erros=[];
 const ctx=await b.newContext({viewport:{width,height:width===360?800:1000},isMobile:width===360,hasTouch:width===360,timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
 await ctx.addInitScript(({session,project})=>localStorage.setItem(`sb-${project}-auth-token`,JSON.stringify(session)),{session,project:projeto});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);
 p.on('pageerror',e=>erros.push(e.message));
 const auto=e.ramo==='automotivo',rota=auto?'/ordens-servico':'/atendimentos';
 let id,original,alterado=false;
 const selector=auto?'.registro-os':'.servico-card';
 const lista=()=>p.locator(selector).first();
 const dialogo=()=>p.locator('dialog[open]').last();
 p.on('request',r=>{
  if(r.url().endsWith(auto?'/consultar_ordem_servico':'/consultar_detalhes_atendimento')){
   const args=r.postDataJSON();id=auto?args.p_os:args.p_atendimento;
  }
 });
 const consultar=async()=>{
  assert(id,'Consulta não informou o documento');
  const r=await c.rpc(auto?'consultar_ordem_servico':'consultar_detalhes_atendimento',{p_oficina:e.id,...(auto?{p_os:id}:{p_atendimento:id})});
  if(r.error)throw Error(r.error.message);return auto?r.data:r.data.atendimento;
 };
 const estavel=d=>Object.fromEntries((auto?['id','situacao','total_centavos','desconto_centavos','cliente_id','veiculo_id','itens','tipo_servico']:['id','situacao','valor_centavos','cliente_id','objeto_id','titulo']).map(k=>[k,d[k]]));
 const caso=async(nome,fn)=>{const start=performance.now();await fn();casos.push({nome,segundos:+((performance.now()-start)/1000).toFixed(3),ok:true})};
 const fechar=async()=>{await dialogo().getByRole('button',{name:'Fechar janela',exact:true}).click();await p.locator('dialog[open]').waitFor({state:'hidden'})};
 const abrirPrazo=async()=>{
  await lista().getByRole('button',{name:/Alterar entrega/}).click();
  await dialogo().locator('input[name="entrega_prevista_em"]').waitFor();
  assert.equal(await p.locator('dialog[open]').count(),1,'Atalho abriu também os detalhes');
  assert.match(await dialogo().locator('h2').innerText(),/Entrega/);
 };
 const salvarPrazo=async(valor)=>{
  await dialogo().locator('input[name="entrega_prevista_em"]').fill(valor);
  await dialogo().getByRole('button',{name:'Salvar entrega',exact:true}).click();
  await p.locator('dialog[open]').waitFor({state:'hidden'});
 };
 try{
  await caso('Abrir lista',async()=>{await p.goto(base+rota);await lista().waitFor({timeout:40000})});
  for(const [nome,alvo] of [
   ['Cliente',auto?'.os-lista-identificacao > small':'.servico-linha-abrir > span'],
   ['Valor',auto?'.os-lista-total':'.servico-linha-resumo > strong'],
   ['Espaço da linha',null],
   ['Teclado',auto?'.os-lista-numero':'.servico-linha-abrir'],
  ])await caso(`Consultar por ${nome}`,async()=>{
   if(nome==='Teclado'){await lista().locator(alvo).focus();await p.keyboard.press('Enter')}
   else if(alvo)await lista().locator(alvo).click();else {
    const box=await lista().boundingBox();
    await lista().click({position:{x:8,y:box.height/2}});
   }
   await dialogo().locator('h2').filter({hasText:/#/}).waitFor();
   await p.getByText('Carregando atendimento…',{exact:true}).waitFor({state:'hidden'});
   assert.equal(await dialogo().getByRole('alert').count(),0,'Erro ao consultar OS');
   await fechar();
  });
  await caso('Selecionar texto sem abrir',async()=>{
   const el=lista().locator(auto?'.os-lista-identificacao > small':'.servico-linha-resumo > strong');
   await el.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);window.getSelection().removeAllRanges();window.getSelection().addRange(range)});
   await el.dispatchEvent('click',{button:0});assert.equal(await p.locator('dialog[open]').count(),0);
   await p.evaluate(()=>window.getSelection().removeAllRanges());
  });
  if(papel==='consulta'){
   await caso('Consulta não oferece atalhos de alteração',async()=>assert.equal(await lista().getByRole('button',{name:/Alterar (entrega|ícone|situação)/}).count(),0));
  }else{
   const antes=await consultar();
   await caso('Abrir somente atalho de prazo',abrirPrazo);
   original=await dialogo().locator('input[name="entrega_prevista_em"]').inputValue();
   const novo=width===360?'2027-02-04T11:25':'2027-02-03T16:35';
   await caso('Salvar novo prazo',async()=>{alterado=true;await salvarPrazo(novo)});
   await caso('Prazo persiste após recarregar',async()=>{
    await p.reload();await lista().waitFor({timeout:40000});await abrirPrazo();
    assert.equal(await dialogo().locator('input[name="entrega_prevista_em"]').inputValue(),novo);
    const depois=await consultar();assert.deepEqual(estavel(depois),estavel(antes),'Prazo alterou outros dados');
    await p.screenshot({path:`${out}/${tag}-prazo.png`});await fechar();
   });
   await caso('Restaurar prazo original',async()=>{await abrirPrazo();await salvarPrazo(original);alterado=false;const d=await consultar();const prazo=x=>(auto?x.entrega_prevista_em:x.dados.entrega_prevista_em)||null;assert.equal(prazo(d),prazo(antes))});
   for(const campo of ['ícone','situação'])await caso(`Atalho de ${campo} independente`,async()=>{
    await lista().getByRole('button',{name:new RegExp('Alterar '+campo)}).click();
    await dialogo().waitFor();assert.equal(await p.locator('dialog[open]').count(),1);
    assert.match(await dialogo().locator('h2').innerText(),campo==='ícone'?/Ícone/:/Situação/);await fechar();
   });
  }
  await caso('Sem transbordamento horizontal',async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)));
  await caso('Sem erros de JavaScript',async()=>assert.deepEqual(erros,[]));
  await p.screenshot({path:`${out}/${tag}-lista.png`});
 }catch(error){casos.push({nome:'Falha',ok:false,erro:error.message});await p.screenshot({path:`${out}/${tag}-falha.png`}).catch(()=>{});}
 finally{
  if(alterado){try{if(await p.locator('dialog[open]').count())await fechar();await abrirPrazo();await salvarPrazo(original);casos.push({nome:'Prazo restaurado após falha',ok:true})}catch(error){casos.push({nome:'Restauração pendente',ok:false,erro:error.message})}}
  const r={setor:e.setor,plano,papel,width,casos,erros};resultados.push(r);await writeFile(`${out}/${tag}.json`,JSON.stringify(r,null,2));await ctx.close();console.log(`${tag}: ${casos.filter(x=>x.ok).length} OK; ${casos.filter(x=>!x.ok).length} falhas`);
 }
}
try{
 let cursor=0;
 await Promise.all(Array.from({length:2},async()=>{while(cursor<empresas.length){const e=empresas[cursor++];assert(e.nome.startsWith('ZZ [QA PERMISSÕES 20261207]'));const u=e.usuarios.find(u=>u.papel===papel),c=conn.novo();await autenticar(c,u);const session=(await c.auth.getSession()).data.session;for(const width of [1440,360])await testar(e,u,session,width,c)}}));
}finally{await b.close();await writeFile(`${out}/resultado.json`,JSON.stringify({url:base,em:new Date().toISOString(),resultados},null,2))}
assert.equal(resultados.flatMap(r=>r.casos).filter(c=>!c.ok).length,0,'Há casos com falha');
