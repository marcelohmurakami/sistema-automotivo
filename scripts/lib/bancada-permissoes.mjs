import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import {setTimeout as esperar} from 'node:timers/promises';
export const pasta = 'output/bancada-permissoes-20261207';
export const projeto = 'hzihxtjirttetnfdujcx';
export const site = 'https://sistema-automotivo.vercel.app';
export const lote = 'permissoes-20261207';
// Expectativa independente da implementação: contrato aprovado pelo proprietário.
export const modulos = {
 atendimentos:1, orcamentos:1, clientes:1, catalogo:1, estoque:1, historico:1, arquivos:1,
 financeiro:2, contas_clientes:2, equipe:2, localizacao:2, compras:2, fornecedores:2,
 laudos:2, garantias:2, agenda:2, relatorios:2, offline:2,
 comissoes:3, contratos:3, oportunidades:3, site:3, integracoes:3, administracao:0,
};
export const planos = {basic:{nome:'Básico',nivel:1},intermediate:{nome:'Intermediário',nivel:2},complete:{nome:'Completo',nivel:3}};
export const perfis = {dono:'owner',gerente:'manager',tecnico:'staff',consulta:'manager',restrito:'manager'};
export function restricoes(perfil){
 if(perfil==='consulta') return Object.fromEntries(Object.keys(modulos).map(m=>[m,'leitura']));
 if(perfil==='restrito') return Object.fromEntries(Object.keys(modulos).map(m=>[m,m==='atendimentos'?'padrao':['clientes','catalogo'].includes(m)?'leitura':'nenhum']));
 return {};
}
export function nivelEsperado(plano,perfil,modulo){
 if(modulos[modulo]>planos[plano].nivel)return 'nenhum';
 if(perfil==='tecnico') return ['atendimentos','arquivos'].includes(modulo)?'padrao':['catalogo','agenda'].includes(modulo)?'leitura':'nenhum';
 return restricoes(perfil)[modulo]||'padrao';
}
export async function salvar(nome,dados){await mkdir(pasta,{recursive:true});const p=`${pasta}/${nome}`;await writeFile(p+'.tmp',JSON.stringify(dados,null,2),{mode:0o600});for(let n=0;;n++){try{await rename(p+'.tmp',p);break}catch(e){if(!['EPERM','EBUSY'].includes(e.code)||n===10)throw e;await esperar(100*(n+1))}}}
export async function ler(nome){return JSON.parse(await readFile(`${pasta}/${nome}`,'utf8'));}
export function conferir(r,operacao){if(r.error)throw Object.assign(new Error(`${operacao}: ${r.error.code||r.error.status||'ERRO'} ${r.error.message||''}`),{code:r.error.code,status:r.error.status});return r.data;}
export async function authQA(operacao,fn){for(let n=0;n<15;n++){const r=await fn();if(r.error?.status===429){console.log('Limite de autenticação: aguardando 60 segundos para continuar a bancada.');await esperar(60000);continue}return conferir(r,operacao)}throw Error(`${operacao}: limite de autenticação persiste`)}
export async function conexoes(){
 const env=parseEnv(await readFile('.env.local','utf8')),adminEnv=parseEnv(await readFile('output/contas-teste/admin.env.local','utf8'));
 if(env.VITE_SUPABASE_URL!==`https://${projeto}.supabase.co`)throw Error('Projeto inesperado');
 const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,init={})=>fetch(url,{...init,signal:init.signal||AbortSignal.timeout(25000)})}};
 return {url:env.VITE_SUPABASE_URL,key:env.VITE_SUPABASE_PUBLISHABLE_KEY,novo:()=>createClient(env.VITE_SUPABASE_URL,env.VITE_SUPABASE_PUBLISHABLE_KEY,options),admin:createClient(env.VITE_SUPABASE_URL,adminEnv.SUPABASE_SERVICE_ROLE_KEY,options)};
}
export async function autenticar(c,u){
 const inicio=performance.now(),match=/^qa\.p261207\.(.+)\.(basic|intermediate|complete)\.(dono|gerente|tecnico|consulta|restrito)@example\.com$/.exec(u.email);
 const arquivo=match?`sessoes.local/${match[1]}-${match[2]}-${match[3]}.json`:null;
 if(arquivo){try{const s=await ler(arquivo),r=await c.auth.setSession(s);if(!r.error&&r.data.session?.user?.id===u.id){await salvar(arquivo,r.data.session);return Math.round(performance.now()-inicio)}}catch(e){if(e.code!=='ENOENT')console.log('Sessão QA será autenticada novamente.')}}
 for(let n=0;n<12;n++){
  const r=await c.auth.signInWithPassword({email:u.email,password:u.senha});
  if(r.error?.status===429){console.log('Limite de logins: aguardando 60 segundos, sem alterar a proteção do servidor.');await esperar(60000);continue}
  const data=conferir(r,'Login QA');if(arquivo){await mkdir(`${pasta}/sessoes.local`,{recursive:true});await salvar(arquivo,data.session)}return Math.round(performance.now()-inicio);
 }
 throw Error('Limite de autenticação persiste; conferir novamente após a janela do servidor.');
}
