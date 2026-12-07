import {randomUUID} from 'node:crypto';
import {especialidades} from '../src/lib/especialidades.ts';
import {novaFichaEspecialidade} from '../src/lib/perfisAtendimento.ts';
import {exemplosSubsistemas} from '../supabase/tests/subsistemas-fixture.mjs';
import {pasta,salvar,ler,conferir,conexoes,autenticar} from './lib/bancada-permissoes.mjs';
if(!process.argv.includes('--publicado')){console.log('Popula somente as empresas QA do manifesto. Use --publicado explicitamente.');process.exit(0)}
const m=await ler('credenciais.local.json'),{novo,admin}=await conexoes();
const limite=Number(process.argv.find(x=>x.startsWith('--limite='))?.split('=')[1]||78);
const resultados=[];
for(const [index,e]of m.empresas.slice(0,limite).entries()){
 if(!e.provisionada)continue;
 const arq=`dados/${e.setor}-${e.plano}.json`;
 await (await import('node:fs/promises')).mkdir(`${pasta}/dados`,{recursive:true});
 let s;try{s=await ler(arq)}catch(err){if(err.code!=='ENOENT')throw err;s={empresa:e.id,setor:e.setor,plano:e.plano,feitos:{},clientes:[],objetos:[],servicos:[randomUUID(),randomUUID()],produto:randomUUID(),entrada:randomUUID(),funcionario:randomUUID(),documentos:[0,1,2,3].map(()=>({id:randomUUID(),chave:randomUUID(),item:randomUUID()}))};await salvar(arq,s)}
 if(s.completo){console.log(`EXISTE ${index+1} ${e.setor}/${e.plano}`);continue}
 const c=novo();await autenticar(c,e.usuarios.find(u=>u.papel==='dono'));
 const rpc=async(n,a={})=>conferir(await c.rpc(n,{p_oficina:e.id,...a}),n);
 const feito=async(n,f)=>{if(!s.feitos[n]){await f();s.feitos[n]=true;await salvar(arq,s)}};
 const auto=e.ramo==='automotivo',[objeto,servico,material]=exemplosSubsistemas[e.setor],ficha=novaFichaEspecialidade(e.setor),hoje='2026-12-07';
 try{
  for(let i=0;i<3;i++)await feito(`cliente${i}`,async()=>{
   const nome=`QA Permissões - ${['Ana','Bruno','Carla'][i]}`;
   const existentes=await rpc('buscar_cadastros_operacao',{p_tipo:'clientes',p_busca:nome});
   const x=existentes.find(v=>v.nome===nome)||await rpc('salvar_cliente',{p_dados:{nome,observacoes:'Pessoa fictícia para testes de permissão. Não contatar.'}});s.clientes[i]=x.id;
  });
  for(let i=0;i<3;i++)await feito(`objeto${i}`,async()=>{
   if(auto)s.objetos[i]=await rpc('cadastrar_veiculo_orcamento',{p_cliente:s.clientes[i],p_modelo:`${objeto} ${i+1}`,p_placa:null});
   else{s.objetos[i]||=randomUUID();await salvar(arq,s);await rpc('salvar_objeto_atendimento',{p_id:s.objetos[i],p_dados:{cliente_id:s.clientes[i],nome:`${objeto} ${i+1}`,dados:{marca:'Marca fictícia',serie:`QA-${i+1}`,endereco:'Endereço fictício de testes'}}})}
  });
  for(let i=0;i<2;i++)await feito(`catalogo${i}`,()=>rpc('salvar_item_catalogo',{p_id:s.servicos[i],p_dados:{descricao:`QA - ${i?'Inspeção complementar':servico}`,tipo:'service',unidade:'un',preco_padrao_centavos:i?7500:20000}}));
  await feito('produto',()=>rpc('salvar_produto_estoque',{p_id:s.produto,p_dados:{descricao:`QA - ${material}`,codigo:'QA-PERMISSOES',unidade:'un',custo_centavos:2500,preco_padrao_centavos:5000,minimo:3}}));
  await feito('entrada',async()=>{const p=await rpc('consultar_produto_estoque',{p_produto:s.produto});await rpc('movimentar_estoque',{p_produto:s.produto,p_tipo:'entrada',p_quantidade:20,p_motivo:'Saldo fictício inicial da bancada',p_chave:s.entrada,p_revisao:p.revisao})});
  if(e.plano!=='basic'){
   await feito('funcionario',()=>rpc('salvar_funcionario',{p_id:s.funcionario,p_dados:{nome:'QA Técnico responsável',funcao:'Execução de serviços',ativo:true}}));
   await feito('vinculo',async()=>{const u=e.usuarios.find(u=>u.papel==='tecnico');const v=conferir(await admin.from('membros_oficina').select('revisao').eq('oficina_id',e.id).eq('usuario_id',u.id).single(),'Vínculo técnico');await rpc('vincular_acesso_funcionario',{p_usuario:u.id,p_funcionario:s.funcionario,p_revisao:v.revisao})});
  }
  for(let i=0;i<4;i++)await feito(`documento${i}`,async()=>{
   const d=s.documentos[i],j=i%3,orc=i===3,itens=[{id:d.item,tipo:'service',descricao:`QA - ${servico}`,unidade:'un',quantidade:1,preco_unitario_centavos:20000,situacao:'pending'}];
   if(auto){const fn=orc?'salvar_orcamento':'salvar_os_com_itens';const r=await rpc(fn,{p_chave:d.chave,p_dados:{cliente_id:s.clientes[j],veiculo_id:s.objetos[j],data_servico:hoje,tipo_servico:especialidades[e.setor].tipos[0],ficha_especialidade:ficha,queixa_cliente:'Simulação de permissão e execução.',observacoes:'Dados fictícios de teste',desconto_centavos:1000,itens}});d.id=r.id;d.numero=r.numero;}
   else{await rpc('criar_atendimento_com_itens',{p_id:d.id,p_dados:{cliente_id:s.clientes[j],objeto_id:s.objetos[j],titulo:`QA - ${servico} ${i+1}`,data_servico:hoje,vencimento:hoje,situacao:'orcamento',ficha_especialidade:ficha,dados:{documento:orc?'orcamento':'ordem',orcamento_enviado:'nao',observacoes_cliente:'Dados fictícios de teste'}},p_desconto:1000,p_itens:[{id:d.item,tipo:'servico',descricao:`QA - ${servico}`,quantidade:1,unidade:'un',preco_centavos:20000,origem:'externa'}]});const r=await rpc('consultar_detalhes_atendimento',{p_atendimento:d.id});d.numero=r.atendimento.numero;}
  });
  for(let i=0;i<2;i++)await feito(`atribuicao${i}`,async()=>{const d=s.documentos[i],u=e.usuarios.find(u=>u.papel===(i?'gerente':'tecnico'));const r=await rpc(auto?'consultar_ordem_servico':'consultar_detalhes_atendimento',auto?{p_os:d.id}:{p_atendimento:d.id});await rpc('atribuir_responsavel_documento',{p_documento:d.id,p_usuario:u.id,p_revisao:auto?r.revisao:r.atendimento.revisao})});
  s.completo=new Date().toISOString();await salvar(arq,s);resultados.push({setor:e.setor,plano:e.plano,ok:true});console.log(`DADOS ${index+1}/78 ${e.setor}/${e.plano}`);
 }catch(err){resultados.push({setor:e.setor,plano:e.plano,ok:false,erro:err.message});console.log(`FALHA ${e.setor}/${e.plano}: ${err.message}`);await salvar('popular-resultados.json',resultados);process.exitCode=1;break}
}
await salvar('popular-resultados.json',resultados);
