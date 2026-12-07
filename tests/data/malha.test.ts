import { describe, expect, it } from "vitest";
import { MUNICIPIOS } from "../../src/config/municipios";
import { dentroDoPoligono } from "../../src/domain/geometry";
import type { Ponto } from "../../src/domain/types";
import { ENVELOPE, montarMunicipios } from "../../src/data/geo/gerarMalha";
import { carregarRelevo } from "../../src/data/geo/base";
import { criarCampoRelevo } from "../../src/data/generators/relevo";

// Os testes do Voronoi (célula da sede mais próxima, anel de sítios fantasma, ruído de vértice,
// aresta gêmea entre vizinhos e variação por seed) foram removidos com o algoritmo: a malha agora é
// o limite oficial do IBGE, congelado, e nenhuma dessas propriedades é mais afirmável nem desejável.
// O que sobrevive aqui são as propriedades da MALHA — as que valem para qualquer malha municipal.

const produto = (o: Ponto, a: Ponto, b: Ponto) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Interseção própria (cruzamento transversal) dos segmentos `p1p2` e `p3p4`; toque em vértice não conta. */
function seCruzam(p1: Ponto, p2: Ponto, p3: Ponto, p4: Ponto): boolean {
  const d1 = produto(p3, p4, p1);
  const d2 = produto(p3, p4, p2);
  const d3 = produto(p1, p2, p3);
  const d4 = produto(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

describe("montarMunicipios", () => {
  it("monta 24 polígonos, um por município da lista normativa, na ordem dela", () => {
    const malha = montarMunicipios();
    expect(malha).toHaveLength(24);
    expect(malha.map((m) => m.nome)).toEqual(MUNICIPIOS.map((m) => m.nome));
    expect(malha.map((m) => m.codIbge)).toEqual(MUNICIPIOS.map((m) => m.codIbge));
  });

  it("cada sede cai dentro do polígono do seu próprio município", () => {
    for (const m of montarMunicipios())
      expect(dentroDoPoligono(m.sedeCoord, m.rings[0]!), m.nome).toBe(true);
  });

  it("as áreas municipais são plausíveis (80 a 900 km²) e a mediana fica entre 180 e 320 km²", () => {
    const areas = montarMunicipios().map((m) => {
      expect(m.areaKm2, m.nome).toBeGreaterThan(80);
      expect(m.areaKm2, m.nome).toBeLessThan(900);
      return m.areaKm2;
    }).sort((x, y) => x - y);
    const mediana = (areas[11]! + areas[12]!) / 2;
    expect(mediana).toBeGreaterThan(180); // mediana real das áreas: 237 km²
    expect(mediana).toBeLessThan(320);
  });

  it("os anéis são abertos, com pelo menos 3 vértices e sem auto-interseção", () => {
    for (const m of montarMunicipios()) {
      expect(m.rings.length, m.nome).toBeGreaterThanOrEqual(1);
      for (const anel of m.rings) {
        expect(anel.length, m.nome).toBeGreaterThanOrEqual(3);
        // Anel aberto: o SDK fecha sozinho; repetir o primeiro vértice criaria aresta de comprimento zero.
        expect(anel[0], m.nome).not.toEqual(anel[anel.length - 1]);
        const n = anel.length;
        for (let i = 0; i < n; i++) {
          for (let k = i + 1; k < n; k++) {
            if ((k + 1) % n === i || (i + 1) % n === k) continue; // arestas vizinhas compartilham vértice
            expect(
              seCruzam(anel[i]!, anel[(i + 1) % n]!, anel[k]!, anel[(k + 1) % n]!),
              `${m.nome}: arestas ${i} e ${k}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it("os 24 municípios não se sobrepõem", () => {
    const malha = montarMunicipios();
    const passo = 0.0037; // incomensurável com a grade dos vértices, evita cair sobre arestas
    let cobertos = 0;
    for (let lon = ENVELOPE.lonMin + passo / 2; lon < ENVELOPE.lonMax; lon += passo) {
      for (let lat = ENVELOPE.latMin + passo / 3; lat < ENVELOPE.latMax; lat += passo) {
        const donos = malha.filter((m) => m.rings.some((anel) => dentroDoPoligono([lon, lat], anel))).length;
        expect(donos, `ponto ${lon},${lat}`).toBeLessThanOrEqual(1);
        cobertos += donos;
      }
    }
    // Cobre bem menos do envelope que o Voronoi cobria, e é o esperado: a regional não é um retângulo.
    // A varredura tem ~87.500 pontos e a cobertura real é ~47.600 (54% do envelope, 7.538 km² de
    // 13.861). O piso fica logo abaixo disso: com `> 10_000` metade dos municípios poderia sumir da
    // malha e o teste passaria — e esta é a troca mais load-bearing do ramo.
    expect(cobertos).toBeGreaterThan(45_000);
  });

  it("não depende de sorteio: chamadas sucessivas são idênticas", () => {
    expect(montarMunicipios()).toEqual(montarMunicipios());
  });
});

/*
 * Contenção dos limites REAIS no ENVELOPE — e o desvio conhecido, declarado em número.
 *
 * O `ENVELOPE` é resíduo da era sintética: o Voronoi era construído DENTRO dele, então a contenção
 * era tautológica. Com os limites oficiais do IBGE ela deixou de ser: a borda norte de Palestina
 * ultrapassa o envelope em 0,0295° (~3,3 km, ~20,4 km², 0,27% da regional). Como
 * `scripts/base/amostrarDem.mjs` deriva a grade do próprio `ENVELOPE`, essa faixa NÃO foi amostrada
 * do Copernicus DEM: `localizar` (relevo.ts) limita o ponto à grade, e lá altitude e declividade são
 * as da célula de borda, extrapoladas. A ficha de proveniência declara isso.
 *
 * Este teste não afirma "zero excedente", que seria falso. Ele AFIRMA O DESVIO MEDIDO com teto
 * apertado, para travar a regressão nos dois sentidos: alargar os limites (ou encolher o envelope)
 * aumenta a faixa extrapolada e o teste fala. Alargar o `ENVELOPE` para conter tudo moveria a
 * origem de `paraKm`, a grade do DEM, o sorteio de posição das UPAs e o golden — é tarefa do H2-B.
 */
describe("contenção dos limites reais no ENVELOPE e na grade do DEM", () => {
  const bbox = () => {
    let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
    for (const m of montarMunicipios())
      for (const anel of m.rings)
        for (const [lon, lat] of anel) {
          lonMin = Math.min(lonMin, lon);
          lonMax = Math.max(lonMax, lon);
          latMin = Math.min(latMin, lat);
          latMax = Math.max(latMax, lat);
        }
    return { lonMin, lonMax, latMin, latMax };
  };

  it("oeste, leste e sul cabem no envelope", () => {
    const b = bbox();
    expect(b.lonMin).toBeGreaterThanOrEqual(ENVELOPE.lonMin);
    expect(b.lonMax).toBeLessThanOrEqual(ENVELOPE.lonMax);
    expect(b.latMin).toBeGreaterThanOrEqual(ENVELOPE.latMin);
  });

  it("o norte EXCEDE o envelope em 0,0295° (~3,3 km), e só nisso", () => {
    const excesso = bbox().latMax - ENVELOPE.latMax;
    expect(excesso).toBeCloseTo(0.0295, 4); // medido: latMax real -20,1705 contra -20,2 do envelope
    expect(excesso).toBeLessThan(0.031); // teto apertado: mais do que isso é regressão, não arredondamento
  });

  it("a grade do DEM termina no envelope, então a faixa norte é extrapolada da célula de borda", () => {
    const { latMin, passo, nLinhas, lonMin, nCols } = carregarRelevo();
    expect(latMin).toBeCloseTo(ENVELOPE.latMin, 10);
    expect(lonMin).toBeCloseTo(ENVELOPE.lonMin, 10);
    expect(latMin + (nLinhas - 1) * passo).toBeCloseTo(ENVELOPE.latMax, 10);
    expect(lonMin + (nCols - 1) * passo).toBeCloseTo(ENVELOPE.lonMax, 10);
    // Acima da última linha da grade o campo repete a borda: é a limitação declarada na ficha.
    const campo = criarCampoRelevo();
    const naBorda: Ponto = [-49.78, ENVELOPE.latMax];
    const acimaDaBorda: Ponto = [-49.78, ENVELOPE.latMax + 0.0295];
    expect(campo.altitudeM(acimaDaBorda)).toBeCloseTo(campo.altitudeM(naBorda), 10);
    expect(campo.declividadePct(acimaDaBorda)).toBeCloseTo(campo.declividadePct(naBorda), 10);
  });
});
