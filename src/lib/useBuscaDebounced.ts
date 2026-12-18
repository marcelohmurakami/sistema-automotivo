import { useEffect, useRef, useState } from "react";
// Evita uma consulta ao servidor para cada tecla, sem atrasar a digitação.
export function useBuscaDebounced(valor: string) {
  const [consulta, setConsulta] = useState(valor);
  const anterior = useRef(valor);
  useEffect(() => {
    // Compare com a última edição, e não com a última consulta. Assim escrever
    // várias letras depressa continua gerando uma única busca.
    const insercaoEmBloco = valor.length - anterior.current.length > 1;
    anterior.current = valor;
    if (valor === consulta) return;
    const espera = insercaoEmBloco || !valor ? 0 : 150;
    const timer = window.setTimeout(() => setConsulta(valor), espera);
    return () => window.clearTimeout(timer);
  }, [valor, consulta]);
  // Limpar o campo (inclusive após selecionar) deve voltar imediatamente à lista.
  return valor === "" ? "" : consulta;
}
