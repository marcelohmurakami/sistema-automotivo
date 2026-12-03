import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const mod={exports:{}};
new Function('module','exports',ts.transpileModule(readFileSync('src/lib/contaCorrenteCliente.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(mod,mod.exports);
const {preverAbatimento:preview,valorConta:parse}=mod.exports;
const docs=[{id:'nova',numero:3,data:'2026-03-01',aberto_centavos:10000},{id:'antiga',numero:1,data:'2026-01-01',aberto_centavos:5000},{id:'meio',numero:2,data:'2026-02-01',aberto_centavos:7000}];
const account={credito_centavos:0,documentos:docs};
assert.deepEqual(preview(account,8000).aplicacoes.map(x=>[x.documento.id,x.valor,x.restante]),[['antiga',5000,0],['meio',3000,4000]]);
assert.deepEqual(preview(account,8000,['nova']).aplicacoes.map(x=>[x.documento.id,x.valor]),[['nova',8000]]);
assert.equal(preview({...account,credito_centavos:3000},0).aplicacoes[0].valor,3000);
assert.equal(preview(account,30000).credito,8000);
assert.deepEqual(docs.map(d=>d.id),['nova','antiga','meio']);
for(const [text,cents] of [['1.234,56',123456],['12,5',1250],['0,01',1],['100',10000]])assert.equal(parse(text),cents);
for(const text of ['', '-10','1e5','abc','12,345','1000000000'])assert(Number.isNaN(parse(text)));
let seed=314159;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed};
for(let i=0;i<500;i++){
 const documents=Array.from({length:1+rand()%30},(_,j)=>({id:String(j),numero:j,data:'2026-01-'+String(1+j%28).padStart(2,'0'),aberto_centavos:rand()%100000}));
 const credit=rand()%100000,received=rand()%1000000,r=preview({documentos:documents,credito_centavos:credit},received);
 assert.equal(r.credito+r.aplicacoes.reduce((n,a)=>n+a.valor,0),credit+received);
 assert(r.aplicacoes.every(a=>Number.isInteger(a.valor)&&a.valor>0&&a.valor<=a.documento.aberto_centavos&&a.restante>=0));
 assert.equal(r.abatido,Math.min(credit+received,documents.reduce((n,d)=>n+d.aberto_centavos,0)));
}
console.log('PASS prévia FIFO, seleção explícita, crédito anterior, entrada brasileira e conservação de centavos em 500 carteiras.');
