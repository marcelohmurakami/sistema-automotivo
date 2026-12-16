import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
import {createRequire} from 'node:module'
import {criarCenarioSubsistemas} from './subsistemas-fixture.mjs'
import {especialidades} from '../../src/lib/especialidades.ts'

// Somente no banco de teste. O diagnóstico reserva a cota fictícia sem chamar o modelo.
process.env.DB_VALIDATION_RUNTIME ||= createRequire(import.meta.url).resolve('@electric-sql/pglite')
process.env.DB_VALIDATION_RUNTIME = process.env.DB_VALIDATION_RUNTIME.replace(/index\.cjs$/, 'index.js')
process.env.DB_VALIDATION_MIGRATION_LIMIT = '20261216122732'
const {db,registros,ids,login} = await criarCenarioSubsistemas()
try {
 const one = async (sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0]
 const call = (name, args=[])=>one(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')})`, args.map(x=> x && typeof x==='object'?JSON.stringify(x):x))
 assert.equal(Object.keys(registros).length,26)
 for (const [perfil,r] of Object.entries(registros)) {
   await login(ids[perfil])
   await call('registrar_contato_pesquisa',[r.w,r.cliente,true,'Autorização fictícia para teste local'])
   const origem=r.atendimento?'atendimento':'os'
   const id=r.atendimento || (await call('salvar_ordem_servico',[r.w,{cliente_id:r.cliente,veiculo_id:r.objeto},uuid()])).id
   await db.exec('reset role')
   if(!r.atendimento)await db.query("update public.ordens_servico set situacao='delivered',entregue_em=now() where id=$1",[id])
   else if(especialidades[perfil].ramo==='assistencia_tecnica')await db.query("update public.atendimentos_servicos set situacao='concluido',concluido_em=now(),ficha_especialidade=jsonb_set(jsonb_set(ficha_especialidade,'{etapa}','\"Entregue\"'),'{campos,recebedor}','\"Cliente QA\"') where id=$1",[id])
   else await db.query("update public.atendimentos_servicos set situacao='concluido',concluido_em=now() where id=$1",[id])
   assert.equal(await one("select count(*)::int from public.pesquisas_qualidade where documento_id=$1",[id]),0)
   await login(ids[perfil])
   const link=await call('gerar_pesquisa_qualidade',[r.w,origem,id])
   assert.ok(link.token)
   assert.equal((await call('gerar_pesquisa_qualidade',[r.w,origem,id])).id,link.id)
   assert.equal((await call('reservar_diagnostico_os',[r.w,id,uuid()])).setor,perfil)
   await assert.rejects(()=>call('reservar_sugestao_ia',[r.w,uuid(),'Caso de teste fictício']),e=>e.code==='0A000')
   await db.exec('reset role;set role service_role')
   assert.equal(await call('processar_lembretes_automaticos'),0)
   assert.equal(await call('reservar_aviso_automatico',[r.w]),null)
   await db.exec('reset role')
   assert.equal(await one("select count(*)::int from public.avisos_automaticos where oficina_id=$1",[r.w]),0)
   console.log('PASS',perfil)
 }
} finally {
 await db.close()
}
