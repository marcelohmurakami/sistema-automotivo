import { readFile, writeFile } from 'node:fs/promises';
import { recursosPorPlano, modulosAcesso } from '../src/lib/planosAcesso.ts';
const inventory = JSON.parse(await readFile('output/planos-permissoes-20261207/inventario.json','utf8'));
const portal = new Set(['consultar_meu_portal','consultar_minhas_ordens_servico','consultar_meus_atendimentos','consultar_meu_historico_os','aprovar_meu_atendimento','responder_meu_orcamento_servico','minhas_manutencoes','pedir_itens_catalogo']);
const owner = new Set(['consultar_equipe','alterar_membro_equipe','criar_convite_equipe','revogar_convite_equipe','consultar_restricoes_acesso','salvar_restricoes_acesso','consultar_cobranca','consultar_cobranca_teste','simular_cobranca','consultar_dados_empresa','exportar_dados_empresa','exportar_dados_titular','importar_pacote_empresa','salvar_configuracao_dados','salvar_solicitacao_privacidade','consultar_suporte_empresa','reservar_anexo_portabilidade','confirmar_anexo_portabilidade','listar_anexos_portabilidade']);
const staff = new Set(['listar_ordens_servico','listar_ordens_servico_gestao','consultar_ordem_servico','mover_ordem_no_mapa','operar_mapa_rapido','atualizar_mapa_ordem_servico','registrar_parada_os','resolver_parada_os','registrar_anotacao_os','salvar_item_os','consultar_detalhes_atendimento','pagina_servicos','resumo_operacao_servicos','consultar_etapas_execucao','salvar_etapa_execucao','modelo_etapas_especialidade','modelo_funilaria','listar_fotos_atendimento','reservar_foto_atendimento','confirmar_foto_atendimento','remover_foto_atendimento','reservar_foto_os','confirmar_foto_os','consultar_configuracoes_oficina','consultar_identidade','listar_catalogo_paginado','resumo_catalogo','buscar_selecao_servicos','consultar_produtividade_periodo','consultar_calendario_operacao']);
function moduleFor(n) {
 if(owner.has(n)) return 'administracao';
 if(n==='operar_mapa_rapido') return 'atendimentos';
 if(/baixar_titulo|taxa_diagnostico|titulo_alerta|conta_parcelada|saldo_inicial|movimentos_sem_extrato|movimentos_contador|extrato|simulacoes_precos|faturar_atendimento/.test(n)) return 'financeiro';
 if(/offline|execucoes_aparelho/.test(n)) return 'offline';
 if(/conta_cliente|contas_clientes|conta_financeira_cliente|recebimento_cliente|creditos_titulo/.test(n)) return 'contas_clientes';
 if(/laudo/.test(n)) return 'laudos';
 if(/(qualidade|retiradas|pesquisa)/.test(n)) return 'garantias';
 if(/contrato/.test(n)) return 'contratos';
 if(/oportunidade|recontatos?_oleo|acompanhamentos_comerciais/.test(n)) return 'oportunidades';
 if(/comiss|departamento_pessoal|lancamento_dp|vale_funcionario|exportacao_dp|contribui|meta[s]?_equipe|atribui|horas_equipe|horas_producao_equipe|demanda_equipe|escala_equipe|qualificac|habilidades?_equipe/.test(n)) return 'comissoes';
 if(/item_fisico|itens_fisicos|local_fisico|locais_fisicos|conjunto_fisico|vinculo_localizacao|etiqueta|deposito|transferir_estoque|transferencias_estoque|unidades_estoque/.test(n)) return 'localizacao';
 if(/compra|cotac|_nfe|suprimento|devolu[cç]|proposta_compra|catalogo_fornecedor/.test(n)) return 'compras';
 if(/fornecedor/.test(n)) return 'fornecedores';
 if(/assistente|_ia$|automac|integrac|whatsapp|fila_mensagens|eventos_mensagem/.test(n)) return 'integracoes';
 if(/site|portal|pecas$/.test(n)) return 'site';
 if(/historico_gestao|evento_historico|historico_importado/.test(n)) return 'historico';
 if(/relatorio|analitic|analise_gerencial|ocorrencia_da_analise/.test(n)) return 'relatorios';
 if(/financeir|pagamento|cobranca|concili|apuracao|custo|custeio|simular_preco|lucro|contas_mensais|conta_recorrente|contas_recorrentes|valor_recorrente|conta_mensal|credito_fornecedor|excluir_alerta|marcar_alertas|consultar_alertas/.test(n)) {
   if(/consultar_alertas|excluir_alertas?|marcar_alertas_lidos/.test(n)) return 'administracao';
   return 'financeiro';
 }
 if(/agenda|calendario|trajeto|distribuicao|recurso_agenda|recursos_reserva|profissionais_agenda|bloqueio_funcionario|produtividade|visitas_limpeza/.test(n)) return 'agenda';
 if(/funcionario|salvar_equipe_atendimento/.test(n)) return 'equipe';
 if(/estoque|unidades_estoque/.test(n)) return 'estoque';
 if(/foto|anexo|vistoria/.test(n)) return 'arquivos';
 if(/orcamento|proposta_atendimento/.test(n)) return 'orcamentos';
 if(/cliente|veiculo_orcamento|objeto_atendimento|cadastros_operacao/.test(n)) return 'clientes';
 if(/catalogo|ficha_servico|servico_detalhado|selecao_servicos|importar_cadastros/.test(n)) return 'catalogo';
 if(/atendimento|ordem|_os|servicos$|servico|funilaria|execucao|notinha|pacote|modelo_etapas/.test(n)) return 'atendimentos';
 return 'administracao';
}
const operations = inventory.functions.filter(f=>f.schema==='public'&&f.authenticated&&f.names?.includes('p_oficina')&&!portal.has(f.name)).map(f=>({
 nome:f.name, modulo:moduleFor(f.name), leitura:/^(consultar_|listar_|buscar_|obter_|prever_|sugerir_|historico_|resumo_|pagina_|modelo_|opcoes_|itens_)/.test(f.name), dono:owner.has(f.name), funcionario:staff.has(f.name),
}));
const tables = [...new Set(inventory.columns.filter(c=>c.table_schema==='public'&&c.column_name==='oficina_id').map(c=>c.table_name))].map(nome=>({nome,modulo:moduleFor(nome)}));
const overrides={ordens_servico:'atendimentos',itens_ordem_servico:'atendimentos',paradas_ordem_servico:'atendimentos',eventos_ordem_servico:'atendimentos',atendimentos_servicos:'atendimentos',itens_atendimento:'atendimentos',objetos_atendimento:'clientes',veiculos:'clientes',clientes:'clientes',funcionarios:'equipe',membros_oficina:'administracao',registros_auditoria:'historico',configuracoes_oficina:'administracao',etapas_oficina:'atendimentos',locais_oficina:'atendimentos',equipe_atendimento:'equipe',produtos_estoque:'estoque',movimentacoes_estoque:'estoque',saldos_estoque:'estoque',itens_catalogo:'catalogo',arquivos_oficina:'arquivos',lembretes_financeiros:'financeiro'};
for(const t of tables) t.modulo=overrides[t.nome]||t.modulo;
const q=x=>"'"+String(x).replaceAll("'","''")+"'";
let sql='-- Matriz auditável gerada por scripts/gerar-politica-acesso.mjs.\n';
sql+='insert into private.modulos_acesso(codigo,recurso) values\n'+Object.entries(modulosAcesso).map(([k,v])=>`(${q(k)},${q(v.recurso)})`).join(',\n')+' on conflict(codigo) do update set recurso=excluded.recurso;\n';
const features=[...new Set(Object.values(recursosPorPlano).flat())];
sql+='insert into public.recursos(codigo,descricao) values\n'+features.map(f=>`(${q(f)},${q(Object.values(modulosAcesso).find(m=>m.recurso===f)?.nome||f)})`).join(',\n')+' on conflict(codigo) do nothing;\n';
sql+="delete from public.recursos_plano where codigo_plano in ('basic','intermediate','complete');\n";
sql+='insert into public.recursos_plano(codigo_plano,codigo_recurso,habilitado) values\n'+Object.entries(recursosPorPlano).flatMap(([p,fs])=>fs.map(f=>`(${q(p)},${q(f)},true)`)).join(',\n')+';\n';
sql+='insert into private.operacoes_acesso(nome,modulo,leitura,dono,funcionario) values\n'+operations.map(o=>`(${q(o.nome)},${q(o.modulo)},${o.leitura},${o.dono},${o.funcionario})`).join(',\n')+';\n';
sql+='insert into private.tabelas_acesso(nome,modulo) values\n'+tables.map(t=>`(${q(t.nome)},${q(t.modulo)})`).join(',\n')+';\n';
await writeFile('supabase/tests/politica-acesso-gerada.sql',sql);
await writeFile('output/planos-permissoes-20261207/politica.json',JSON.stringify({operations,tables,recursosPorPlano},null,2));
console.log({operations:operations.length,tables:tables.length,semClassificacao:operations.filter(o=>o.modulo==='administracao').map(o=>o.nome)});
