import {readFile} from 'node:fs/promises';
const x=JSON.parse(await readFile('output/planos-permissoes-20261207/inventario.json','utf8'));
const p=JSON.parse(await readFile('output/planos-permissoes-20261207/politica.json','utf8'));
const names=new Set(p.operations.map(o=>o.nome));
const internal=new Map();
for(const f of x.functions) for(const m of f.source.matchAll(/conferir_operacao\([^,]+,\s*'([^']+)'/g)) if(!names.has(m[1])) internal.set(m[1],f.schema+'.'+f.name);
console.log('Chamadas internas sem classificação',Object.fromEntries(internal));
for(const n of ['exigir_cadastro_funcionarios','historico_modulo_permitido','area_arquivo','exigir_gestao']) console.log(x.functions.find(f=>f.name===n)?.definition);
console.log('Assinaturas relevantes',x.functions.filter(f=>['salvar_produto_estoque','movimentar_estoque','entregar_ordem_servico_com_pendencias','consultar_historico_gestao','consultar_evento_historico','consultar_detalhes_atendimento_sem_propostas'].includes(f.name)).map(f=>[f.name,f.args,f.source.slice(0,500)]));
