// Chip de vintage (C-2): base do LUPA e defasagem calculada contra a data corrente. Reutilizado por todo painel
// que exiba produção, área ou equipamentos. Elemento próprio, sem dependência do Calcite: o texto é o próprio
// conteúdo (nunca só cor) e o teste o exercita no jsdom.

import { rotuloVintage } from "../../domain/vintage";

export const TAG_VINTAGE_CHIP = "iea-vintage-chip";

/** Texto do chip para a data `hoje` (injetável para teste). */
export const textoDoChip = (hoje: Date): string => rotuloVintage(hoje);

class VintageChip extends HTMLElement {
  connectedCallback(): void {
    const texto = textoDoChip(new Date());
    this.textContent = texto;
    this.setAttribute("role", "note");
    this.setAttribute("aria-label", `Base de produção: ${texto}`);
    this.title = "Base de produção: o LUPA foi apresentado em 2016/17; a defasagem é contada até hoje.";
  }
}

/** Registra `<iea-vintage-chip>`; idempotente. */
export function definirVintageChip(): void {
  if (customElements.get(TAG_VINTAGE_CHIP) === undefined) customElements.define(TAG_VINTAGE_CHIP, VintageChip);
}
