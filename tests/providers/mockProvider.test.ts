import type Polygon from "@arcgis/core/geometry/Polygon.js";
import { beforeAll, describe, expect, it } from "vitest";
import { construirGrafo } from "../../src/domain/graph";
import { carregarCenario } from "../../src/data/repository";
import { classePorte, contextoPorte, indicePorte } from "../../src/domain/clusters";
import type { Cenario, Ponto, Upa } from "../../src/domain/types";
import { CAMPOS_OBRIGATORIOS, ESQUEMA_CAMPOS } from "../../src/providers/fieldMap";
import { criarCamadaSimulada, fecharEmSentidoHorario } from "../../src/providers/mockProvider";
import { CHAVES_DE_CAMADA } from "../../src/providers/types";

/** Área com sinal (fórmula do cadarço) sobre anel fechado: positiva = anti-horário, negativa = horário. */
const areaComSinal = (anel: readonly (readonly number[])[]): number => {
  let s = 0;
  for (let i = 0; i < anel.length - 1; i++) {
    const [x1, y1] = anel[i]!;
    const [x2, y2] = anel[i + 1]!;
    s += x1! * y2! - x2! * y1!;
  }
  return s / 2;
};

const antiHorarioAberto: Ponto[] = [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3],
];

describe("normalização de anel (R-ANEL)", () => {
  it("a fixture é anti-horária e aberta, como o gerador emite", () => {
    expect(areaComSinal([...antiHorarioAberto, antiHorarioAberto[0]!])).toBeGreaterThan(0);
  });

  it("fecha o anel: último ponto igual ao primeiro", () => {
    const r = fecharEmSentidoHorario(antiHorarioAberto);
    expect(r[r.length - 1]).toEqual(r[0]);
    expect(r).toHaveLength(antiHorarioAberto.length + 1);
  });

  it("orienta no sentido horário", () => {
    expect(areaComSinal(fecharEmSentidoHorario(antiHorarioAberto))).toBeLessThan(0);
  });

  it("preserva o conjunto de vértices e a área absoluta", () => {
    const r = fecharEmSentidoHorario(antiHorarioAberto);
    expect(Math.abs(areaComSinal(r))).toBe(12);
    expect(new Set(r.map((p) => p.join(",")))).toEqual(new Set(antiHorarioAberto.map((p) => p.join(","))));
  });

  it("é idempotente: um anel já fechado e horário não muda", () => {
    const uma = fecharEmSentidoHorario(antiHorarioAberto);
    expect(fecharEmSentidoHorario(uma)).toEqual(uma);
  });

  it("anel horário porém aberto é apenas fechado, sem inverter", () => {
    const horarioAberto = [...antiHorarioAberto].reverse();
    const r = fecharEmSentidoHorario(horarioAberto);
    expect(r.slice(0, -1)).toEqual(horarioAberto);
    expect(areaComSinal(r)).toBeLessThan(0);
  });

  it("anel anti-horário já fechado é invertido sem duplicar o fecho", () => {
    const r = fecharEmSentidoHorario([...antiHorarioAberto, antiHorarioAberto[0]!]);
    expect(r).toHaveLength(antiHorarioAberto.length + 1);
    expect(areaComSinal(r)).toBeLessThan(0);
  });

  it("não altera o anel de entrada", () => {
    const copia = antiHorarioAberto.map((p) => [...p] as Ponto);
    fecharEmSentidoHorario(antiHorarioAberto);
    expect(antiHorarioAberto).toEqual(copia);
  });
});

