// Quanto do mapa o painel da esquerda e as zonas de resultado tapam agora (2026-11-21).
//
// Medido na hora do clique, e não guardado: o painel abre, fecha e muda de largura, as zonas recolhem, e uma constante
// envelheceria no primeiro redimensionar. O enquadramento (`map/extent.ts`, `reservarCobertura`) usa estas frações para
// centrar a obra ou a via na faixa livre do mapa, e não atrás dos resultados ou da tabela.

import type { Cobertura } from "../map/extent";

const limitar = (f: number): number => Math.min(Math.max(f, 0), 1);

export function coberturaDoMapa(mapa: HTMLElement): Required<Cobertura> {
  const largura = mapa.clientWidth;
  const altura = mapa.clientHeight;
  const nada = { esquerda: 0, direita: 0, baixo: 0 };
  if (largura === 0 || altura === 0) return nada;
  const m = mapa.getBoundingClientRect();
  const caixa = (seletor: string): DOMRect | null => mapa.querySelector<HTMLElement>(`${seletor}:not([hidden])`)?.getBoundingClientRect() ?? null;
  const painel = caixa(".iea-painel-esq");
  const dir = caixa(".iea-zona--dir");
  const baixo = caixa(".iea-zona--baixo");
  return {
    esquerda: painel === null ? 0 : limitar((painel.right - m.left) / largura),
    direita: dir === null ? 0 : limitar((m.right - dir.left) / largura),
    baixo: baixo === null ? 0 : limitar((m.bottom - baixo.top) / altura),
  };
}
