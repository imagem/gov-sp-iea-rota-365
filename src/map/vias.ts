// Identidade de via física. Segmentos entre o mesmo par de nós (arestas paralelas) são a mesma estrada;
// o domínio atribui os fatores a UMA cópia e zera a outra. Desenhar as duas por segmento mostraria a cópia
// zerada como uma estrada de baixo valor por cima (ou por baixo) de uma crítica.

export interface LinhaSegmento {
  id: string;
  viaId: string;
  producaoValorRS: number;
}

/** Sombra -> segmento principal da mesma via. Principal = maior `producaoValorRS`; empate: menor `id` (ordem lexicográfica), independente da ordem de entrada. */
export function mapaSombraParaPrincipal(linhas: readonly LinhaSegmento[]): Map<string, string> {
  const principal = new Map<string, LinhaSegmento>();
  for (const l of linhas) {
    const atual = principal.get(l.viaId);
    const vence =
      atual === undefined ||
      l.producaoValorRS > atual.producaoValorRS ||
      (l.producaoValorRS === atual.producaoValorRS && l.id < atual.id);
    if (vence) principal.set(l.viaId, l);
  }
  const sombras = new Map<string, string>();
  for (const l of linhas) {
    const p = principal.get(l.viaId)!;
    if (p.id !== l.id) sombras.set(l.id, p.id);
  }
  return sombras;
}

/** Ids dos segmentos que não representam a via (cópias paralelas perdedoras), na ordem de entrada. */
export const idsDeSegmentosSombra = (linhas: readonly LinhaSegmento[]): string[] => [
  ...mapaSombraParaPrincipal(linhas).keys(),
];
