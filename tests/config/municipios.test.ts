import { describe, expect, it } from "vitest";
import {
  FAIXAS_ACESSO_MIN,
  LIMIAR_DIST_ROTA_M_PADRAO,
  SEED_PADRAO,
  VELOCIDADE_KMH,
} from "../../src/config/app.config";
import { MUNICIPIOS } from "../../src/config/municipios";
import { CLASSES_PRIORIDADE } from "../../src/config/theme";
import { montarMunicipios, municipioDe } from "../../src/data/geo/gerarMalha";
import { dentroDoPoligono, distanciaM } from "../../src/domain/geometry";

describe("municípios da CATI-SJRP", () => {
  it("contém exatamente os 24 municípios da CATI-SJRP", () => {
    expect(MUNICIPIOS).toHaveLength(24);
    expect(MUNICIPIOS.map((m) => m.nome)).toEqual([
      "Adolfo", "Bady Bassitt", "Bálsamo", "Cedral", "Guapiaçu", "Icém",
      "Ipiguá", "Jaci", "José Bonifácio", "Mendonça", "Mirassol",
      "Mirassolândia", "Monte Aprazível", "Neves Paulista", "Nipoã",
      "Nova Aliança", "Nova Granada", "Onda Verde", "Palestina", "Poloni",
      "Potirendaba", "São José do Rio Preto", "Tanabi", "Ubarana",
    ]);
  });

  it("toda sede cai dentro do envelope da regional", () => {
    // regional de SJRP: lon em [-50.0, -49.0], lat em [-21.4, -20.2]
    for (const m of MUNICIPIOS) {
      expect(m.sede[0]).toBeGreaterThan(-50.0);
      expect(m.sede[0]).toBeLessThan(-49.0);
      expect(m.sede[1]).toBeGreaterThan(-21.4);
      expect(m.sede[1]).toBeLessThan(-20.2);
    }
  });
});

describe("sedes urbanas reais do BC250", () => {
  // Afirmado diretamente sobre a geometria, e não via `municipioDe`: aquela função recai no centroide
  // mais próximo quando o ponto não cai em polígono nenhum, então uma sede FORA de todos os 24 limites
  // ainda passaria contanto que o centroide do próprio município fosse o mais perto. É exatamente o
  // defeito que este teste precisa pegar — uma sede casada com o nome errado.
  it("toda sede real cai dentro do limite oficial do próprio município", () => {
    for (const m of montarMunicipios()) {
      expect(m.rings.some((anel) => dentroDoPoligono(m.sedeCoord, anel)), m.nome).toBe(true);
    }
  });

  // E, dado que está dentro do próprio limite, a atribuição com os 24 concorrendo tem de bater.
  it("nenhuma sede real é atribuída ao município vizinho quando os 24 concorrem", () => {
    const todos = montarMunicipios();
    for (const m of todos) {
      expect(municipioDe(m.sedeCoord, todos)).toBe(m.nome);
    }
  });

  it("as sedes reais diferem das aproximadas, mas não mais que 5 km", () => {
    const cfg = new Map(MUNICIPIOS.map((m) => [m.codIbge, m.sede]));
    for (const m of montarMunicipios()) {
      const aproximada = cfg.get(m.codIbge);
      expect(aproximada).toBeDefined();
      // Longe demais seria casamento errado de nome; idêntica seria o config vazando como fonte.
      expect(distanciaM(m.sedeCoord, aproximada!)).toBeLessThan(5000);
    }
    expect(montarMunicipios().some((m) => distanciaM(m.sedeCoord, cfg.get(m.codIbge)!) > 100)).toBe(true);
  });
});

describe("configuração base", () => {
  it("fixa a seed padrão do cenário", () => {
    expect(SEED_PADRAO).toBe(20260928);
  });

  it("fixa as velocidades por classe de superfície (§3.7)", () => {
    expect(VELOCIDADE_KMH).toEqual({ Pavimentada: 60, Cascalho: 40, Terra: 25 });
  });

  it("fixa as faixas de acesso e o limiar de distância à rota", () => {
    expect(FAIXAS_ACESSO_MIN).toEqual([15, 30, 45, 60]);
    expect(LIMIAR_DIST_ROTA_M_PADRAO).toBe(1000);
  });

  it("as classes de prioridade seguem os cortes de FR-009, da mais alta para a mais baixa", () => {
    expect(CLASSES_PRIORIDADE.map((c) => [c.nome, c.min])).toEqual([
      ["Crítica", 80], ["Alta", 60], ["Média", 40], ["Baixa", 0],
    ]);
    for (const c of CLASSES_PRIORIDADE) expect(c.cor).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
