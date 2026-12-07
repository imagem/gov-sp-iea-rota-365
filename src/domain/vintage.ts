// Fonte única da base LUPA exibida na interface (C-2).
export const VINTAGE_LUPA = "LUPA 2016/17";
export const ANO_BASE_LUPA = 2017;

/** Anos entre a base do LUPA e `hoje` (calendário UTC, para não depender do fuso). */
export function defasagemAnos(hoje: Date): number {
  return hoje.getUTCFullYear() - ANO_BASE_LUPA;
}

export function rotuloVintage(hoje: Date): string {
  const anos = defasagemAnos(hoje);
  return `${VINTAGE_LUPA} · ${anos} ${anos === 1 ? "ano" : "anos"} de defasagem`;
}
