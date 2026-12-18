import type { ReactNode } from "react";
import type { Ramo } from "../../lib/ramos";
import "./CabecalhoPainel.css";

const dataPainel = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  weekday: "long",
  day: "numeric",
  month: "long",
});

type Props = {
  ramo: Ramo;
  titulo: string;
  especialidade?: string;
  agora: Date;
  children: ReactNode;
};

export function CabecalhoPainel({
  ramo,
  titulo,
  especialidade,
  agora,
  children,
}: Props) {
  return (
    <div className="capa-operacao" data-ramo={ramo}>
      <div className="capa-texto">
        <span className="capa-contexto">
          {especialidade || dataPainel.format(agora)}
        </span>
        <h1>{titulo}</h1>
      </div>
      {children}
    </div>
  );
}
