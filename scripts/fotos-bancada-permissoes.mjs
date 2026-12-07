import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {pasta,ler,salvar,conexoes,autenticar,nivelEsperado,conferir} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Envia e confere fotos nas empresas QA. Use --publicado explicitamente.');process.exit(0)}
const m=await ler('credenciais.local.json'),{novo}=await conexoes(),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDn0AAAAASUVORK5CYII=','base64');
const limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78),rodada=process.argv.find(x=>x.startsWith('--rodada='))?.split('=')[1]||'antes';
await mkdir(`${pasta}/fotos-${rodada}`,{recursive:true});await mkdir(`${pasta}/fotos-dados`,{recursive:true});
for(const e of m.empresas.slice(0,limite)){
 const file=`fotos-${rodada}/${e.setor}-${e.plano}.json`;try{if((await ler(file)).completo)continue}catch(err){if(err.code!=='ENOENT')throw err}
 const s=await ler(`dados/${e.setor}-${e.plano}.json`),auto=e.ramo==='automotivo',dfile=`fotos-dados/${e.setor}-${e.plano}.json`;let fotos;try{fotos=await ler(dfile)}catch{fotos=[]}
 const c=novo();await autenticar(c,e.usuarios[0]);const rpc=(n,a)=>c.rpc(n,{p_oficina:e.id,...a});
 for(let i=0;i<2;i++){
  if(!fotos[i]){fotos[i]=conferir(await rpc(auto?'reservar_foto_os':'reservar_foto_atendimento',{[auto?'p_os':'p_atendimento']:s.documentos[i].id,p_fase:auto?'before':'antes',p_nome:'foto-ficticia.png',p_mime:'image/png',p_tamanho:png.length,p_legenda:'Foto fictícia da bancada de permissões'}),'Reservar foto QA');await salvar(dfile,fotos)}
  if(!fotos[i].enviada){const up=await c.storage.from('workshop-files').upload(fotos[i].caminho,png,{contentType:'image/png',upsert:false});if(up.error&&up.error.statusCode!=='409')conferir(up,'Enviar foto QA');conferir(await rpc(auto?'confirmar_foto_os':'confirmar_foto_atendimento',{...(!auto?{p_atendimento:s.documentos[i].id}:{}),p_arquivo:fotos[i].id}),'Confirmar foto QA');fotos[i].enviada=true;await salvar(dfile,fotos)}
 }
 const casos=[];for(const u of e.usuarios){const cli=novo();await autenticar(cli,u);for(let i=0;i<2;i++){
  const esperado=nivelEsperado(e.plano,u.papel,'arquivos')!=='nenhum'&&(u.papel!=='tecnico'||i===0),t=performance.now();const res=await cli.storage.from('workshop-files').createSignedUrl(fotos[i].caminho,60);casos.push({perfil:u.papel,nome:i?'Imagem da ordem do colega':'Imagem da ordem atribuída',esperado,ok:esperado?!res.error&&!!res.data.signedUrl:!!res.error&&!res.data?.signedUrl,ms:Math.round(performance.now()-t),erro:res.error?.message});
  if(auto){const d=await cli.rpc('consultar_ordem_servico',{p_oficina:e.id,p_os:s.documentos[i].id});if(!d.error&&nivelEsperado(e.plano,u.papel,'arquivos')==='nenhum')casos.push({perfil:u.papel,nome:'Detalhe omite metadados das fotos bloqueadas',ok:!d.data.fotos?.length});}
 }}
 await salvar(file,{setor:e.setor,plano:e.plano,casos,completo:true});console.log(`FOTOS ${e.setor}/${e.plano}: ${casos.filter(x=>!x.ok).length} falhas`);
}
