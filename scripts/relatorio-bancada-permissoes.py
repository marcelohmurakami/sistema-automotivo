"""Gera relatório auditável e caderno privado de acessos, sem imprimir senhas."""
import json, math, statistics, sys
from pathlib import Path
from collections import Counter
from xml.sax.saxutils import escape
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pypdf import PdfReader

BASE=Path('output/bancada-permissoes-20261207')
OUT=Path('output/pdf'); OUT.mkdir(parents=True,exist_ok=True)
M=json.loads((BASE/'credenciais.local.json').read_text(encoding='utf-8'))
PLANOS={'basic':'Básico','intermediate':'Intermediário','complete':'Completo'}
PERFIS={'dono':'Dono','gerente':'Gerente','tecnico':'Funcionário','consulta':'Consulta','restrito':'Restrito'}
SETORS=list(dict.fromkeys(e['setor'] for e in M['empresas']))
GREEN=colors.HexColor('#163d32'); INK=colors.HexColor('#21342c'); SOFT=colors.HexColor('#eef4ef'); MUTE=colors.HexColor('#52685b'); LIME=colors.HexColor('#d8f587')
FONT=Path('C:/Windows/Fonts')
for name,f in [('Body','arial.ttf'),('Bold','arialbd.ttf'),('Mono','consola.ttf')]: pdfmetrics.registerFont(TTFont(name,str(FONT/f)))
S=getSampleStyleSheet()
S.add(ParagraphStyle('BodyQA',fontName='Body',fontSize=10,leading=15,textColor=INK,spaceAfter=9))
S.add(ParagraphStyle('TitleQA',fontName='Bold',fontSize=30,leading=35,textColor=GREEN,spaceAfter=18))
S.add(ParagraphStyle('H1QA',fontName='Bold',fontSize=21,leading=26,textColor=GREEN,spaceAfter=14))
S.add(ParagraphStyle('H2QA',fontName='Bold',fontSize=13,leading=18,textColor=GREEN,spaceAfter=8,spaceBefore=9))
S.add(ParagraphStyle('SmallQA',fontName='Body',fontSize=8,leading=11,textColor=MUTE,spaceAfter=6))
S.add(ParagraphStyle('CellQA',fontName='Body',fontSize=8,leading=11,textColor=INK))
S.add(ParagraphStyle('HeadQA',fontName='Bold',fontSize=8,leading=11,textColor=colors.white))
S.add(ParagraphStyle('MonoQA',fontName='Mono',fontSize=7.5,leading=11,textColor=INK))
def p(t,style='BodyQA'): return Paragraph(t,S[style])
def esc(t): return escape(str(t))
def fmt(n): return f'{n:,}'.replace(',','.')
def sec(v): return f'{v/1000:.2f}'.replace('.',',')+' s'
def table(rows,widths,header=True):
    parsed=[[p(esc(c),'HeadQA' if header and i==0 else 'CellQA') for c in row] for i,row in enumerate(rows)]
    t=Table(parsed,colWidths=widths,repeatRows=1 if header else 0,hAlign='LEFT')
    st=[('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),9),('RIGHTPADDING',(0,0),(-1,-1),9),('TOPPADDING',(0,0),(-1,-1),8),('BOTTOMPADDING',(0,0),(-1,-1),8),('LINEBELOW',(0,0),(-1,-1),.4,colors.HexColor('#d0dcd2'))]
    if len(rows)>20: st += [('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]
    if header: st.append(('BACKGROUND',(0,0),(-1,0),GREEN))
    for i in range(1 if header else 0,len(rows)):
        if i%2: st.append(('BACKGROUND',(0,i),(-1,i),SOFT))
    t.setStyle(TableStyle(st));return t
def footer(c,d):
    w,h=d.pagesize;c.saveState();c.setStrokeColor(colors.HexColor('#d0dcd2'));c.line(40,36,w-40,36)
    c.setFont('Body',8);c.setFillColor(MUTE);c.drawString(40,24,'PÁTIO  |  Bancada de permissões  |  07/12/2026');c.drawRightString(w-40,24,str(d.page));c.restoreState()
def load_dir(name):
    return [json.loads(f.read_text(encoding='utf-8')) for f in sorted((BASE/name).glob('*.json'))]
GROUPS={k:load_dir(v) for k,v in [('api','api-depois'),('ui','ui-depois'),('fotos','fotos-depois'),('revogacao','revogacao')]}
LOCAL=json.loads((BASE/'correcao-local.json').read_text(encoding='utf-8'))
def cases(k,sector=None,plan=None,width=None):
    return [c for r in GROUPS[k] if (not sector or r['setor']==sector) and (not plan or r['plano']==plan) and (not width or r.get('width')==width) for c in r.get('casos',[])]
def stats(cs):
    return {'total':len(cs),'ok':sum(c.get('ok',False) for c in cs),'falhas':sum(not c.get('ok',False) for c in cs)}
def status(cs):
    s=stats(cs);return f"{s['ok']}/{s['total']}"
def percentile(a,q):
    a=sorted(a);return a[max(0,math.ceil(len(a)*q)-1)] if a else 0
def times(cs):
    a=[c['ms'] for c in cs if c.get('ok') and isinstance(c.get('ms'),(int,float))];return [sec(statistics.median(a)),sec(percentile(a,.95)),sec(max(a))] if a else ['-']*3
counts={k:stats(cases(k)) for k in GROUPS}
complete=all(len(GROUPS[k])==n for k,n in [('api',78),('ui',780),('fotos',78),('revogacao',78)])
for k,rows in GROUPS.items():
    for r in rows:
        auto=next(e['ramo']=='automotivo' for e in M['empresas'] if e['setor']==r['setor'])
        expected={'api':348 if auto else 356,'ui':6,'fotos':12 if auto else 10,'revogacao':20}[k]
        complete=complete and bool(r.get('completo')) and len(r.get('casos',[]))==expected
summary={'data':'2026-12-07','empresas':len(M['empresas']),'usuarios':sum(len(e['usuarios']) for e in M['empresas']),'completo':complete,'resultados':counts,'local':len(LOCAL['checks']),'falhas':[{'grupo':k,'setor':r['setor'],'plano':r['plano'],'perfil':r.get('perfil'),**c} for k,rs in GROUPS.items() for r in rs for c in r.get('casos',[]) if not c.get('ok')]}
(BASE/'resumo-final.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
if '--final' in sys.argv and (not complete or summary['falhas']): raise RuntimeError('A rodada final não está completa ou ainda contém falhas; verificar as evidências.')

story=[Spacer(1,50),p('Bancada de testes<br/>de permissões','TitleQA'),p('26 subsistemas · 3 planos · 5 perfis','H2QA'),p('Relatório técnico e roteiro de conferência manual'),Spacer(1,22)]
story.append(table([['Empresas fictícias','Usuários registrados','Planos'],['78','390','Básico / Intermediário / Completo']],[170,170,175]))
story += [Spacer(1,24),p('Ambiente publicado','H2QA'),p('https://sistema-automotivo.vercel.app'),p('Oficinas, assistência técnica, manutenção de campo e limpeza. O sistema de salões não faz parte desta bancada.'),p('Situação: '+('rodada concluída' if complete else 'consolidação em andamento - versão preliminar'), 'H2QA'),p('Data da conferência: 7 de dezembro de 2026. As empresas e os usuários permanecem disponíveis para testes manuais.'),p('As senhas estão no caderno privado de acessos e no arquivo HTML pesquisável. Este relatório não contém senhas.','SmallQA'),PageBreak()]

story += [p('Resultado e alcance','H1QA'),p('Foram reproduzidas e corrigidas cinco inconsistências de autorização. A correção foi aplicada no banco publicado e conferida com sessões reais dos usuários fictícios. O teste não usa a chave administrativa para validar permissões.'),table([['Camada','Verificações executadas','Falhas finais']]+[[label,fmt(counts[k]['total']),str(counts[k]['falhas'])] for k,label in [('api','Matriz e operações reais de API'),('fotos','Fotos e armazenamento'),('revogacao','Revogação e mudança de plano'),('ui','Interface desktop e celular')]]+[['Regressão local da migração',str(len(LOCAL['checks'])),'0' if LOCAL['ok'] else 'Verificar']],[250,155,110]),Spacer(1,12),p('O que o resultado comprova','H2QA'),p('Cada empresa tem uma assinatura de teste própria. Foram comparados acessos permitidos e negados por módulo, gravação em modo de consulta, isolamento entre empresas, escopo de ordens atribuídas ao funcionário e administração exclusiva do dono.'),p('Na interface, cada perfil foi aberto em 360 px e 1.440 px. A conferência cobre inicialização, menu, acesso direto ao financeiro, retorno às ordens, isolamento visível dos atendimentos do funcionário, largura da página e erros de JavaScript.'),p('O que não deve ser inferido','H2QA'),p('Esta é uma validação da matriz de permissões e de fluxos representativos. Não é uma prova de ausência de qualquer vulnerabilidade, nem uma repetição de todas as funções comerciais de cada módulo. Celular significa emulação de tela e toque no Chrome; não houve dispositivo físico, biometria, câmera ou impressão em impressora real.'),PageBreak()]

story += [p('Bancada e método','H1QA'),p('As 78 empresas têm o prefixo “ZZ [QA PERMISSÕES 20261207]”, o nome do subsistema e o plano. Não há vínculo com provedor de cobrança nas assinaturas criadas.'),table([['Perfil','Padrão efetivamente testado'],['Dono','Todos os módulos incluídos no plano; administra acessos e permissões.'],['Gerente','Operação e gestão do plano, sem administrar acessos ou assinatura.'],['Funcionário','Somente as ordens atribuídas a ele; catálogo e agenda em leitura quando disponíveis; sem acesso ao financeiro.'],['Consulta','Leitura dos módulos do plano. Gravações devem ser negadas.'],['Restrito','OS em acesso normal; clientes e catálogo em leitura; demais módulos bloqueados.']],[105,410]),Spacer(1,10),p('Dados de cada empresa','H2QA'),p('Três clientes fictícios, três veículos ou equipamentos, serviços de catálogo, um produto com entrada manual, três ordens e um orçamento. Uma ordem pertence ao funcionário, outra ao gerente e outra não tem responsável. As duas primeiras têm uma pequena imagem fictícia para a conferência do armazenamento.'),p('Dados adicionais produzidos pelos testes','H2QA'),p('As gravações permitidas deixam novos cadastros de QA, fornecedores, locais e contas fictícias nas empresas dos planos correspondentes. Não foram quitadas contas reais, alterados clientes reais ou enviados avisos a clientes.'),p('Separação das evidências','H2QA'),p('Pilotos com parâmetros ou seletores incorretos do teste foram preservados em pastas separadas e excluídos do total final. Um limite de logins foi respeitado com espera; a proteção de autenticação não foi desativada. Os testes finais reutilizam sessões válidas para evitar logins repetidos desnecessários.'),PageBreak()]

story += [p('Matriz de planos','H1QA'),table([['Módulos','Básico','Intermediário','Completo'],['Mapa / OS / orçamentos / clientes','Sim','Sim','Sim'],['Catálogo / estoque manual / histórico / fotos','Sim','Sim','Sim'],['Financeiro / contas dos clientes','Não','Sim','Sim'],['Funcionários / localização / etiquetas','Não','Sim','Sim'],['Compras / fornecedores','Não','Sim','Sim'],['Laudos / garantia / agenda / relatórios','Não','Sim','Sim'],['Trabalho sem internet','Não','Sim','Sim'],['Comissões / contratos / oportunidades','Não','Não','Sim'],['Site / portal / integrações / IA','Não','Não','Sim']],[290,75,75,75]),Spacer(1,14),p('Plano e função são verificações cumulativas','H2QA'),p('Ser dono não libera um módulo que não esteja no plano. A permissão do funcionário também não pode aumentar o plano da empresa. O gerente de consulta permanece impedido de gravar, mesmo no Completo.'),p('Estoque no Básico','H2QA'),p('O produto e a entrada manual foram cadastrados nas três faixas. A consulta ao estoque é permitida no Básico; compras e fornecedores permanecem bloqueados. A bancada não altera o contrato de baixa de peças que já existe na entrega da OS.'),p('Administração','H2QA'),p('O dono é o responsável por alterar permissões, funções e assinatura. O gerente pode consultar vínculos necessários à operação, mas as chamadas exclusivas do proprietário são bloqueadas.'),PageBreak()]

findings=[
('01','Orçamentos de assistência contornavam o bloqueio','Alta','Um gerente restrito, sem o módulo de orçamentos, conseguia consultar um orçamento pela API compartilhada com as ordens. O registro ficava na mesma tabela dos atendimentos.','A listagem agora filtra os documentos conforme a permissão de orçamento antes de paginar e contar. A consulta de detalhe e as gravações também conferem o tipo do documento.','Consulta e detalhe do orçamento negados ao perfil restrito; proprietário, gerente e consulta continuam acessando quando autorizados. Testes locais cobrem também os filtros e a gravação.','Assistência, manutenção e limpeza: 16 subsistemas.'),
('02','Metadados de fotos apareciam sem permissão de arquivos','Média','O detalhe da OS retornava metadados de anexos ao gerente com Arquivos bloqueado. A URL assinada para abrir a imagem já era negada pelo armazenamento.','A resposta da OS remove fotos, anexos e arquivos quando o usuário não tem acesso ao módulo. A política do armazenamento foi preservada.','As respostas e as URLs assinadas são verificadas separadamente: funcionário só acessa a foto da sua ordem; perfil restrito não recebe metadados nem URL.','Metadados: 10 subsistemas automotivos. Armazenamento: todos os 26.'),
('03','Financeiro falhava no modo de consulta','Média','Abrir o painel financeiro acionava uma sincronização de contas recorrentes. Como essa rotina grava dados, a leitura falhava para o usuário sem permissão de edição.','A consulta só executa a sincronização quando existe permissão de escrita no financeiro. Usuários de consulta recebem os dados já existentes.','Painel abre em leitura, mas lançar e alterar valores continua negado. A regressão local verifica que a consulta não sincroniza nem grava contas.','Todos os 26 subsistemas, planos Intermediário e Completo.'),
('04','Consulta do site era tratada como edição','Média','A operação administrar_site apenas consulta a configuração e os dados do site, mas estava classificada como escrita. O perfil de consulta era bloqueado indevidamente.','A operação foi classificada como leitura. As funções que alteram site, produtos e publicação conservam as respectivas validações de escrita.','Consulta autorizada no Completo. Básico, Intermediário, funcionário e perfil restrito continuam bloqueados.','Todos os 26 subsistemas, plano Completo.'),
('05','Identidade da empresa bloqueada para a operação','Baixa','Um usuário autorizado a consultar OS, mas sem administração, recebia erro ao buscar a identidade usada no cabeçalho e na impressão.','A leitura da identidade é permitida quando há acesso operacional a OS ou orçamento. Isso não libera edição das configurações nem outros dados administrativos.','Consulta de identidade funciona para os perfis operacionais; administração e alteração de permissões continuam protegidas.','Todos os 26 subsistemas e os três planos.')]
for num,title,severity,before,after,proof,scope in findings:
    story += [p(f'Achado {num}','SmallQA'),p(title,'H1QA'),p(f'Severidade: <b>{severity}</b> · Situação: <b>corrigido no banco publicado</b>'),p('Antes','H2QA'),p(before),p('Depois','H2QA'),p(after),p('Como foi conferido','H2QA'),p(proof),p('Alcance','H2QA'),p(scope),Spacer(1,20),p('Correção versionada','H2QA'),p('20261207181708_bancada_permissoes_consulta_arquivos.sql','SmallQA'),p('A migração preserva dados, assinaturas, saldos, isolamento entre empresas e a exigência de segundo fator. Passou em 194 verificações locais antes da aplicação.'),PageBreak()]

story += [p('Revogação e isolamento','H1QA'),table([['Cenário','Resultado esperado e conferido'],['Permissão revogada','A próxima chamada com a mesma sessão deve ser negada.'],['Mudança para consulta','Consultar continua permitido; gravar é negado.'],['Usuário desativado','A empresa some da lista e o detalhe da OS é bloqueado.'],['Redução para Básico','OS permanece acessível; financeiro e site são bloqueados.'],['Assinatura expirada','Consulta operacional é negada até a restauração da assinatura.'],['Metadados adulterados','Declarar owner ou outra empresa em metadados editáveis não muda perfil, empresa nem plano efetivo.'],['Outra empresa','Leitura e alteração são negadas ou retornam zero registros, inclusive por acesso direto à tabela.'],['Revisão antiga','Uma edição antiga de permissões não sobrescreve uma alteração mais recente.'],['Funcionário','Não consulta ordens do colega ou sem responsável; não altera preços; pode operar a execução da sua OS conforme a regra existente.']],[145,370]),Spacer(1,12),p('As mudanças temporárias de plano, vínculo e permissão foram restauradas ao final de cada empresa. A validação não promoveu funcionários a dono nem alterou assinaturas reais.'),PageBreak()]

story += [p('Tempos observados','H1QA'),p('Tempos em segundos medidos pelo teste, incluindo transporte e espera da interface. Mediana representa o caso central; P95 é o valor abaixo do qual ficaram 95% das observações. Não são tempos de digitação de uma pessoa.'),table([['Cenário','Mediana','P95','Máximo']]+[[label,*times(cs)] for label,cs in [('API: consultas de módulos',[c for c in cases('api') if c['nome'].startswith('Consulta ')]),('Interface: abertura desktop',[c for c in cases('ui',width=1440) if c['nome']=='Abre o sistema com sessão real']),('Interface: abertura celular',[c for c in cases('ui',width=360) if c['nome']=='Abre o sistema com sessão real']),('Interface: lista de ordens',[c for c in cases('ui') if c['nome'].startswith('Retorna às ordens')]),('Revogação: chamada já bloqueada',[c for c in cases('revogacao') if c['nome']=='Revogação vale imediatamente no mesmo JWT'])]],[245,90,90,90]),Spacer(1,16),p('Condições de medição','H2QA'),p('Chrome sem interface gráfica, contextos separados por usuário, telas de 360 x 900 e 1440 x 900, site publicado e dados reais da bancada. Sem limitação artificial de CPU ou rede. O service worker foi bloqueado no teste para conferir diretamente a versão do site.'),p('Limites da comparação','H2QA'),p('Não foi feita uma campanha controlada de desempenho antes e depois de todas as mudanças. Os números descrevem esta bancada. Picos de transporte, renovação da sessão e disputa de recursos do computador podem afetar o tempo; não foram substituídos por apenas um reteste rápido.'),p('Antes x depois das permissões','H2QA'),p('A comparação dos cinco achados é funcional: operação que vazava informação passou a negar; operação de leitura que falhava passou a funcionar. As pastas de piloto preservam os diagnósticos anteriores, sem serem somadas à rodada final.'),PageBreak()]

story += [p('Resultado por subsistema','H1QA'),p('Cada linha reúne três empresas e quinze usuários. API, fotos e revogação são verificações no ambiente publicado. UI reúne os dois tamanhos de tela. Os números mostram aprovadas/executadas.'),table([['Subsistema','API','UI','Fotos','Revogação']]+[[next(e['nomeSetor'] for e in M['empresas'] if e['setor']==s),status(cases('api',s)),status(cases('ui',s)),status(cases('fotos',s)),status(cases('revogacao',s))] for s in SETORS],[195,88,78,74,80]),PageBreak()]

for start in range(0,26,2):
    story += [p('Conferência das empresas','H1QA')]
    for sector in SETORS[start:start+2]:
        es=[e for e in M['empresas'] if e['setor']==sector]
        story += [p(esc(es[0]['nomeSetor']),'H2QA'),p(esc(sector)+' · 3 empresas · 15 usuários','SmallQA')]
        rows=[['Plano','API','UI','Fotos','Revogação']]
        for e in es: rows.append([PLANOS[e['plano']],*[status(cases(k,sector,e['plano'])) for k in ['api','ui','fotos','revogacao']]])
        story += [table(rows,[115,105,100,90,105]),Spacer(1,10)]
        ui=[c for c in cases('ui',sector) if c['nome']=='Abre o sistema com sessão real']
        story += [p('Abertura do sistema: mediana '+times(ui)[0]+' · P95 '+times(ui)[1]+' · máximo '+times(ui)[2]+'.','SmallQA')]
        d=json.loads((BASE/'dados'/f'{sector}-basic.json').read_text(encoding='utf-8'))
        story += [p('Exemplos no plano Básico: ordens '+', '.join('#'+str(x.get('numero','')) for x in d['documentos'][:3])+'. Para testar o escopo do funcionário, compare a ordem da Ana com a do Bruno.','SmallQA'),Spacer(1,14)]
    story.append(PageBreak())

story += [p('Oportunidades e limites','H1QA'),p('Proteção contra senhas comprometidas','H2QA'),p('O diagnóstico do Supabase informa que a proteção contra senhas já vazadas está desativada. É uma melhoria de endurecimento da autenticação, separada dos cinco defeitos corrigidos na matriz. As senhas desta bancada são aleatórias e distintas.'),p('Funções públicas com privilégio elevado','H2QA'),p('O diagnóstico lista 11 funções executáveis sem login e 401 por usuários autenticados como SECURITY DEFINER. Isso é um alerta de revisão, não 412 vazamentos comprovados: várias são entradas intencionais por token e operações protegidas da aplicação. A bancada valida chamadas representativas e o isolamento, não todos os caminhos possíveis de cada função.'),p('Consulta sem botões que não funcionam','H2QA'),p('O bloqueio de escrita precisa continuar no banco. Como melhoria de interface, vale ampliar a padronização de botões de edição desabilitados ou ocultos em todos os módulos de consulta, com uma explicação curta. Nesta rodada foram conferidos os menus e as rotas principais; não se clicou em todos os botões de todos os módulos.'),p('Revogação sem conexão','H2QA'),p('No servidor, a próxima operação já usa a permissão atual. Um aparelho totalmente sem internet não recebe revogação instantânea; a aplicação utiliza uma autorização offline com prazo. Esta bancada valida a proteção da API, e não uma campanha completa de criação, reconexão e sincronização offline.'),p('Diagnóstico de infraestrutura','H2QA'),p('O verificador retornou cobertura concluída para segurança, desempenho e saúde; não retornou alertas de desempenho ou saúde na severidade solicitada (warning). Isso não equivale a uma certificação de segurança nem a uma medição de carga.'),PageBreak()]
story += [p('Como testar manualmente','H1QA')]
for i,t in enumerate([
 'Abra o arquivo acessos-privados.html e filtre pelo setor ou plano. O caderno PDF tem os mesmos 390 acessos, separados por subsistema.',
 'Entre no site com o dono. Confirme os módulos disponíveis no plano e abra as ordens da bancada. Há clientes, serviços e itens fictícios prontos para usar.',
 'Em outra janela anônima, entre com o funcionário. Ele deve ver a ordem atribuída da Ana, sem receber a ordem do Bruno nem a ordem sem responsável.',
 'Entre com Consulta: a leitura deve funcionar nos módulos do plano, mas cadastros e alterações devem ser negados.',
 'Entre com Restrito: consulte e opere OS; clientes e catálogo são só leitura. Orçamentos, financeiro, arquivos e demais módulos devem permanecer indisponíveis.',
 'Compare a mesma especialidade no Básico, Intermediário e Completo. Ser dono não deve liberar financeiro no Básico ou site no Intermediário.',
 'Com o dono, altere uma permissão de um usuário de teste. No outro acesso, tente a operação novamente: o servidor deve aplicar a regra atual, mesmo antes de sair e entrar.'
],1): story += [p(f'<b>{i}.</b> {t}')]
story += [p('Dados para localizar a bancada','H2QA'),p('Prefixo das empresas: ZZ [QA PERMISSÕES 20261207]. E-mails: qa.p261207…@example.com. São endereços fictícios confirmados para login; não recebem mensagens de recuperação. O acesso usa as senhas entregues.'),p('Credenciais','H2QA'),p('Guarde o caderno e o HTML localmente. As senhas não estão no repositório Git nem neste relatório. Para encerrar a bancada futuramente, prefira desativar os usuários e arquivar as empresas identificadas por esse lote.'),PageBreak()]
story += [p('Evidências e reprodução','H1QA'),p('Pasta de evidências: output/bancada-permissoes-20261207','SmallQA'),table([['Arquivo/pasta','Conteúdo'],['api-depois/','Resultados por empresa, perfil, módulo, operação e tempo.'],['ui-depois/','Resultados por empresa, perfil e largura; capturas de tela.'],['fotos-depois/','URLs assinadas e redação dos metadados de arquivos.'],['revogacao/','Mudanças de permissão, vínculo, plano e metadados com a mesma sessão.'],['correcao-local.json','194 verificações locais da migração.'],['alertas-supabase.json','Resumo dos alertas e cobertura do diagnóstico.'],['resumo-final.json','Totais consolidados e falhas finais.'],['credenciais.local.json','Manifesto privado de provisionamento; não publicar.']],[180,335]),Spacer(1,12),p('Fontes oficiais para as recomendações','H2QA'),p('<link href="https://supabase.com/docs/guides/database/postgres/row-level-security">Supabase: Row Level Security</link>','SmallQA'),p('<link href="https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection">Supabase: segurança de senhas e proteção contra vazamentos</link>','SmallQA'),p('<link href="https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable">Supabase: funções SECURITY DEFINER públicas</link>','SmallQA'),p('Reprodução','H2QA'),p('Os scripts da bancada e o teste local da migração estão versionados. O provisionamento depende de credencial administrativa local; as verificações de permissão usam os usuários reais de teste. Não execute novamente o provisionamento em outro ambiente sem revisar o projeto e o lote.'),p('A numeração de verificações contabiliza asserções, não processos comerciais independentes. Uma mesma abertura de página inclui verificações separadas de renderização, menu e isolamento.','SmallQA')]
report=OUT/'relatorio-bancada-permissoes-26-subsistemas.pdf'
SimpleDocTemplate(str(report),pagesize=A4,leftMargin=40,rightMargin=40,topMargin=43,bottomMargin=50,title='Bancada de permissões - 26 subsistemas',author='Pátio').build(story,onFirstPage=footer,onLaterPages=footer)

# Caderno de credenciais: três planos por página, um subsistema por página.
access=[Spacer(1,30),p('Acessos para testes manuais','TitleQA'),p('Caderno privado · 78 empresas · 390 usuários','H2QA'),p('Site: <link href="https://sistema-automotivo.vercel.app/entrar">https://sistema-automotivo.vercel.app/entrar</link>'),p('Cada página reúne as três empresas de um subsistema. A empresa é selecionada automaticamente pelo vínculo do usuário. O dono é o acesso administrativo da respectiva empresa.'),table([['Perfil','Utilização'],['Dono','Controle do plano e dos acessos.'],['Gerente','Operação e gestão, sem administrar usuários.'],['Funcionário','Somente atendimentos atribuídos.'],['Consulta','Somente leitura dos módulos do plano.'],['Restrito','OS normal; clientes e catálogo em leitura; demais módulos bloqueados.']],[130,630]),Spacer(1,12),p('Use uma janela anônima ou um perfil de navegador diferente para comparar usuários. Os e-mails @example.com são fictícios e não recebem mensagens. As senhas são individuais; não publique este caderno.'),p('Também foi entregue um HTML local com busca por setor/plano e botões para copiar e-mail e senha.','SmallQA'),PageBreak()]
for si,sector in enumerate(SETORS):
    es=[e for e in M['empresas'] if e['setor']==sector]
    access += [p(esc(es[0]['nomeSetor']),'H1QA'),p(esc(sector)+' · acesso no site principal','SmallQA')]
    for e in es:
        access += [p(PLANOS[e['plano']],'H2QA')]
        rows=[[p('Perfil','HeadQA'),p('E-mail de login','HeadQA'),p('Senha','HeadQA')]]
        for u in e['usuarios']: rows.append([p(PERFIS[u['papel']],'CellQA'),p(esc(u['email']),'MonoQA'),p(esc(u['senha']),'MonoQA')])
        t=Table(rows,colWidths=[90,440,230],repeatRows=1,hAlign='LEFT')
        t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),GREEN),('ROWBACKGROUNDS',(0,1),(-1,-1),[SOFT,colors.white]),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('TOPPADDING',(0,0),(-1,-1),3),('BOTTOMPADDING',(0,0),(-1,-1),3),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8),('LINEBELOW',(0,0),(-1,-1),.3,colors.HexColor('#d0dcd2'))]))
        access += [t,Spacer(1,7)]
    if si<len(SETORS)-1: access.append(PageBreak())
cred=OUT/'acessos-privados-390-usuarios.pdf'
SimpleDocTemplate(str(cred),pagesize=landscape(A4),leftMargin=40,rightMargin=40,topMargin=32,bottomMargin=45,title='Acessos privados da bancada de testes',author='Pátio').build(access,onFirstPage=footer,onLaterPages=footer)
read=PdfReader(str(cred));text='\n'.join(x.extract_text() for x in read.pages)
for e in M['empresas']:
    for u in e['usuarios']:
        assert u['email'] in text, 'Email faltando no PDF'
        assert u['senha'] in text, 'Senha faltando no PDF'
print(json.dumps({'relatorio_paginas':len(PdfReader(str(report)).pages),'acessos_paginas':len(read.pages),'usuarios_pdf':390,'completo':complete,'verificacoes':counts},ensure_ascii=False))
