# n8n do automotivo

## Diagnóstico com IA no resumo da OS

O fluxo [03 · Diagnóstico técnico](workflows/03-diagnostico-tecnico.json) recebe apenas a especialidade e o modo de consulta. Escolhe um dos 26 roteiros e adapta a investigação quando há resultados de testes. Não envie credenciais ou conteúdo de OS ao webhook. Não há cobrança de IA ao consultar o roteiro.

O aplicativo chama a função `auxiliar-diagnostico` com a sessão do profissional. A função confirma o acesso pelo banco, escolhe a especialidade da empresa e chama o GPT-6.3 Astra com os três campos revisados e o roteiro. A cota de diagnóstico é de 30 reservas por empresa em 24 horas. Repetições da mesma chave não consomem outra reserva. Falhas depois da reserva e interrupções de segurança contam no limite.

O histórico de execução registra uso, situação e origem do roteiro. O texto do caso e a resposta ficam na tela apenas enquanto o componente da OS está montado. O usuário pode copiar a análise. A requisição à OpenAI usa `store: false`. O filtro de identificadores não garante anonimização. Oriente a equipe a revisar os campos.

### Atualização

1. Edite `n8n/gerar-diagnostico.mjs`, execute `node n8n/gerar-diagnostico.mjs` e importe o JSON no n8n. Publique apenas esse fluxo.
2. Em uma instância de teste n8n na porta 5792, rode `node n8n/compilar-diagnostico.mjs`. O script executa os dois modos de cada setor e três rejeições. Para o n8n hospedado, passe como argumento a URL completa do webhook de produção.
3. Revise a diferença em `supabase/functions/auxiliar-diagnostico/roteiros.ts` e execute `node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs`. Publique a função depois da migração `20261215205539`. A chave `OPENAI_API_KEY` fica somente no servidor.
