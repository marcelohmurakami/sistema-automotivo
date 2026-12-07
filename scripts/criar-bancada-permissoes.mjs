import {randomBytes,randomUUID} from 'node:crypto';
import {open,unlink} from 'node:fs/promises';
import {especialidades} from '../src/lib/especialidades.ts';
import {pasta,projeto,lote,planos,perfis,restricoes,salvar,ler,conferir,conexoes,autenticar} from './lib/bancada-permissoes.mjs';
const limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78);
if(!process.argv.includes('--aplicar')){console.log('Plano: 26 setores x 3 planos = 78 empresas; 5 usuários por empresa = 390 usuários. Use --aplicar.');process.exit(0)}
let m;try{m=await ler('credenciais.local.json')}catch(e){if(e.code!=='ENOENT')throw e;m={projeto,lote,criadoEm:new Date().toISOString(),empresas:Object.entries(especialidades).flatMap(([setor,d])=>Object.keys(planos).map(plano=>({setor,ramo:d.ramo,nomeSetor:d.nome,plano,nome:`ZZ [QA PERMISSÕES 20261207] ${d.nome} - ${planos[plano].nome}`,chave:randomUUID(),usuarios:Object.entries(perfis).map(([papel,perfil])=>({papel,perfil,email:`qa.p261207.${setor}.${plano}.${papel}@example.com`,senha:`Qa!${randomBytes(24).toString('base64url')}`}))})))}};
if(m.projeto!==projeto||m.lote!==lote||m.empresas.length!==78)throw Error('Manifesto incompatível');
await salvar('credenciais.local.json',m);const lock=await open(`${pasta}/provisionamento.lock`,'wx');
try{
 const {admin,novo}=await conexoes(),existentes=new Map();
 for(let page=1;;page++){const d=conferir(await admin.auth.admin.listUsers({page,perPage:1000}),'Consultar usuários');for(const u of d.users)if(u.app_metadata?.qa_lote===lote||u.email?.startsWith('qa.p261207.'))existentes.set(u.email,u);if(d.users.length<1000)break;}
 for(const [i,e] of m.empresas.slice(0,limite).entries()){
  if(e.provisionada){console.log(`EXISTE ${i+1}/78 ${e.setor}/${e.plano}`);continue;}
  for(const u of e.usuarios){
   let a=existentes.get(u.email);
   if(a&&(a.app_metadata?.qa_lote!==lote||a.app_metadata?.qa_setor!==e.setor||a.app_metadata?.qa_plano!==e.plano||a.app_metadata?.qa_papel!==u.papel))throw Error('Colisão com usuário externo ao lote');
   if(!a){a=conferir(await admin.auth.admin.createUser({email:u.email,password:u.senha,email_confirm:true,app_metadata:{qa_lote:lote,qa_setor:e.setor,qa_plano:e.plano,qa_papel:u.papel},user_metadata:{nome:`QA ${u.papel} ${e.nomeSetor}`}}),'Criar usuário QA').user;existentes.set(u.email,a)}
   if(u.id&&u.id!==a.id)throw Error('Identidade do usuário mudou');u.id=a.id;await salvar('credenciais.local.json',m);
  }
  const owner=e.usuarios.find(u=>u.papel==='dono'),c=novo();await autenticar(c,owner);
  const access=conferir(await c.rpc('consultar_meu_acesso'),'Conferir vínculos');
  if(access.some(a=>a.nome!==e.nome||a.especialidade!==e.setor)||access.length>1)throw Error('Dono QA vinculado a empresa inesperada');
  const id=conferir(await c.rpc('configurar_nova_empresa',{p_chave:e.chave,p_nome:e.nome,p_telefone:'',p_endereco:{},p_ramo:e.ramo,p_especialidade:e.setor}),'Criar empresa QA');
  if(e.id&&e.id!==id)throw Error('Empresa mudou');e.id=id;await salvar('credenciais.local.json',m);
  const sub=conferir(await admin.from('assinaturas_oficina').select('provedor_cobranca,assinatura_provedor_id').eq('oficina_id',id).single(),'Conferir assinatura');
  if(sub.provedor_cobranca||sub.assinatura_provedor_id)throw Error('Cobrança externa: não alterar');
  const updated=conferir(await admin.from('assinaturas_oficina').update({codigo_plano:e.plano,situacao:'active',valido_ate:null}).eq('oficina_id',id).is('provedor_cobranca',null).is('assinatura_provedor_id',null).select('oficina_id'),'Configurar plano QA');if(updated.length!==1)throw Error('Assinatura divergente');
  for(const u of e.usuarios.filter(u=>u.papel!=='dono')){
   const vinc=conferir(await admin.from('membros_oficina').select('oficina_id,perfil').eq('usuario_id',u.id),'Consultar vínculos QA');
   if(vinc.some(v=>v.oficina_id!==id||v.perfil!==u.perfil))throw Error('Vínculo incompatível');
   if(!vinc.length)conferir(await admin.from('membros_oficina').insert({oficina_id:id,usuario_id:u.id,perfil:u.perfil,empresa_padrao:true}),'Vincular usuário QA');
   const regras=restricoes(u.papel);if(Object.keys(regras).length){const r=conferir(await admin.from('restricoes_acesso').select('revisao').eq('oficina_id',id).eq('usuario_id',u.id).maybeSingle(),'Consultar restrições');conferir(await c.rpc('salvar_restricoes_acesso',{p_oficina:id,p_usuario:u.id,p_regras:regras,p_revisao:r?.revisao||0}),'Restringir usuário QA')}
  }
  e.provisionada=new Date().toISOString();await salvar('credenciais.local.json',m);console.log(`CRIADA ${i+1}/78 ${e.setor}/${e.plano}: 5 usuários`);
 }
}finally{await lock.close();await unlink(`${pasta}/provisionamento.lock`)}
