import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { EditorFichaEspecialidade } from "../../src/components/FichaEspecialidade";
const root = createRoot(document.body.appendChild(document.createElement("main")));
let versao = 0;
export function montar(valor, props) {
  flushSync(() =>
    root.render(
      <EditorFichaEspecialidade
        key={++versao}
        valor={valor}
        alterar={() => {}}
        {...props}
      />,
    ),
  );
}
