import type { MouseEvent } from "react";

/** A linha abre a consulta, sem interceptar seus atalhos ou a seleção de texto. */
export function abrirRegistroAoClicar(
  evento: MouseEvent<HTMLElement>,
  abrir: () => void,
) {
  if (evento.defaultPrevented || evento.button !== 0) return;
  const alvo = evento.target;
  if (!(alvo instanceof Element)) return;
  if (
    alvo.closest(
      'button, a, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable="true"]',
    ) ||
    evento.currentTarget.ownerDocument.getSelection()?.toString()
  )
    return;
  abrir();
}
