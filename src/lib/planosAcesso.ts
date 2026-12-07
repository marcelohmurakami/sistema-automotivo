/** A assinatura é o limite máximo; permissões individuais só podem restringi-lo. */
export const recursosBasicos = [
  "production_board", "work_orders", "quotes", "customers", "catalog",
  "inventory", "history", "service_media", "simple_notes",
];
export const recursosIntermediarios = [
  ...recursosBasicos, "finance", "customer_accounts", "employees", "locations",
  "purchasing", "suppliers", "technical_reports", "warranty", "scheduling",
  "reports", "offline",
];
export const recursosPorPlano = {
  basic: recursosBasicos,
  intermediate: recursosIntermediarios,
  complete: [...recursosIntermediarios, "employee_reports", "contracts", "opportunities",
    "website", "customer_portal", "parts_requests", "automations", "ai"],
};
export const modulosAcesso: Record<string, { nome: string; recurso: string }> = {
  atendimentos: { nome: "Mapa e ordens de serviço", recurso: "work_orders" },
  orcamentos: { nome: "Orçamentos", recurso: "quotes" },
  clientes: { nome: "Clientes e bens", recurso: "customers" },
  catalogo: { nome: "Produtos e serviços", recurso: "catalog" },
  estoque: { nome: "Estoque simples", recurso: "inventory" },
  historico: { nome: "Histórico", recurso: "history" },
  arquivos: { nome: "Fotos e documentos dos atendimentos", recurso: "service_media" },
  financeiro: { nome: "Financeiro e custos", recurso: "finance" },
  contas_clientes: { nome: "Contas dos clientes", recurso: "customer_accounts" },
  equipe: { nome: "Funcionários", recurso: "employees" },
  localizacao: { nome: "Localização e etiquetas", recurso: "locations" },
  compras: { nome: "Compras", recurso: "purchasing" },
  fornecedores: { nome: "Fornecedores", recurso: "suppliers" },
  laudos: { nome: "Laudos técnicos", recurso: "technical_reports" },
  garantias: { nome: "Qualidade e garantia", recurso: "warranty" },
  agenda: { nome: "Agenda", recurso: "scheduling" },
  relatorios: { nome: "Relatórios", recurso: "reports" },
  offline: { nome: "Trabalhar sem internet", recurso: "offline" },
  comissoes: { nome: "Comissões e produtividade da equipe", recurso: "employee_reports" },
  contratos: { nome: "Contratos", recurso: "contracts" },
  oportunidades: { nome: "Clientes para contatar", recurso: "opportunities" },
  site: { nome: "Site e portal do cliente", recurso: "website" },
  integracoes: { nome: "Automações e IA", recurso: "automations" },
  administracao: { nome: "Configurações da empresa", recurso: "" },
};
export const recursoPorRota: Record<string, string> = {
  "/": "production_board", "/atendimentos": "work_orders", "/ordens-servico": "work_orders",
  "/orcamentos": "quotes", "/documentos": "quotes", "/clientes": "customers", "/objetos": "customers",
  "/catalogo": "catalog", "/estoque": "inventory", "/historico": "history",
  "/historico-importado": "history", "/financeiro": "finance", "/contas": "customer_accounts",
  "/funcionarios": "employees", "/localizacao": "locations", "/compras": "purchasing",
  "/suprimentos": "purchasing", "/fornecedores": "suppliers", "/laudos": "technical_reports",
  "/garantias": "warranty", "/agenda": "scheduling", "/produtividade": "scheduling",
  "/relatorios": "reports", "/execucao-offline": "offline", "/comissoes": "employee_reports",
  "/contratos": "contracts", "/oportunidades": "opportunities", "/meu-site": "website",
};
export function moduloDoRecurso(recurso: string) {
  if (["production_board", "simple_notes"].includes(recurso)) return "atendimentos";
  if (["customer_portal", "parts_requests"].includes(recurso)) return "site";
  if (recurso === "ai") return "integracoes";
  return Object.entries(modulosAcesso).find(([, m]) => m.recurso === recurso)?.[0];
}
