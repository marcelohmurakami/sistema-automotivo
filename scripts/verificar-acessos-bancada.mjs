import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {pasta,salvar} from './lib/bancada-permissoes.mjs';
const browser=await chromium.launch({channel:'chrome',headless:true}),checks=[];
try{
 const page=await browser.newPage();await page.goto(pathToFileURL(resolve(pasta,'acessos-privados.html')).href,{waitUntil:'domcontentloaded'});
 assert.equal(await page.locator('article').count(),78);checks.push('78 empresas no HTML');
 assert.equal(await page.locator('article section').count(),390);checks.push('390 usuários no HTML');
 assert.equal(await page.locator('button[data-copiar]').count(),780);checks.push('Email e senha possuem botão copiar');
 await page.getByRole('textbox',{name:'Filtrar empresas'}).fill('retifica');assert.equal(await page.locator('article:visible').count(),3);checks.push('Busca ignora acentos e encontra os três planos');
 await page.getByRole('textbox',{name:'Filtrar empresas'}).fill('intermediário');assert.equal(await page.locator('article:visible').count(),26);checks.push('Filtro por plano retorna 26 empresas');
 await page.setViewportSize({width:360,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));checks.push('HTML cabe na largura de 360 px');
 await salvar('acessos-verificacao.json',{ok:true,checks});console.log(`PASS ${checks.length} verificações do caderno HTML; nenhuma senha exibida no log.`);
}finally{await browser.close()}
