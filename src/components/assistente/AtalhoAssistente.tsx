import { lazy, Suspense, useState } from "react";
import { Sparkles } from "lucide-react";
import { useAcesso } from "../../auth/contexto";
import { permitido } from "./preparo";
import "./AtalhoAssistente.css";

const Painel = lazy(() => import("./PainelAssistente"));

function Janela() {
  const [ativo, ativar] = useState(false),
    [aberto, abrir] = useState(false);
  return (
    <>
      <button
        type="button"
        className="patio-atalho-ia"
        aria-label="Abrir assistente"
        aria-haspopup="dialog"
        aria-expanded={aberto}
        onClick={() => {
          ativar(true);
          abrir(true);
        }}
      >
        <Sparkles aria-hidden size={21} />
        <span>Assistente</span>
      </button>
      {ativo && (
        <Suspense
          fallback={
            <span className="patio-carregando-ia" role="status">
              Abrindo assistente…
            </span>
          }
        >
          <Painel aberto={aberto} fechar={() => abrir(false)} />
        </Suspense>
      )}
    </>
  );
}

export function AtalhoAssistente() {
  const a = useAcesso();
  if (!permitido(a)) return null;
  const o = a.oficina!;
  return (
    <Janela key={JSON.stringify([a.usuario, o.id, o.perfil, o.recursos, o.modulos])} />
  );
}
