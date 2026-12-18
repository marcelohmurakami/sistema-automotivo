import { lazy, useEffect } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";
import { ProvedorAcesso } from "./auth/ProvedorAcesso";
import { CarregamentoPagina } from "./components/CarregamentoPagina";
import { PrepararNavegacao } from "./components/PrepararNavegacao";
import { MedicaoUsabilidade } from "./components/MedicaoUsabilidade";
import { SincronizacaoDocumentosOffline } from "./components/offline/SincronizacaoDocumentosOffline";
import { useAcesso } from "./auth/contexto";
import { paginaInicial } from "./paginasIniciais";
import { anteciparPainel } from "./lib/prepararNavegacao";
import "./App.css";
import "./Tema.css";
import "./Clareza.css";
import "./Identidade.css";

const RotasSistema = paginaInicial(() => import("./RotasSistema"));
const ExecucaoOffline = lazy(() =>
  import("./pages/ExecucaoOffline").then((m) => ({ default: m.ExecucaoOffline })),
);

function ConteudoRotas() {
  const { pathname } = useLocation();
  const acesso = useAcesso();
  useEffect(() => {
    const { oficina, carregando, segundoFatorExigido, erro } = acesso;
    if (pathname !== "/" || !oficina || carregando || segundoFatorExigido || erro)
      return;
    const auto = !oficina.ramo || oficina.ramo === "automotivo";
    if (acesso.permite(auto ? "production_board" : "customers"))
      anteciparPainel(auto ? "mapa" : "servicos");
  }, [pathname, acesso]);
  // A área local não precisa inicializar os menus, formulários e serviços online.
  // Os provedores permanecem montados ao entrar ou voltar para o sistema.
  return pathname.replace(/\/+$/, "").toLowerCase() === "/execucao-offline" ? (
    <ExecucaoOffline />
  ) : (
    <RotasSistema />
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ProvedorAcesso>
        <PrepararNavegacao />
        <MedicaoUsabilidade />
        <SincronizacaoDocumentosOffline />
        <CarregamentoPagina>
          <ConteudoRotas />
        </CarregamentoPagina>
      </ProvedorAcesso>
    </BrowserRouter>
  );
}
