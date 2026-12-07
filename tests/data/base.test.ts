import { gzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { UPA_INALCANCAVEL } from "../../src/domain/graph";
import type { Cenario } from "../../src/domain/types";
import { serializarCenario } from "../../src/data/artefato";
import { criarCampoRelevo } from "../../src/data/generators/relevo";
import { montarMunicipios } from "../../src/data/geo/gerarMalha";
import { gerarCenario, montarRedeViaria } from "../../src/data/scenario";

/*
 * O cenário sobre a BASE CONGELADA: é aqui que se verifica que `gerarCenario` de fato corre sobre a
 * rede viária real do OpenStreetMap, e não sobre o traçado sintético que a antecedeu. Os testes de
 * forma da rede (ids, sedes, superfície, declividade) viveram em `rotas.test.ts` enquanto a malha
 * era gerada; com `gerarRotas` removida, eles passam a interrogar `montarRedeViaria`.
 */

const LIMITE_MS = 60_000;

let cenario: Cenario;

beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

describe("cenário sobre a base congelada", () => {
  it("UPAs em ilha do grafo ficam Inalcançáveis, não NaN", () => {
    const ruins = cenario.upas.filter((u) => Number.isNaN(u.tempoSedeMin));
    expect(ruins).toEqual([]);
    const inalc = cenario.upas.filter((u) => u.tempoSedeMin === UPA_INALCANCAVEL);
    // A rede rural real tem componentes desligadas (R-10, R-11): o recorte da regional corta estradas
    // na borda. A causa não foi medida no nível de propriedade — e não é a exclusão da malha urbana:
    // a medição do R-11 mostrou o contrário (sem ela a conectividade MELHOROU, 1,27% -> 0,50% dos
    // nós). Meta: < 2%.
    expect(inalc.length / cenario.upas.length).toBeLessThan(0.02);
  });

  it("o artefato cabe no orçamento de transferência E no de processamento do navegador", async () => {
    const texto = await serializarCenario(cenario);
    const bruto = Buffer.from(texto, "utf8");
    const gz = gzipSync(bruto);
    // Transferência: 5,926 MiB medidos contra o teto de 6 MiB — 1,2% de folga (D-018). Qualquer campo
    // novo por segmento estoura; abrir folga é decisão do H2-B, não desta rodada.
    // Task 7 gastou parte dela de propósito, medido: `origemSuperficie` por trecho = +20.119 B gzip (6.213.812 -> 6.233.931; folga
    // 57.525 B, 0,9%) e +876 KB brutos (28.585.002 -> 29.461.041; teto bruto 29 MiB = 30.408.704).
    expect(gz.byteLength).toBeLessThan(6 * 1024 * 1024);
    /*
     * Tamanho CRU, guardado à parte: a transferência é só metade do custo. O navegador paga o
     * `JSON.parse` do corpo inteiro mais o SHA-256 da verificação completa, numa aba que já carrega o
     * SDK do ArcGIS, e esse custo escala com o BRUTO, não com o comprimido. Medido: 27,279 MiB. Teto
     * de 29 MiB, ou seja, ~6% de folga declarada — mais larga que a do gzip de propósito, porque aqui
     * o que se guarda é a ordem de grandeza (um crescimento silencioso para 40 MB), e não o
     * orçamento de rede. NFR-001 só é medido no navegador na Task 36.
     */
    expect(bruto.byteLength).toBeLessThan(29 * 1024 * 1024);
  }, LIMITE_MS);

  it("toda UPA tem município atribuído", () => {
    const nomes = new Set(cenario.municipios.map((m) => m.nome));
    expect(cenario.upas.every((u) => nomes.has(u.municipio))).toBe(true);
  });
});

describe("montarRedeViaria", () => {
  it("devolve o grafo congelado, sem ressortear nada: duas chamadas dão o mesmo resultado", () => {
    const mun = montarMunicipios();
    const campo = criarCampoRelevo();
    const a = montarRedeViaria(mun, campo);
    const b = montarRedeViaria(mun, campo);
    expect(JSON.stringify(a.segmentos)).toBe(JSON.stringify(b.segmentos));
    expect(JSON.stringify(a.nos)).toBe(JSON.stringify(b.nos));
  }, LIMITE_MS);

  it("os campos são por cenário e a geometria é da base, compartilhada e só de leitura", () => {
    const mun = montarMunicipios();
    const campo = criarCampoRelevo();
    const a = montarRedeViaria(mun, campo);
    const b = montarRedeViaria(mun, campo);
    // Os OBJETOS são novos: é neles que o cenário escreve, e escrever na base memorizada de
    // `carregarViaria()` vazaria de um cenário para o seguinte.
    expect(a.segmentos[0]).not.toBe(b.segmentos[0]);
    expect(a.nos[0]).not.toBe(b.nos[0]);
    a.segmentos[0]!.declividadeMediaPct = -1;
    a.nos[0]!.sedeDe = "não é sede de ninguém";
    expect(b.segmentos[0]!.declividadeMediaPct).not.toBe(-1);
    expect(b.nos[0]!.sedeDe).not.toBe("não é sede de ninguém");
    /*
     * A GEOMETRIA, porém, é a MESMA da base: a polilinha não é copiada (ver a nota em
     * `montarRedeViaria` — copiar 317 mil vértices por geração custaria ~25 MB de heap por cenário
     * para proteger contra uma escrita que nenhum código faz). Este teste existe para que o
     * contrato fique escrito onde quebraria: quem recebe a rede escreve nos CAMPOS, nunca DENTRO
     * da geometria.
     */
    expect(b.segmentos[0]!.paths[0]).toBe(a.segmentos[0]!.paths[0]);
    expect(b.nos[0]!.coord).toBe(a.nos[0]!.coord);
  }, LIMITE_MS);

  it("ids únicos; noA e noB existem e o traçado liga os dois nós", () => {
    const { segmentos, nos } = cenario;
    expect(segmentos[0]!.id).toBe("SEG-0001");
    expect(new Set(segmentos.map((s) => s.id)).size).toBe(segmentos.length);
    expect(new Set(nos.map((n) => n.id)).size).toBe(nos.length);
    const porId = new Map(nos.map((n) => [n.id, n]));
    for (const s of segmentos) {
      const a = porId.get(s.noA)!;
      const b = porId.get(s.noB)!;
      expect(a, s.id).toBeDefined();
      expect(b, s.id).toBeDefined();
      const pts = s.paths[0]!;
      expect(pts[0]).toEqual(a.coord);
      expect(pts.at(-1)).toEqual(b.coord);
    }
  });

  it("as 24 sedes urbanas entram no grafo, uma por município e sem repetir nó", () => {
    const sedes = cenario.nos.filter((n) => n.sedeDe !== undefined);
    expect(sedes).toHaveLength(24);
    expect(new Set(sedes.map((n) => n.sedeDe)).size).toBe(24);
    for (const m of cenario.municipios) expect(sedes.some((n) => n.sedeDe === m.nome), m.nome).toBe(true);
  });

  it("todo segmento cita ao menos um município do recorte e a declividade é finita e não negativa", () => {
    const nomes = new Set(cenario.municipios.map((m) => m.nome));
    for (const s of cenario.segmentos) {
      expect(s.municipios.length, s.id).toBeGreaterThan(0);
      for (const m of s.municipios) expect(nomes.has(m), s.id).toBe(true);
      expect(Number.isFinite(s.declividadeMediaPct), s.id).toBe(true);
      expect(s.declividadeMediaPct, s.id).toBeGreaterThanOrEqual(0);
    }
    // A declividade é amostrada AO LONGO do traçado, e não só nas pontas: num relevo de planalto
    // quase nada sai zero exato. Os 16 trechos que saem (de 28.467) estão inteiros dentro de células
    // planas do DEM — não são o sinal de um campo que não foi consultado.
    const planos = cenario.segmentos.filter((s) => s.declividadeMediaPct === 0).length;
    expect(planos).toBeLessThan(cenario.segmentos.length * 0.001);
  });

  it("a superfície é a OBSERVADA do OSM, não uma proporção imposta", () => {
    // O gerador sintético impunha 15/35/50 por construção. Aqui os números são o que o OSM diz (com
    // a recaída por classe de via da R-8), e só se movem quando a base viária é reconstruída.
    const total = cenario.segmentos.reduce((s, x) => s + x.extensaoKm, 0);
    const prop = { Pavimentada: 0, Cascalho: 0, Terra: 0 };
    for (const s of cenario.segmentos) prop[s.classeSuperficie] += s.extensaoKm / total;
    expect(prop.Pavimentada).toBeCloseTo(0.207, 2);
    expect(prop.Cascalho).toBeCloseTo(0.229, 2);
    expect(prop.Terra).toBeCloseTo(0.564, 2);
  });
});
