/*
 * O recorte da malha viária pela regional, e sobretudo O SENTIDO DOS ANÉIS.
 *
 * Este arquivo existe por causa de um defeito que não dá erro. O GeoJSON do IBGE traz o anel externo
 * ANTI-HORÁRIO (regra da mão direita); o ArcGIS usa a convenção contrária, e lê anel anti-horário como
 * BURACO. Passados como vinham, os 24 municípios viraram 24 buracos num polígono de área zero: o
 * `FeatureFilter` não casava com nenhum trecho, a malha viária inteira sumia do mapa — e nada no console
 * reclamava, porque um filtro que não casa com nada não é um erro, é zero feição.
 *
 * Os testes são todos sobre a GEOMETRIA, sem SDK de vista: `poligonoDaRegional` é a única parte que decide
 * o resultado, e é pura.
 */
import { describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import type { Municipio, Ponto } from "../../src/domain/types";
import { poligonoDaRegional } from "../../src/map/recorteRegional";

const cenario = gerarCenario(SEED_PADRAO);
const municipios: readonly Municipio[] = cenario.municipios;

/** Área com sinal: positiva = anti-horário, negativa = horário. Só o sinal importa. */
const areaComSinal = (anel: readonly (readonly number[])[]): number => {
  let a = 0;
  for (let i = 0; i < anel.length - 1; i++) {
    const p = anel[i]!;
    const q = anel[i + 1]!;
    a += p[0]! * q[1]! - q[0]! * p[1]!;
  }
  return a / 2;
};

/** Ponto em polígono por paridade de cruzamentos, sobre um anel. */
function dentroDoAnel(p: Ponto, anel: readonly (readonly number[])[]): boolean {
  let dentro = false;
  for (let i = 0, j = anel.length - 2; i < anel.length - 1; j = i++) {
    const [xi, yi] = [anel[i]![0]!, anel[i]![1]!];
    const [xj, yj] = [anel[j]![0]!, anel[j]![1]!];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

describe("poligonoDaRegional: o contorno que recorta a malha viária", () => {
  it("a pré-condição que motivou tudo: os anéis chegam com sentido MISTO", () => {
    // No GeoJSON cru do IBGE os 24 anéis externos são todos anti-horários (regra da mão direita). O que
    // chega aqui, porém, passou por `montarMunicipios`, e sai MISTO — parte horária, parte não. Isso é pior
    // que vir tudo invertido: não há um "basta inverter todos", e qualquer anel anti-horário que escape
    // vira buraco. É o que obriga `poligonoDaRegional` a NORMALIZAR anel por anel, em vez de reverter em
    // bloco. Se um dia a fonte passar a entregar tudo horário, este teste cai — e é bom que caia: alguém
    // precisa saber disso antes de concluir que a normalização virou código morto.
    const sentidos = municipios.flatMap((m) => m.rings.map((r) => Math.sign(areaComSinal(r))));
    expect(sentidos.length).toBeGreaterThanOrEqual(24);
    expect(new Set(sentidos), "a fonte deixou de ser mista; reveja a normalização").toEqual(new Set([1, -1]));
  });

  it("TODO anel sai horário: nenhum vira buraco no ArcGIS", () => {
    const rings = poligonoDaRegional(municipios).rings;
    expect(rings.length).toBeGreaterThan(0);
    for (const [i, anel] of rings.entries()) {
      expect(Math.sign(areaComSinal(anel)), `anel ${i} saiu anti-horário (vira buraco)`).toBe(-1);
    }
  });

  it("o contorno tem área de verdade: a sede de cada município cai dentro de algum anel", () => {
    // É esta a asserção que teria pego o defeito. Com os anéis invertidos o polígono não contém nada,
    // e o filtro esconde a malha inteira sem dizer uma palavra.
    const rings = poligonoDaRegional(municipios).rings;
    for (const m of municipios) {
      const dentro = rings.some((anel) => dentroDoAnel(m.sedeCoord, anel));
      expect(dentro, `a sede de ${m.nome} ficou fora do contorno da regional`).toBe(true);
    }
  });

  it("um ponto bem fora da regional fica fora do contorno", () => {
    // Guarda contra o oposto: um contorno "que contém tudo" recortaria nada e o defeito passaria batido.
    const rings = poligonoDaRegional(municipios).rings;
    const longe: Ponto = [-43.2, -22.9]; // Rio de Janeiro, ~700 km a leste
    expect(rings.some((anel) => dentroDoAnel(longe, anel))).toBe(false);
  });

  it("preserva o número de anéis e os vértices de cada um (reorienta, não simplifica)", () => {
    const esperados = municipios.flatMap((m) => m.rings.map((r) => r.length));
    expect(poligonoDaRegional(municipios).rings.map((r) => r.length)).toEqual(esperados);
  });

  it("sem municípios não há contorno a aplicar", () => {
    expect(poligonoDaRegional([]).rings).toEqual([]);
  });
});
