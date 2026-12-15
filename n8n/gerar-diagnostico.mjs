import { writeFile } from "node:fs/promises";

// O webhook público não recebe texto livre, identificadores ou credenciais.
// A API do modelo só é chamada no servidor, depois de conferir plano, OS e cota.
export const roteiros = {
  mecanica:
    "Mecânica • Compare motor frio e quente, regime, manutenção recente e códigos já lidos. Separe falha de ignição, alimentação e admissão por evidências.",
  retifica:
    "Retífica • Relacione sintomas e histórico de montagem com medições disponíveis de vedação, geometria e lubrificação. Exija especificação do motor antes de indicar usinagem.",
  autoeletrica:
    "Autoelétrica • Diferencie partida, carga e consumo em repouso. Peça medições já feitas e histórico de acessórios. Não intervenha em alta tensão ou airbags.",
  autocenter:
    "Centro automotivo • Diferencie vibração por velocidade, rotação, frenagem ou piso com base no relato. Considere pneus, rodas, suspensão e direção.",
  borracharia:
    "Pneus • Diferencie perda de pressão, dano estrutural e desgaste pelo local e pelo tempo de perda. Não recomende rodar com dano suspeito.",
  estetica:
    "Estética • Identifique o acabamento, o produto aplicado e a iluminação. Diferencie resíduo superficial, risco e falha de verniz antes de remover material.",
  lava_rapido:
    "Lavagem • Relacione pontos, manchas ou riscos à água, secagem, material e histórico dos produtos. Não indique misturas.",
  troca_oleo:
    "Lubrificação • Confira no relato a especificação, volume, filtro, intervalo, vazamento e alertas. Alerta de pressão exige parar e encaminhar.",
  acessorios:
    "Acessórios • Cruze compatibilidade, versão e instalação recente com o início do sintoma. Não oriente pontes ou desativação de proteções.",
  funilaria:
    "Funilaria e pintura • Localize dano, substrato, acabamento e histórico de reparo. Separe defeitos visuais de risco estrutural e evite instruções de solda.",
  assistencia_geral:
    "Assistência técnica • Separe alimentação externa, configuração e defeito interno pelo histórico, indicadores e acessórios compatíveis.",
  assistencia_celulares:
    "Celulares • Considere versão, carga, impacto, umidade, tela e acessórios. Preserve dados e trate bateria inchada como risco imediato.",
  assistencia_informatica:
    "Informática • Diferencie energia, inicialização, sistema e periféricos. Priorize integridade dos dados e verificações reversíveis.",
  assistencia_eletrodomesticos:
    "Eletrodomésticos • Identifique a fase do ciclo, alertas e condições de instalação. Limite a conferências externas seguras.",
  assistencia_eletronica:
    "Eletrônica • Relacione alimentação, periféricos, aquecimento e histórico de bancada. Sem instruções em placas energizadas ou capacitores.",
  manutencao_climatizacao:
    "Climatização • Compare ventilação, temperatura, modo, drenagem e último serviço. Não oriente intervenção em circuito refrigerante ou energizado.",
  manutencao_eletrica:
    "Manutenção elétrica • Delimite alcance da falha, horários, cargas e registros existentes. Não oriente rearmes, abertura ou medições na rede.",
  manutencao_hidraulica:
    "Hidráulica • Diferencie infiltração, vazamento, perda de pressão e obstrução por localização, horário e uso. Não abra sistemas sob pressão.",
  manutencao_equipamentos:
    "Equipamentos • Relacione carga, ciclos, alarmes, vibração e última manutenção. Sem instruções de acesso a partes móveis.",
  manutencao_geral:
    "Manutenção de campo • Delimite o ativo, ambiente, recorrência, mudanças recentes, registros e condição de acesso seguro.",
  limpeza_residencial:
    "Limpeza residencial • Diferencie tipo de superfície, sujeira, tempo de contato e acabamento. Considere crianças, animais e ventilação.",
  limpeza_comercial:
    "Limpeza comercial • Compare tráfego, tipo de piso, equipamento e resíduos. Considere risco de escorregamento e isolamento da área.",
  limpeza_pos_obra:
    "Pós-obra • Separe poeira, argamassa, respingos e dano permanente pelo substrato e tempo de cura. Não recomende abrasivos ou ácidos sem compatibilidade.",
  limpeza_estofados:
    "Estofados • Confira fibra, etiqueta, origem da mancha, migração de cor e secagem. Evite saturação do enchimento.",
  limpeza_vidros:
    "Vidros • Diferencie marcas minerais, película, riscos e deterioração do revestimento. Não oriente trabalho em altura.",
  limpeza_geral:
    "Limpeza • Identifique material, acabamento, contaminante e produtos já usados. Priorize compatibilidade pelo rótulo e nunca misture produtos.",
};

const receber = "Receber especialidade";
const escolher = "Selecionar roteiro técnico";
const preparar = "Preparar consulta GPT-6.3 Astra";
export const fluxo = {
  name: "Pátio • Diagnóstico técnico de OS | Completo",
  id: "PatioDiagOs26V01",
  active: false,
  settings: {
    executionOrder: "v1",
    saveDataErrorExecution: "none",
    saveDataSuccessExecution: "none",
    saveManualExecutions: false,
    saveExecutionProgress: false,
  },
  nodes: [
    {
      name: receber,
      id: "66f75d2e-f919-47a5-b8bc-b63e456afeb1",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      webhookId: "a0ebd6ec-407e-4001-aa7c-7adf59e677aa",
      parameters: {
        httpMethod: "POST",
        path: "patio-diagnostico-os-v1",
        responseMode: "lastNode",
        responseData: "firstEntryJson",
        options: {},
      },
    },
    {
      name: escolher,
      id: "c6858682-d836-4838-80f9-0892494059f3",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [270, 0],
      parameters: {
        jsCode: [
          "const roteiros = " + JSON.stringify(roteiros, null, 2) + ";",
          "const b = $input.first().json.body;",
          "if (!b || Object.keys(b).length !== 2 || typeof b.setor !== 'string' || !Object.hasOwn(roteiros,b.setor) || typeof b.reavaliar !== 'boolean') return [{json:{erro:'Parâmetros inválidos'}}];",
          "return [{json:{setor:b.setor, roteiro:roteiros[b.setor], reavaliar:b.reavaliar}}];",
        ].join("\n"),
      },
    },
    {
      name: preparar,
      id: "10359e4a-f4d1-45c4-8e22-857932297763",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [540, 0],
      parameters: {
        jsCode: [
          "const {setor,roteiro,reavaliar,erro} = $input.first().json;",
          "if (erro) return [{json:{erro}}];",
          "const foco = reavaliar ? 'Use os resultados relatados para descartar hipóteses, evite repetir testes e escolha a próxima verificação que melhor distingue as causas restantes.' : 'Comece pelo teste seguro mais rápido que diferencia as causas. Se faltarem evidências, priorize as perguntas de maior valor.';",
          "return [{json:{versao:1,model:'gpt-6.3-astra',setor,reavaliar,instructions:roteiro+' '+foco}}];",
        ].join("\n"),
      },
    },
  ],
  connections: {
    [receber]: { main: [[{ node: escolher, type: "main", index: 0 }]] },
    [escolher]: { main: [[{ node: preparar, type: "main", index: 0 }]] },
  },
};

if (
  process.argv[1] &&
  import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1]).href
) {
  await writeFile(
    new URL("./workflows/03-diagnostico-tecnico.json", import.meta.url),
    JSON.stringify(fluxo, null, 2) + "\n",
  );
}
