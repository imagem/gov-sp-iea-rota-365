import { describe, expect, it } from "vitest";
import {
  areaHa,
  centroide,
  dentroDoPoligono,
  distanciaM,
  distanciaPontoSegmentoM,
} from "../../src/domain/geometry";
import type { Ponto } from "../../src/domain/types";

// Quadrado de ~1 km de lado próximo a São José do Rio Preto (lat ~ -20,8).
const LAT = -20.8;
const DLAT = 1000 / 111_195; // 1 km em graus de latitude
const DLON = 1000 / (111_195 * Math.cos((LAT * Math.PI) / 180)); // 1 km em graus de longitude

/** Quadrado de ~1 km de lado com o canto sudoeste em `lat`. */
function quadradoEm(lat: number): Ponto[] {
  const dLon = 1000 / (111_195 * Math.cos((lat * Math.PI) / 180));
  return [
    [-49.4, lat],
    [-49.4 + dLon, lat],
    [-49.4 + dLon, lat + DLAT],
    [-49.4, lat + DLAT],
    [-49.4, lat],
  ];
}
const quadrado1km = quadradoEm(LAT);

describe("geometria", () => {
  it("distanciaM entre duas sedes conhecidas bate com a distância real", () => {
    // SJRP → Mirassol: ~15 km
    const d = distanciaM([-49.3758, -20.8113], [-49.5211, -20.8181]);
    expect(d).toBeGreaterThan(13_000);
    expect(d).toBeLessThan(18_000);
  });

  it("distanciaM de um ponto a ele mesmo é zero", () => {
    expect(distanciaM([-49.4, -20.8], [-49.4, -20.8])).toBe(0);
  });

  it("areaHa de um quadrado de ~1 km de lado é ~100 ha", () => {
    expect(areaHa(quadrado1km)).toBeGreaterThan(99);
    expect(areaHa(quadrado1km)).toBeLessThan(101);
  });

  it("areaHa corrige a escala da longitude pela latitude (cos lat)", () => {
    const norte = areaHa(quadradoEm(-20.4));
    const sul = areaHa(quadradoEm(-21.3));
    expect(Math.abs(norte - sul) / norte).toBeLessThan(0.01);
  });

  it("areaHa não depende do sentido do anel", () => {
    const invertido = [...quadrado1km].reverse();
    expect(areaHa(invertido)).toBeCloseTo(areaHa(quadrado1km), 6);
  });

  it("centroide de um quadrado é o seu centro", () => {
    const c = centroide(quadrado1km);
    expect(c[0]).toBeCloseTo(-49.4 + DLON / 2, 6);
    expect(c[1]).toBeCloseTo(LAT + DLAT / 2, 6);
  });

  it("dentroDoPoligono distingue interior e exterior", () => {
    const c = centroide(quadrado1km);
    expect(dentroDoPoligono(c, quadrado1km)).toBe(true);
    expect(dentroDoPoligono([-49.4 - 0.05, LAT], quadrado1km)).toBe(false);
    expect(dentroDoPoligono([-49.4 + DLON / 2, LAT + 2 * DLAT], quadrado1km)).toBe(false);
  });

  it("distanciaPontoSegmentoM é zero para ponto sobre o segmento", () => {
    const a: Ponto = [-49.4, -20.8];
    const b: Ponto = [-49.3, -20.8];
    expect(distanciaPontoSegmentoM([-49.35, -20.8], a, b)).toBeCloseTo(0, 3);
  });

  it("distanciaPontoSegmentoM mede a perpendicular quando a projeção cai dentro do segmento", () => {
    const a: Ponto = [-49.4, -20.8];
    const b: Ponto = [-49.3, -20.8];
    const d = distanciaPontoSegmentoM([-49.35, -20.8 + DLAT], a, b);
    expect(d).toBeGreaterThan(950);
    expect(d).toBeLessThan(1050);
  });

  it("distanciaPontoSegmentoM usa a extremidade mais próxima quando a projeção cai fora", () => {
    const a: Ponto = [-49.4, -20.8];
    const b: Ponto = [-49.3, -20.8];
    const p: Ponto = [-49.5, -20.8];
    expect(distanciaPontoSegmentoM(p, a, b)).toBeCloseTo(distanciaM(p, a), 0);
  });
});
