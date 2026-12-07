import test from 'node:test';
import assert from 'node:assert/strict';
import { limitarEsperaSessao } from '../src/auth/esperaSessao.ts';
import { repetirConsultaAcesso } from '../src/auth/repeticaoConsultaAcesso.ts';
test('sessão que responde não recebe atraso artificial', async()=>{
  assert.deepEqual(await limitarEsperaSessao(Promise.resolve({ok:true}),100),{ok:true});
});
test('promise que nunca termina libera erro de recuperação, sem repetir três esperas', async()=>{
  await assert.rejects(limitarEsperaSessao(new Promise(()=>{}),20),e=>e.code==='AUTH0'&&e.name==='TimeoutError'&&!repetirConsultaAcesso(0,e));
});
test('falha original de autenticação não é mascarada', async()=>{
  const erro=Object.assign(new Error('permissão negada'),{status:403});
  await assert.rejects(limitarEsperaSessao(Promise.reject(erro)),e=>e===erro);
});
test('resposta posterior ao limite não gera rejeição sem tratamento', async()=>{
  let rejeitar; const operacao=new Promise((_,r)=>{rejeitar=r});
  await assert.rejects(limitarEsperaSessao(operacao,20));rejeitar(Error('resposta tardia'));await new Promise(r=>setImmediate(r));
});
