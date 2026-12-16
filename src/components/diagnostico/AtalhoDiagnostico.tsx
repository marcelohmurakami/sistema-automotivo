import { lazy, Suspense, useState } from "react";
import { ScanLine } from "lucide-react";
import { useAcesso } from "../../auth/contexto";
import { podeAlterar } from "../../auth/permissoes";
import { especialidades, especialidadePadrao } from "../../lib/especialidades";

const Diagnostico = lazy(() => import("./Diagnostico"));

export type ContextoOS = {
  especialidadeOS?: string;
  documento: string;
  equipamento: string;
  sintomas: string;
};

export function AtalhoDiagnostico(props: ContextoOS) {
  const acesso = useAcesso();
  const { oficina } = acesso;
  const [aberto, abrir] = useState(false);
  const [iniciado, iniciar] = useState(false);
  if (
    !oficina ||
    acesso.demo ||
    oficina.codigo_plano !== "complete" ||
    !podeAlterar(acesso, "work_orders") ||
    (oficina.perfil !== "staff" && !podeAlterar(acesso, "ai"))
  )
    return null;

  const ramo = oficina.ramo || "automotivo";
  const setor =
    [props.especialidadeOS, oficina.especialidade].find(
      (id) => id && especialidades[id]?.ramo === ramo,
    ) || especialidadePadrao(ramo);
  return (
    <div className="atalho-diagnostico">
      <button
        type="button"
        className="botao-secundario"
        onClick={() => {
          iniciar(true);
          abrir(true);
        }}
      >
        <ScanLine size={18} aria-hidden /> Diagnóstico com IA
      </button>
      {iniciado && (
        <Suspense fallback={aberto && <span role="status"> Abrindo diagnóstico…</span>}>
          <Diagnostico
            key={[oficina.id, acesso.usuario, props.documento].join("-")}
            {...props}
            oficina={oficina.id}
            especialidade={setor}
            ramo={ramo}
            aberto={aberto}
            fechar={() => abrir(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
