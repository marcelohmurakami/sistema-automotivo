# Expansão do sistema automotivo — 01/10/2026

## Entregue no código e no Supabase

- `/notinhas`: emissão atômica, numeração por oficina, PDF, listagem e cancelamento preservando os valores. Disponível desde o Básico. Não movimenta estoque ou financeiro e não comprova pagamento.
- Orçamentos: até 20 fotos JPG/PNG/WebP de até 10 MB por versão. Upload reservado, confirmação, recuperação de envio incompleto e congelamento após emissão. A revisão copia os vínculos das fotos. A proposta pública obtém links de Storage válidos por 60 segundos, somente após validar o token do orçamento.
- OS: PDF do atendimento com cliente, veículo, itens, valores, garantia e assinatura de recebimento. Não expõe observações internas nem histórico interno.
- Configurações: logo PNG/JPG reduzido no navegador, cor e rodapé. Notinhas e orçamentos preservam a identidade da emissão; a OS usa a identidade atual ao gerar o documento.
- `/meu-site`: configuração do site, publicação de peças do catálogo, habilitação do portal, liberação/revogação do cliente e gestão de pedidos.
- `/oficina/:slug`: site público e área autenticada. O cliente cria/confirma a conta; o responsável libera o cadastro cujo e-mail corresponde ao usuário confirmado. Dados e históricos são filtrados por acesso e oficina no servidor. Pedidos não cobram nem reservam estoque.

## Integrações atuais

Consulte o [guia do diagnóstico técnico](../n8n/README.md). As fotos de propostas continuam disponíveis. O usuário escolhe quando compartilhar propostas e pesquisas.
