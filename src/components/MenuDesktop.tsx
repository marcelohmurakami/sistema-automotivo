import { useSyncExternalStore, type ReactNode } from "react";

// Mesma condição de App.css. Não monte duas árvores de links no celular.
const compacto = window.matchMedia("(max-width: 1020px)");
function observar(avisar: () => void) {
  compacto.addEventListener("change", avisar);
  return () => compacto.removeEventListener("change", avisar);
}
const ler = () => compacto.matches;

export function MenuDesktop({ children }: { children: ReactNode }) {
  const oculto = useSyncExternalStore(observar, ler);
  return oculto ? null : <aside className="sidebar-desktop">{children}</aside>;
}