describe("camadas simuladas construídas com o SDK real", () => {
  let cenario: Cenario;
  beforeAll(() => {
    cenario = carregarCenario(20260928);
  });

  it("as fontes do cenário são de fato anti-horárias e abertas (o teste seguinte não é vacuoso)", () => {
    for (const m of cenario.municipios)
      for (const a of m.rings) {
        expect(a[a.length - 1]).not.toEqual(a[0]);
        expect(areaComSinal([...a, a[0]!])).toBeGreaterThan(0);
      }
  });

  it("os 24 polígonos municipais chegam ao SDK fechados e no sentido horário", async () => {
    const layer = criarCamadaSimulada("municipios", cenario);
    await layer.load();
    const { features } = await layer.queryFeatures({ where: "1=1", returnGeometry: true });
    expect(features).toHaveLength(24);
    for (const f of features) {
      const poligono = f.geometry as Polygon;
      for (const anel of poligono.rings) {
        expect(anel[anel.length - 1]).toEqual(anel[0]);
        expect(poligono.isClockwise(anel)).toBe(true);
        expect(areaComSinal(anel)).toBeLessThan(0);
      }
    }
  });

  it("cada camada tem o tipo de geometria e o número de feições do cenário", async () => {
    const esperado = {
      municipios: ["polygon", cenario.municipios.length],
      upas: ["polygon", cenario.upas.length],
      rotas: ["polyline", cenario.segmentos.length],
      sedes: ["point", cenario.municipios.length],
      lupa: ["point", cenario.upas.length],
    } as const;
    for (const key of CHAVES_DE_CAMADA) {
      const layer = criarCamadaSimulada(key, cenario);
      await layer.load();
      const n = await layer.queryFeatureCount({ where: "1=1" });
      expect([key, layer.geometryType, n]).toEqual([key, ...esperado[key]]);
    }
  }, 120_000);

  it("os campos da camada incluem todos os obrigatórios e o campo de objectId", async () => {
    for (const key of CHAVES_DE_CAMADA) {
      const layer = criarCamadaSimulada(key, cenario);
      await layer.load();
      const nomes = layer.fields.map((f) => f.name);
      for (const c of CAMPOS_OBRIGATORIOS[key]) expect(nomes).toContain(c);
      expect(nomes).toContain(layer.objectIdField);
    }
  }, 120_000);

  it("rotas: o valor em reais vai para producaoValorRS, vindo do segmento", async () => {
    const layer = criarCamadaSimulada("rotas", cenario);
    await layer.load();
    const seg = cenario.segmentos.find((s) => s.producaoValorRS > 0)!;
    const { features } = await layer.queryFeatures({ where: `id = '${seg.id}'`, outFields: ["*"] });
    expect(features).toHaveLength(1);
    expect(features[0]!.attributes.producaoValorRS).toBe(seg.producaoValorRS);
    expect("producaoTAno" in features[0]!.attributes).toBe(false);
  });

  it("upas: toneladas e reais ficam em campos distintos, com os valores do domínio", async () => {
    const layer = criarCamadaSimulada("upas", cenario);
    await layer.load();
    const upa = cenario.upas[0]!;
    const { features } = await layer.queryFeatures({ where: `id = '${upa.id}'`, outFields: ["*"] });
    expect(features[0]!.attributes.producaoTAno).toBe(upa.producaoTAno);
    expect(features[0]!.attributes.valorProducaoRS).toBe(upa.valorProducaoRS);
  });

  it("todas as rotas do cenário são emitidas, sem descarte", async () => {
    const layer = criarCamadaSimulada("rotas", cenario);
    await layer.load();
    const { features } = await layer.queryFeatures({ where: "1=1", outFields: ["id"], num: cenario.segmentos.length });
    expect(features.map((f) => f.attributes.id as string).sort()).toEqual(cenario.segmentos.map((s) => s.id).sort());
  });

  it("tempoSedeMin infinito (UPA inalcançável) vira nulo, não Infinity", async () => {
    // A seed padrão não tem UPA inalcançável: o cenário é adulterado de propósito para exercitar o caso.
    const alvo = cenario.upas[0]!;
    const adulterado: Cenario = { ...cenario, upas: [{ ...alvo, tempoSedeMin: Number.POSITIVE_INFINITY }, ...cenario.upas.slice(1)] };
    const layer = criarCamadaSimulada("upas", adulterado);
    await layer.load();
    const { features } = await layer.queryFeatures({ where: `id = '${alvo.id}'`, outFields: ["tempoSedeMin"] });
    expect(features[0]!.attributes.tempoSedeMin).toBeNull();
  });

  it("os anéis dos polígonos de UPA também são fechados e horários", async () => {
    const layer = criarCamadaSimulada("upas", cenario);
    await layer.load();
    expect(layer.source.length).toBe(cenario.upas.length);
    for (const g of layer.source) {
      const p = g.geometry as Polygon;
      for (const anel of p.rings) {
        const ini = anel[0]!;
        const fim = anel[anel.length - 1]!;
        if (ini[0] !== fim[0] || ini[1] !== fim[1] || !p.isClockwise(anel))
          throw new Error(`UPA com anel aberto ou anti-horário: ${String(g.attributes.id)}`);
      }
    }
  });

  it("todo campo do esquema sobrevive ao SDK igual ao valor de domínio (nulo se não finito), em todas as feições", async () => {
    // Guarda sistemática da classe de defeito do `nUpasServico` (integer com valor fracionário).
    type Registro = Record<string, unknown>;
    const registros: Record<(typeof CHAVES_DE_CAMADA)[number], { chave: string; itens: Registro[] }> = {
      municipios: { chave: "codIbge", itens: cenario.municipios as unknown as Registro[] },
      sedes: { chave: "codIbge", itens: cenario.municipios as unknown as Registro[] },
      upas: { chave: "id", itens: cenario.upas as unknown as Registro[] },
      rotas: { chave: "id", itens: cenario.segmentos as unknown as Registro[] },
      lupa: { chave: "id", itens: cenario.upas as unknown as Registro[] },
    };
    const contextoDoPorte = contextoPorte(cenario.upas);
    for (const key of CHAVES_DE_CAMADA) {
      const { chave, itens } = registros[key];
      const layer = criarCamadaSimulada(key, cenario);
      await layer.load();
      const { features } = await layer.queryFeatures({ where: "1=1", outFields: ["*"], num: itens.length });
      expect(features, key).toHaveLength(itens.length);
      const porChave = new Map(features.map((f) => [f.attributes[chave] as string, f.attributes as Registro]));
      for (const item of itens) {
        const attr = porChave.get(item[chave] as string)!;
        for (const campo of ESQUEMA_CAMPOS[key]) {
          if (campo.nome === "viaId") continue; // sem par no domínio; testado à parte
          if (key === "rotas" && (campo.nome === "score" || campo.nome === "classe")) continue; // derivados dos pesos; ver tests/map/sincronia.test.ts
          let esperado = item[campo.nome];
          if (key === "upas" && campo.nome === "classePorte") esperado = classePorte(indicePorte(item as unknown as Upa, contextoDoPorte)); // derivado no provider
          if (Array.isArray(esperado)) esperado = esperado.join("; ");
          if (typeof esperado === "number" && !Number.isFinite(esperado)) esperado = null;
          if (campo.tipo === "integer" && esperado !== null && !Number.isInteger(esperado))
            throw new Error(`${key}.${campo.nome} não é inteiro na origem: ${String(esperado)}`);
          if (attr[campo.nome] !== esperado)
            throw new Error(`${key}.${campo.nome} de ${String(item[chave])}: ${String(attr[campo.nome])} != ${String(esperado)}`);
        }
      }
    }
  }, 120000);

  it("rotas carregam a identidade da via: paralelas compartilham viaId, alinhado ao grupo do grafo", async () => {
    const layer = criarCamadaSimulada("rotas", cenario);
    await layer.load();
    const { features } = await layer.queryFeatures({ where: "1=1", outFields: ["id", "viaId"], num: cenario.segmentos.length });
    const via = new Map(features.map((f) => [f.attributes.id as string, f.attributes.viaId as string]));
    const grafo = construirGrafo(cenario.segmentos, cenario.nos);
    expect(grafo.nParalelos).toBeGreaterThan(0);
    const porGrupo = new Map<number, Set<string>>();
    cenario.segmentos.forEach((s, i) => {
      const g = grafo.grupo[i]!;
      porGrupo.set(g, (porGrupo.get(g) ?? new Set()).add(via.get(s.id)!));
    });
    for (const ids of porGrupo.values()) expect(ids.size).toBe(1);
    expect(new Set(via.values()).size).toBe(porGrupo.size);
    expect(new Set(via.values()).size).toBe(cenario.segmentos.length - grafo.nParalelos);
  });
});
