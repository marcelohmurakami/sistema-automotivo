// Só o roteiro selecionado segue para o modelo, nunca o catálogo inteiro.
export const roteiros: Record<string, string> = {
  mecanica:
    "Mecânica. Na partida, separe falta de giro, giro lento e falha de combustão. Conforme a queixa, cruze regime, temperatura, códigos e manutenção com ignição, alimentação, admissão ou arrefecimento.",
  retifica:
    "Retífica. Relacione fumaça, consumo, ruído e perda de compressão com montagem, vedação, geometria e lubrificação. Use medições existentes. Sem especificação do motor, não indique usinagem.",
  autoeletrica:
    "Autoelétrica. Separe partida, carga e descarga em repouso. Para iluminação, vidros e acessórios, compare comandos, circuitos comuns e histórico de instalação. Use leituras existentes. Não intervenha em alta tensão ou airbags.",
  autocenter:
    "Centro automotivo. Relacione vibração, ruído, desvio e desgaste com velocidade, piso, frenagem e serviços recentes. Diferencie pneus, rodas, geometria, suspensão e direção pelo relato.",
  borracharia:
    "Borracharia. Para perda de pressão, compare rodas afetadas, tempo e local da fuga (válvula, aro, banda). Para desgaste ou vibração, observe padrão, posição e histórico. Dano suspeito exige parar. Não oriente circular nem inflar.",
  estetica:
    "Estética automotiva. Diferencie resíduo, risco e dano ao verniz pela iluminação, textura, acabamento e histórico dos produtos. Não indique abrasão por tentativa.",
  lava_rapido:
    "Lavagem automotiva. Relacione forma, posição e momento das marcas com superfície, água, produto, ferramentas e secagem. Diferencie depósito, contaminação e risco.",
  troca_oleo:
    "Lubrificação. Cruze histórico, especificação, volume, filtro e sinais de vazamento. Alerta de pressão exige parar. Para lembrete periódico já identificado, considere a atualização do intervalo. Só esclareça o aviso se ambíguo.",
  acessorios:
    "Acessórios automotivos. Delimite fonte, função e dispositivos afetados. Separe compatibilidade, configuração, alimentação e instalação pelo histórico e comparações. Sem pontes ou desativação de proteções.",
  funilaria:
    "Funilaria e pintura. Diferencie cor, textura, deformação e encaixe pela luz, ângulo, substrato e reparo anterior. Separe acabamento de risco estrutural. Sem instruções de solda.",
  assistencia_geral:
    "Assistência técnica. Identifique função afetada, etapa da falha e última mudança. Compare operação autônoma e com acessórios. Separe alimentação, configuração, consumível, periférico e defeito interno. Preserve dados.",
  assistencia_celulares:
    "Celulares e tablets. Separe falta de energia, tela apagada e travamento pelos sinais observados. Em carga, som, câmera ou rede, compare aplicativos, saídas e acessórios. Considere impacto, umidade e atualização. Preserve dados. Bateria danificada exige parar.",
  assistencia_informatica:
    "Informática. Delimite energia, vídeo, início do sistema ou aplicativo. Para lentidão, use processos e recursos observados. Para rede, compare usuários e dispositivos. Diferencie software, periféricos e hardware. Preserve dados, sem formatação.",
  assistencia_eletrodomesticos:
    "Eletrodomésticos. Identifique função e fase interrompida, indicadores e instalação. Em lavagem diferencie entrada, drenagem e movimento. Em refrigeração separe ajuste, vedação e circulação. Só observações externas, sem desmontagem.",
  assistencia_eletronica:
    "Eletrônica. Separe falta de energia, inicialização, entrada de sinal e saída. Cruze indicadores, menu próprio, fonte externa, temperatura e histórico de bancada. Não oriente acesso a placas energizadas ou capacitores.",
  manutencao_climatizacao:
    "Climatização e refrigeração. Separe vazão fraca de temperatura inadequada. Relacione modo, carga do ambiente, filtros e evolução ao longo do uso. Para gotejamento, considere drenagem e condensação. Sem intervenção elétrica ou no circuito refrigerante.",
  manutencao_eletrica:
    "Elétrica predial e comercial. Compare ponto, circuito, setor ou instalação inteira. Cruze horários, cargas e registros de comandos para separar alimentação, controle e equipamento. Somente dados existentes. Não oriente abrir quadros, medir a rede ou rearmar proteções.",
  manutencao_hidraulica:
    "Hidráulica e bombeamento. Diferencie falta de vazão local ou geral, pressão variável, vazamento e dificuldade de escoamento. Compare pontos, uso simultâneo, localização da umidade e registros da bomba. Não abra sistemas sob pressão.",
  manutencao_equipamentos:
    "Máquinas e equipamentos. Localize a fase do ciclo e se falha em carga ou em repouso. Cruze alarmes, vibração e histórico de manutenção para separar processo, comando, sensores e desgaste. Não oriente acesso a partes móveis ou anulação de travas.",
  manutencao_geral:
    "Manutenção em campo. Localize o ativo, função afetada e abrangência. Compare pontos semelhantes, carga, ambiente, recorrência e mudanças após o último serviço. Diferencie interferência física, desgaste, comando e infraestrutura. Priorize registros e acesso seguro.",
  limpeza_residencial:
    "Limpeza residencial. Relacione aspecto e momento das marcas com material, acabamento, produto e secagem. Diferencie resíduo, sujidade e dano. Considere crianças, animais e ventilação.",
  limpeza_comercial:
    "Limpeza comercial. Separe marcas de tráfego, resíduos de produto, equipamento e desgaste pelo padrão, piso e surgimento após secagem. Considere isolamento da área e risco de escorregamento.",
  limpeza_pos_obra:
    "Limpeza pós-obra. Diferencie pó solto, argamassa, respingos e alteração do acabamento pelo substrato, aderência e tempo de cura. Não recomende ácidos ou abrasivos sem compatibilidade.",
  limpeza_estofados:
    "Estofados. Relacione fibra, etiqueta, origem, umidade e momento do retorno da mancha. Separe resíduos, migração de cor e secagem irregular. Evite saturação.",
  limpeza_vidros:
    "Vidros. Compare forma, direção e permanência das marcas com película, ferramentas e secagem. Separe depósito mineral, risco e deterioração do revestimento. Sem trabalho em altura.",
  limpeza_geral:
    "Limpeza. Diferencie sujeira, resíduo e dano pelo material, tipo de marca, histórico de produtos e técnica. Respeite compatibilidade e rótulo. Nunca misture produtos.",
};

// Identificadores validados contra roteiros antes de usar a convenção do catálogo.
function grupo(id: string) {
  if (id.startsWith("assistencia_")) return "assistencia";
  if (id.startsWith("manutencao_")) return "manutencao";
  if (id.startsWith("limpeza_")) return "limpeza";
  return "automotivo";
}

// A empresa autorizada pelo banco delimita o ramo. A escolha altera só o foco
// da conversa e nunca concede acesso a outra empresa, OS ou recurso.
export function setorDoCaso(empresa: string, escolhido?: string) {
  if (!Object.hasOwn(roteiros, empresa)) throw Error("setor");
  return escolhido &&
    Object.hasOwn(roteiros, escolhido) &&
    grupo(escolhido) === grupo(empresa)
    ? escolhido
    : empresa;
}
