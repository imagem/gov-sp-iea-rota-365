import { areaHa, centroide, dentroDoPoligono } from "../../domain/geometry";
import type { CampoRelevo, Ponto } from "../../domain/types";
import { carregarRelevo } from "../geo/base";
import { COS_REF, KM_POR_GRAU } from "../geo/plano";

/** Lado da grade regular de `estatisticasDe`. */
const LADO_GRADE_ESTATISTICAS = 5;

/**
 * Relevo REAL da regional: interpolação bilinear da grade do Copernicus DEM congelada em
 * `relevo.json` (ver `scripts/base/amostrarDem.mjs`). Não há `Rng`: o terreno é dado, não sorteio —
 * por isso o relevo também saiu do fluxo de sorteios do cenário.
 *
 * Fora do envelope o ponto é limitado à grade: a altitude é a da borda e a declividade é o gradiente
 * da célula de borda, o que mantém ambas finitas para qualquer entrada (nunca NaN). A declividade vem do gradiente
 * da célula que contém o ponto, em diferenças finitas sobre os quatro cantos, e não de diferenças
 * entre pontos interpolados — numa grade de 250 m a bilinear é plana por partes em cada célula, e o
 * gradiente analítico da célula é o que ela de fato representa.
 */
export function criarCampoRelevo(): CampoRelevo {
  const { lonMin, latMin, passo, nCols, nLinhas, altitudes } = carregarRelevo();
  const celula = (i: number, j: number) => altitudes[j * nCols + i]!;

  /** Célula (i, j) que contém o ponto e a fração dentro dela, com o ponto limitado à grade. */
  const localizar = (p: Ponto) => {
    const u = Math.min(nCols - 1, Math.max(0, (p[0] - lonMin) / passo));
    const v = Math.min(nLinhas - 1, Math.max(0, (p[1] - latMin) / passo));
    const i = Math.min(nCols - 2, Math.floor(u));
    const j = Math.min(nLinhas - 2, Math.floor(v));
    return { i, j, fx: u - i, fy: v - j };
  };

  const altitudeM = (p: Ponto): number => {
    const { i, j, fx, fy } = localizar(p);
    const baixo = celula(i, j) * (1 - fx) + celula(i + 1, j) * fx;
    const alto = celula(i, j + 1) * (1 - fx) + celula(i + 1, j + 1) * fx;
    return baixo * (1 - fy) + alto * fy;
  };

  const passoXM = passo * KM_POR_GRAU * COS_REF * 1000;
  const passoYM = passo * KM_POR_GRAU * 1000;
  const declividadePct = (p: Ponto): number => {
    const { i, j, fx, fy } = localizar(p);
    const a = celula(i, j);
    const b = celula(i + 1, j);
    const c = celula(i, j + 1);
    const d = celula(i + 1, j + 1);
    // Gradiente da bilinear dentro da célula: varia com a fração na outra direção.
    const dzx = (b - a) * (1 - fy) + (d - c) * fy;
    const dzy = (c - a) * (1 - fx) + (d - b) * fx;
    return 100 * Math.hypot(dzx / passoXM, dzy / passoYM);
  };

  const estatisticasDe = (anel: Ponto[]) => {
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [lon, lat] of anel) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    const amostras: Ponto[] = [];
    for (let i = 0; i < LADO_GRADE_ESTATISTICAS; i++) {
      for (let j = 0; j < LADO_GRADE_ESTATISTICAS; j++) {
        const p: Ponto = [
          minLon + ((i + 0.5) / LADO_GRADE_ESTATISTICAS) * (maxLon - minLon),
          minLat + ((j + 0.5) / LADO_GRADE_ESTATISTICAS) * (maxLat - minLat),
        ];
        if (dentroDoPoligono(p, anel)) amostras.push(p);
      }
    }
    // Anel muito fino ou degenerado pode não conter nenhum ponto da grade.
    if (amostras.length === 0) amostras.push(areaHa(anel) > 0 ? centroide(anel) : anel[0]!);

    let soma = 0, somaDecl = 0, min = Infinity, max = -Infinity;
    for (const p of amostras) {
      const a = altitudeM(p);
      soma += a;
      somaDecl += declividadePct(p);
      if (a < min) min = a;
      if (a > max) max = a;
    }
    return { media: soma / amostras.length, min, max, declividade: somaDecl / amostras.length };
  };

  return { altitudeM, declividadePct, estatisticasDe };
}
