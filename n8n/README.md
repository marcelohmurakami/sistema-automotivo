# n8n do automotivo

## Diagnóstico com IA no resumo da OS

O fluxo [03 · Diagnóstico técnico](workflows/03-diagnostico-tecnico.json) recebe apenas a especialidade e o modo de consulta. Escolhe um dos 26 roteiros e adapta a investigação quando há resultados de testes. Não envie credenciais ou conteúdo de OS ao webhook. Não há cobrança de IA ao consultar o roteiro.

O aplicativo chama a função `auxiliar-diagnostico` com a sessão do profissional. A função confirma o acesso pelo banco, escolhe a especialidade da empresa e chama o GPT-6.3 Astra com os três campos revisados e o roteiro. A cota compartilhada com sugestões é de 30 reservas por empresa em 24 horas. Repetições da mesma chave não consomem outra reserva. Falhas depois da reserva e interrupções de segurança contam no limite.

O histórico de execução registra uso, situação e origem do roteiro. O texto do caso e a resposta ficam na tela apenas enquanto o componente da OS está montado. O usuário pode copiar a análise. A requisição à OpenAI usa `store: false`. O filtro de identificadores não garante anonimização. Oriente a equipe a revisar os campos.

### Atualização

1. Edite `n8n/gerar-diagnostico.mjs`, execute `node n8n/gerar-diagnostico.mjs` e importe o JSON no n8n. Publique apenas esse fluxo.
2. Em uma instância de teste n8n na porta 5792, rode `node n8n/compilar-diagnostico.mjs`. O script executa os dois modos de cada setor e três rejeições. Para o n8n hospedado, passe como argumento a URL completa do webhook de produção.
3. Revise a diferença em `supabase/functions/auxiliar-diagnostico/roteiros.ts` e execute `node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs`. Publique a função depois da migração `20261215205539`. A chave `OPENAI_API_KEY` fica somente no servidor.
4. Sem o segredo opcional `N8N_DIAGNOSTICO_URL`, o site usa os roteiros compilados do fluxo, inclusive com o computador desligado. Para seleção em tempo real, publique o JSON no servidor da Murakami Tech e configure a URL `https://n8n.murakamitech.tech/webhook/patio-diagnostico-os-v1` nesse segredo. O servidor só admite a versão revisada e recorre à cópia compilada se o webhook demorar, falhar ou divergir. Nunca repete a chamada ao modelo por falha no n8n.

Workflow `workflows/01-avisos-automotivo.json`, importado como `dBajzPqLKMPAgsug` em https://n8n.murakamitech.tech.

A cada 5 minutos chama a função `automacoes-oficina` no Supabase automotivo com `x-automotivo-secret`. A função gera lembretes idempotentes e processa um aviso aprovado por oficina configurada. O n8n não recebe credenciais de administrador do banco ou dados dos clientes na resposta.

Mantido como rascunho até configurar o segredo, validar o canal `estudos-whatsapp`, o plano Completo e o destinatário de teste. Consulte `docs/expansao-documentos-site-automacoes.md` para os passos restantes. Não publique o workflow com variáveis ausentes.
# Sugestões de recontato para troca de óleo

O fluxo `workflows/02-recontatos-troca-oleo.json` chama a função `recontatos-oleo` a cada cinco minutos e prepara, no máximo, uma sugestão por execução. É entregue **inativo**. Para habilitá-lo, publicar a função, aplicar a migração `20261020000500` e configurar `AUTOMOTIVO_AGENDADOR_SECRET`, `OPENAI_API_KEY` e `OPENAI_MODEL` no backend. No n8n, usar o mesmo segredo do agendador; nunca colocar a chave administrativa do Supabase ou a chave da IA no workflow.

Na OS de troca de óleo, informar a quilometragem atual, a próxima quilometragem e o uso médio diário informado pelo cliente, ou uma data de revisão. Ao ficar pronta/entregue, a OS alimenta a fila. Não há média de uso inventada. O limite de previsão é de 730 dias. A data informada pela empresa prevalece quando for mais próxima. Uma nova troca do mesmo veículo substitui o lembrete anterior.

Em **Assistente e automações → Próximas trocas de óleo**, a empresa confere a previsão, revisa a mensagem e pode abrir o WhatsApp. Nenhuma mensagem é enviada automaticamente por este fluxo. A IA recebe apenas números e datas, começa a preparar sugestões 14 dias antes e tem até três tentativas espaçadas por um dia. A fila funciona com concorrência controlada e ignora respostas antigas quando a OS muda. Sem IA configurada, a previsão e o texto padrão continuam disponíveis.

As previsões passam a ser criadas para OS finalizadas ou atualizadas após a migração; registros antigos não são modificados em massa. Planos precisam permitir `automations`; gerar texto com IA também exige `ai`.

Referências de implementação: [Responses API e geração de texto](https://developers.openai.com/api/docs/guides/text) e [HTTP Request do n8n](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.httprequest/).
