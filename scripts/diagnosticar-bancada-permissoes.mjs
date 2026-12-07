import {ler,conexoes,autenticar} from './lib/bancada-permissoes.mjs';
const m=await ler('credenciais.local.json'),{novo}=await conexoes();
for(const setor of ['mecanica','assistencia_geral']){
 const e=m.empresas.find(e=>e.setor===setor&&e.plano==='complete'),s=await ler(`dados/${e.setor}-${e.plano}.json`);
 for(const papel of ['restrito','consulta','tecnico']){
  const c=novo();await autenticar(c,e.usuarios.find(u=>u.papel===papel));
  const casos=[['identidade','consultar_identidade',{}],['painel','consultar_painel_financeiro',{p_inicio:'2026-12-01',p_fim:'2026-12-31'}],['site','administrar_site',{}],...(setor==='assistencia_geral'?[['orcamentos','pagina_servicos',{p_filtros:{tela:'atendimentos',documento:'orcamento'}}],['detalhe-orcamento','consultar_detalhes_atendimento',{p_atendimento:s.documentos[3].id}]]:[])];
  for(const [caso,fn,args]of casos){const r=await c.rpc(fn,{p_oficina:e.id,...args});console.log(JSON.stringify({setor,papel,caso,erro:r.error?.code,mensagem:r.error?.message,documentos:r.data?.atendimentos?.length,detalhe:r.data?.atendimento?.id?true:undefined}));}
 }
}
