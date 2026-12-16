# Diagnóstico da OS

Os 26 setores do plano Completo usam a Edge Function `auxiliar-diagnostico` no Supabase. A função envia à OpenAI apenas o contexto técnico revisado e as instruções da especialidade, com `store: false`. A chave `OPENAI_API_KEY` pertence aos segredos do projeto. O n8n fica reservado às automações externas e não participa da análise, do armazenamento ou da autorização.

## Continuidade

Na primeira análise, descreva os sintomas e, se possível, o equipamento. Use **Informar resultado** para responder à pergunta atual ou corrigir dados anteriores. **Minha conversa** permite revisar as informações enviadas e apagar o conteúdo mediante confirmação. As informações técnicas ficam salvas após a conclusão da análise. Um rascunho ainda não enviado fica somente na tela atual.

A memória privada no Supabase guarda o equipamento, sintomas, perguntas, respostas e a última análise por empresa, profissional e OS ou atendimento. Uma conversa tem até 50 análises. Ao atingir o limite, copie a análise antes de limpar a conversa e começar outra. Evite dados pessoais e identificadores. A filtragem é preventiva e não garante anonimização.

A leitura exige a mesma permissão da análise. Abrir ou limpar a conversa não reserva consultas. O limite de uso é de 30 reservas por empresa em 24 horas, incluindo falhas após a reserva e interrupções por segurança. Apenas o servidor grava resultados. Ao limpar, o conteúdo é removido e a versão avança para impedir que uma resposta antiga o restaure. A exclusão definitiva da OS, atendimento ou usuário remove a memória associada. O histórico de execução guarda metadados de uso.

## Manutenção

Edite as instruções em `supabase/functions/auxiliar-diagnostico/roteiros.ts`. Execute os testes a seguir antes de publicar o banco, a função e depois a interface.

- `node --experimental-strip-types --test scripts/testar-diagnostico-os.mjs`
- `node --experimental-strip-types supabase/tests/validate-memoria-diagnostico.mjs`

A função depende da migração `20261216130745_memoria_privada_diagnostico_os.sql` e valida a sessão com `auth.getUser`. Não registre o corpo da requisição ou a conversa nos logs.
