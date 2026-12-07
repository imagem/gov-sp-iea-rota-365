import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { areaHa, dentroDoPoligono, distanciaM } from "../../src/domain/geometry";
import { classeFundiaria } from "../../src/domain/fundiario";
import { criarRng } from "../../src/domain/rng";
import type { CampoRelevo, Municipio, Ponto, UpaBase } from "../../src/domain/types";
import { CADEIAS, gerarUpas, pisoUpasPorCadeia } from "../../src/data/generators/upas";
import { criarCampoRelevo } from "../../src/data/generators/relevo";
import { aneisDoImovel, cabecalhoImoveis, carregarImoveis } from "../../src/data/geo/base";
import { montarMunicipios } from "../../src/data/geo/gerarMalha";

function correlacao(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

/** Raiz da distância quadrática média dos centroides ao seu centro, em metros. */
function dispersaoM(pontos: Ponto[]): number {
  const centro: Ponto = [
    pontos.reduce((s, p) => s + p[0], 0) / pontos.length,
    pontos.reduce((s, p) => s + p[1], 0) / pontos.length,
  ];
  return Math.sqrt(pontos.reduce((s, p) => s + distanciaM(p, centro) ** 2, 0) / pontos.length);
}

let municipios: Municipio[];
let upas: UpaBase[];
let campoUsado: CampoRelevo;

beforeAll(() => {
  const rng = criarRng(SEED_PADRAO);
  municipios = montarMunicipios();
  campoUsado = criarCampoRelevo();
  upas = gerarUpas(municipios, campoUsado, rng);
});

describe("gerarUpas sobre os imóveis reais do CAR (D-062)", () => {
  it("há uma UPA por imóvel publicado, e os 24 municípios têm propriedades", () => {
    expect(upas).toHaveLength(carregarImoveis().length);
    expect(upas).toHaveLength(cabecalhoImoveis().contagens.publicados);
    expect(new Set(upas.map((u) => u.municipio)).size).toBe(24);
  });

  it("os ids são únicos e sequenciais no formato UPA-00001, e o código do CAR também é único", () => {
    expect(upas[0]!.id).toBe("UPA-00001");
    expect(upas.at(-1)!.id).toBe(`UPA-${String(upas.length).padStart(5, "0")}`);
    expect(new Set(upas.map((u) => u.id)).size).toBe(upas.length);
    expect(new Set(upas.map((u) => u.codCar)).size).toBe(upas.length);
    for (const u of upas.slice(0, 200)) expect(u.codCar).toMatch(/^SP-\d{7}-[0-9A-F]{32}$/);
  });

  it("cada UPA reencontra sua geometria real pelo código do CAR", () => {
    for (const u of upas.filter((_, i) => i % 40 === 0)) {
      const aneis = aneisDoImovel(u.codCar);
      expect(aneis, u.id).toBeDefined();
      expect(aneis![0]!.length).toBeGreaterThanOrEqual(4);
      const [primeiro, ultimo] = [aneis![0]![0]!, aneis![0]!.at(-1)!];
      expect(ultimo, `${u.id}: anel fechado`).toEqual(primeiro);
    }
    expect(aneisDoImovel("SP-0000000-INEXISTENTE")).toBeUndefined();
  });

  it("quase todos os centroides caem dentro do município da própria UPA", () => {
    // Os limites do IBGE congelados são simplificados e o CAR é autodeclarado: um imóvel de divisa pode cair do lado de fora.
    const porNome = new Map(municipios.map((m) => [m.nome, m]));
    const dentro = upas.filter((u) => dentroDoPoligono(u.centroide, porNome.get(u.municipio)!.rings[0]!)).length;
    expect(dentro / upas.length).toBeGreaterThan(0.97);
  });

  it("a área é a declarada no CAR e acompanha a área da geometria", () => {
    const erros = upas
      .filter((u) => u.areaTotalHa >= 1)
      .filter((_, i) => i % 7 === 0)
      .map((u) => Math.abs(areaHa(aneisDoImovel(u.codCar)![0]!) - u.areaTotalHa) / u.areaTotalHa)
      .sort((a, b) => a - b);
    expect(erros[Math.floor(erros.length / 2)]!).toBeLessThan(0.02);
  });

  it("a classe fundiária vem do módulo fiscal real (Lei 8.629/1993)", () => {
    for (const u of upas) {
      expect(u.moduloFiscal, u.id).toBeGreaterThanOrEqual(0); // o CAR traz 0 em imóveis de área minúscula
      expect(Number.isFinite(u.moduloFiscal), u.id).toBe(true);
      expect(u.classeFundiaria, u.id).toBe(classeFundiaria(u.moduloFiscal));
    }
    expect(new Set(upas.map((u) => u.classeFundiaria)).size).toBe(4);
  });

  it("a sobreposição é medida e declarada, em porcentagem", () => {
    for (const u of upas) {
      expect(u.sobreposicaoPct).toBeGreaterThanOrEqual(0);
      expect(u.sobreposicaoPct).toBeLessThanOrEqual(100);
    }
    // O CAR é autodeclarado: a sobreposição parcial existe e NÃO é escondida; só as duplicatas quase totais saíram.
    expect(upas.filter((u) => u.sobreposicaoPct > 20).length).toBeGreaterThan(0);
  });

  it("a maior parte das propriedades tem de 1 a 100 ha, com cauda longa", () => {
    const areas = upas.map((u) => u.areaTotalHa).sort((a, b) => a - b);
    const mediana = areas[Math.floor(areas.length / 2)]!;
    const media = areas.reduce((s, a) => s + a, 0) / areas.length;
    expect(upas.filter((u) => u.areaTotalHa >= 1 && u.areaTotalHa <= 100).length / upas.length).toBeGreaterThan(0.6);
    expect(media).toBeGreaterThan(mediana);
    expect(areas.at(-1)!).toBeGreaterThan(1000);
  });

  it("a soma das áreas cobre de 70% a 100% do território municipal", () => {
    // 88% medidos: os imóveis rurais ocupam a regional, exceto cidades, estradas e água. Acima de 100% seria duplicação.
    const razao = upas.reduce((s, u) => s + u.areaTotalHa, 0) / municipios.reduce((s, m) => s + m.areaKm2 * 100, 0);
    expect(razao).toBeGreaterThan(0.7);
    expect(razao).toBeLessThan(1);
  });

  it("areaProducaoHa nunca excede areaTotalHa", () => {
    for (const u of upas) {
      expect(u.areaProducaoHa).toBeGreaterThan(0);
      expect(u.areaProducaoHa).toBeLessThanOrEqual(u.areaTotalHa);
    }
  });

  it("a produção correlaciona com a área em cada cadeia, não é ruído", () => {
    for (const c of CADEIAS) {
      const da = upas.filter((u) => u.cadeia === c);
      expect(correlacao(da.map((u) => u.areaProducaoHa), da.map((u) => u.producaoTAno)), c).toBeGreaterThan(0.9);
    }
  });

  it("a correlação agrupada é positiva mas estruturalmente baixa", () => {
    // Os rendimentos por hectare variam ~200 vezes entre cadeias (cana 80 t/ha, corte 0,3 t/ha),
    // então misturar toneladas de produtos distintos dilui a correlação. Só se fixa um piso.
    expect(correlacao(upas.map((u) => u.areaProducaoHa), upas.map((u) => u.producaoTAno))).toBeGreaterThan(0.3);
  });

  it("o valor da produção é comparável entre cadeias: máx/mín do valor por hectare abaixo de 40", () => {
    // Base do fator F2 do score. O limite guarda contra mistura de unidades, não contra a dispersão econômica real.
    const medianas = CADEIAS.map((c) => {
      const v = upas
        .filter((u) => u.cadeia === c)
        .map((u) => u.valorProducaoRS / u.areaProducaoHa)
        .sort((a, b) => a - b);
      return v[Math.floor(v.length / 2)]!;
    });
    expect(Math.max(...medianas) / Math.min(...medianas)).toBeLessThan(40);
  });

  it("o valor da produção acompanha a área de produção", () => {
    expect(correlacao(upas.map((u) => u.areaProducaoHa), upas.map((u) => u.valorProducaoRS))).toBeGreaterThan(0.6);
  });

  it("o número de equipamentos cresce com a área, com dispersão", () => {
    expect(correlacao(upas.map((u) => Math.log(u.areaTotalHa)), upas.map((u) => u.nEquipamentos))).toBeGreaterThan(0.4);
    const pequenas = upas.filter((u) => u.areaTotalHa < 10).map((u) => u.nEquipamentos);
    const grandes = upas.filter((u) => u.areaTotalHa > 200).map((u) => u.nEquipamentos);
    const media = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    expect(media(grandes)).toBeGreaterThan(2 * media(pequenas));
    expect(new Set(upas.filter((u) => u.areaTotalHa > 15 && u.areaTotalHa < 25).map((u) => u.nEquipamentos)).size).toBeGreaterThan(3);
  });

  it("as cadeias têm assinatura espacial, não distribuição uniforme", () => {
    /*
     * A asserção vale para as cadeias cujo tamanho SAI DO MODELO, não para as que só existem no tamanho que têm por causa
     * do piso de demonstrabilidade (3,3% do total, D-009), que as completa sorteando UPAs por toda a regional. O que se
     * garante das que ficaram no piso está no teste do piso, abaixo: a contagem.
     */
    const piso = pisoUpasPorCadeia(upas.length);
    const global = dispersaoM(upas.map((u) => u.centroide));
    const modeladas = CADEIAS.filter((c) => upas.filter((u) => u.cadeia === c).length > piso);
    expect(modeladas.length).toBeGreaterThanOrEqual(6);
    for (const c of modeladas) {
      const d = dispersaoM(upas.filter((u) => u.cadeia === c).map((u) => u.centroide));
      expect(d, c).toBeLessThan(global);
    }
    expect(CADEIAS.filter((c) => !modeladas.includes(c)).length).toBeLessThanOrEqual(2);
  });

  it("a cadeia predominante varia entre os municípios", () => {
    const dominantes = new Set<string>();
    for (const m of municipios) {
      const contagem = new Map<string, number>();
      for (const u of upas) if (u.municipio === m.nome) contagem.set(u.cadeia, (contagem.get(u.cadeia) ?? 0) + 1);
      dominantes.add([...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]);
    }
    expect(dominantes.size).toBeGreaterThanOrEqual(3);
  });

  it("cada cadeia tem ao menos 3,3% das UPAs (piso de demonstrabilidade, não fidelidade)", () => {
    const piso = pisoUpasPorCadeia(upas.length);
    expect(piso).toBe(Math.round(0.033 * upas.length));
    for (const c of CADEIAS) {
      expect(upas.filter((u) => u.cadeia === c).length, c).toBeGreaterThanOrEqual(piso);
    }
  });

  it("o piso respeita a preferência por porte: hortaliças, mesmo completada, segue com propriedades pequenas", () => {
    const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
    const hortalicas = upas.filter((u) => u.cadeia === "hortalicas").map((u) => u.areaTotalHa);
    expect(hortalicas.length).toBeGreaterThanOrEqual(pisoUpasPorCadeia(upas.length));
    expect(mediana(hortalicas)).toBeLessThan(0.8 * mediana(upas.map((u) => u.areaTotalHa)));
    // Uma horticultura de centenas de hectares não existe: o piso não transfere propriedade acima do teto da cadeia (250 ha).
    expect(Math.max(...hortalicas)).toBeLessThanOrEqual(250);
  });

  it("as 8 cadeias estão todas representadas", () => {
    expect(new Set(upas.map((u) => u.cadeia)).size).toBe(8);
    expect(CADEIAS).toHaveLength(8);
  });

  it("altitude e declividade vêm do campo de relevo, gravadas com a precisão declarada", () => {
    const arred = (v: number, c: number) => Math.round(v * 10 ** c) / 10 ** c;
    for (const u of upas.filter((_, i) => i % 50 === 0)) {
      const e = campoUsado.estatisticasDe(aneisDoImovel(u.codCar)![0]!);
      expect(u.altitudeMediaM).toBe(arred(e.media, 1));
      expect(u.declividadeMediaPct).toBe(arred(e.declividade, 2));
      expect(u.altitudeMinM).toBeLessThanOrEqual(u.altitudeMediaM);
      expect(u.altitudeMediaM).toBeLessThanOrEqual(u.altitudeMaxM);
      expect(u.altitudeMinM).toBeGreaterThanOrEqual(350);
      expect(u.altitudeMaxM).toBeLessThanOrEqual(700);
      expect(u.declividadeMediaPct).toBeGreaterThanOrEqual(0);
    }
  });

  it("distCursoDaguaM é positiva e tem vintage LUPA", () => {
    for (const u of upas) {
      expect(u.distCursoDaguaM).toBeGreaterThan(0);
      expect(u.vintageProducao).toBe("LUPA 2016/17");
    }
  });

  it("é determinística", () => {
    const rng = criarRng(SEED_PADRAO);
    expect(gerarUpas(montarMunicipios(), criarCampoRelevo(), rng)).toEqual(upas);
  });
});

describe("classeFundiaria (Lei 8.629/1993)", () => {
  it("separa nas fronteiras de 1, 4 e 15 módulos fiscais", () => {
    expect(classeFundiaria(0.99)).toBe("Minifúndio");
    expect(classeFundiaria(1)).toBe("Pequena propriedade");
    expect(classeFundiaria(4)).toBe("Pequena propriedade");
    expect(classeFundiaria(4.01)).toBe("Média propriedade");
    expect(classeFundiaria(15)).toBe("Média propriedade");
    expect(classeFundiaria(15.01)).toBe("Grande propriedade");
  });

  it("módulo fiscal ausente ou inválido cai no menor porte, sem lançar", () => {
    expect(classeFundiaria(Number.NaN)).toBe("Minifúndio");
    expect(classeFundiaria(0)).toBe("Minifúndio");
  });
});
