import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { SEED_PADRAO } from "../../src/config/app.config";
import { desserializarCenario } from "../../src/data/artefato";
import { gerarCenario } from "../../src/data/scenario";
import { agruparEmCorredores } from "../../src/domain/corredores";
import { construirGrafo } from "../../src/domain/graph";
import { criarSimulador } from "../../src/domain/interdicao";
import { construirObras } from "../../src/domain/obras";
import { contextoDe } from "../../src/domain/scoring";
import { PERFIS } from "../../src/domain/weights";
import { pontuar } from "../../src/state/selectors";
import {
  COLUNAS_CSV_NOS,
  COLUNAS_NOS,
  ID_REGIONAL,
  noParaLinhaCsv,
  LIMITE_ATENDE_POR_CORREDOR,
  montarGrafoRelacoes,
  type ArestaRelacao,
  type GrafoRelacoes,
  type NoRelacao,
} from "../../src/domain/grafoRelacoes";
import type { CenarioServido } from "../../src/domain/types";

// O grafo de navegação da página Relações (D-061): o cenário SIMULADO vira nós e arestas, com as relações que respondem
// às cinco perguntas. As contas são as das páginas que já existem (Obras, Interdição, Clusters, Aptidão), nunca novas.
let cenario: CenarioServido;
let grafo: GrafoRelacoes;
let noPorId: Map<string, NoRelacao>;
const ARTEFATO = "public/data/cenario-padrao.json";
beforeAll(async () => {
  cenario = existsSync(ARTEFATO) ? (await desserializarCenario(readFileSync(ARTEFATO, "utf8"))).cenario : gerarCenario(SEED_PADRAO);
  grafo = montarGrafoRelacoes(cenario);
  noPorId = new Map(grafo.nos.map((n) => [n.id, n]));
}, 300_000);

const saindo = (id: string, tipo?: ArestaRelacao["tipo"]): ArestaRelacao[] =>
  grafo.arestas.filter((a) => a.origem === id && (tipo === undefined || a.tipo === tipo));

describe("integridade", () => {
  it("todo id de aresta aponta para um nó existente", () => {
    const soltas = grafo.arestas.filter((a) => !noPorId.has(a.origem) || !noPorId.has(a.destino));
    expect(soltas.slice(0, 3)).toEqual([]);
  });

  it("ids casam com ^[A-Za-z0-9_-]+$ e são únicos", () => {
    expect(grafo.nos.filter((n) => !/^[A-Za-z0-9_-]+$/.test(n.id)).map((n) => n.id).slice(0, 3)).toEqual([]);
    expect(noPorId.size).toBe(grafo.nos.length);
  });

  it("é determinístico: duas chamadas dão o mesmo resultado", () => {
    const outro = montarGrafoRelacoes(cenario, { incluirIsola: false });
    const semIsola = { nos: grafo.nos, arestas: grafo.arestas.filter((a) => a.tipo !== "ISOLA") };
    expect(outro).toEqual(semIsola);
  }, 120_000);
});

describe("a Regional", () => {
  it("contém todos os municípios, as 8 cadeias, 4 classes de prioridade e 3 de porte", () => {
    const destinos = saindo(ID_REGIONAL, "CONTEM").map((a) => noPorId.get(a.destino)!.tipo);
    const conta = (t: NoRelacao["tipo"]) => destinos.filter((d) => d === t).length;
    expect(conta("Municipio")).toBe(cenario.municipios.length);
    expect(conta("Cadeia")).toBe(8);
    expect(conta("ClassePrioridade")).toBe(4);
    expect(conta("ClasseDePorte")).toBe(3);
  });
});

describe("corredores (Q1, Q2)", () => {
  const obras = () => {
    const corredores = agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos));
    const ctx = contextoDe(cenario.segmentos);
    return construirObras(corredores, pontuar(cenario.segmentos, PERFIS.Equilibrado, ctx), cenario.upas, ctx);
  };

  it("nPropriedades do corredor é obra.nUpas e ATENDE nunca passa de LIMITE_ATENDE_POR_CORREDOR", () => {
    const lista = obras();
    expect(lista.length).toBeGreaterThan(0);
    for (const o of lista.slice(0, 50)) {
      expect(noPorId.get(o.id)?.nPropriedades, o.id).toBe(o.nUpas);
      expect(saindo(o.id, "ATENDE").length, o.id).toBe(Math.min(o.nUpas, LIMITE_ATENDE_POR_CORREDOR));
    }
  });

  it("ESCOA_POR: a soma dos pesos de uma cadeia é o nº de pares (propriedade da cadeia, obra que a atende)", () => {
    const cadeiaDe = new Map(cenario.upas.map((u) => [u.id, u.cadeia]));
    let esperado = 0;
    for (const o of obras()) for (const u of o.upaIds) if (cadeiaDe.get(u) === "leite") esperado++;
    const soma = saindo("CAD-leite", "ESCOA_POR").reduce((s, a) => s + a.peso, 0);
    expect(soma).toBe(esperado);
    expect(saindo("CAD-leite", "ESCOA_POR").every((a) => a.peso > 0)).toBe(true);
  });

  it("ISOLA de um corredor bate com o simulador da Interdição (efeito 'isolada')", () => {
    const comIsola = [...new Set(grafo.arestas.filter((a) => a.tipo === "ISOLA").map((a) => a.origem))];
    expect(comIsola.length).toBeGreaterThan(0);
    const corredores = agruparEmCorredores(cenario.segmentos, construirGrafo(cenario.segmentos, cenario.nos));
    const corredor = corredores.find((c) => c.id === comIsola[0])!;
    const sim = criarSimulador(construirGrafo(cenario.segmentos, cenario.nos), cenario.upas, cenario.segmentos);
    const isoladas = sim.simular(corredor.segIds).afetadas.filter((a) => a.efeito === "isolada").map((a) => a.upaId).sort();
    expect(saindo(corredor.id, "ISOLA").map((a) => a.destino).sort()).toEqual(isoladas);
  });
});

describe("faixas (Q3, Q5) e porte (Q4)", () => {
  it("toda propriedade cai em exatamente uma faixa de tempo do seu município", () => {
    const faixaDe = new Map<string, string[]>();
    for (const a of grafo.arestas) {
      if (a.tipo !== "NA_FAIXA_DE_TEMPO" || !a.origem.startsWith("TMP-")) continue;
      faixaDe.set(a.destino, [...(faixaDe.get(a.destino) ?? []), a.origem]);
    }
    for (const u of cenario.upas) expect(faixaDe.get(u.id)?.length, u.id).toBe(1);
    const inalcancavel = cenario.upas.find((u) => !Number.isFinite(u.tempoSedeMin));
    expect(inalcancavel).toBeDefined();
    expect(faixaDe.get(inalcancavel!.id)![0]).toMatch(/-inalcancavel$/);
  });

  it("Leite e Ovos não têm faixa de altitude; Café tem", () => {
    expect(saindo("CAD-leite", "NA_FAIXA_DE_ALTITUDE")).toEqual([]);
    expect(saindo("CAD-ovos", "NA_FAIXA_DE_ALTITUDE")).toEqual([]);
    expect(saindo("CAD-cafe", "NA_FAIXA_DE_ALTITUDE").length).toBeGreaterThan(0);
  });

  it("toda propriedade tem exatamente um porte", () => {
    const porte = grafo.arestas.filter((a) => a.tipo === "DE_PORTE");
    expect(porte).toHaveLength(cenario.upas.length);
    expect(new Set(porte.map((a) => a.destino)).size).toBe(cenario.upas.length);
  });

  it("a propriedade carrega os atributos da tabela (município, cadeia, porte, faixa de tempo)", () => {
    const u = cenario.upas[0]!;
    const n = noPorId.get(u.id)!;
    expect(n.tipo).toBe("Propriedade");
    expect(n.municipio).toBe(u.municipio);
    expect(n.cadeia).toBe(u.cadeia);
    expect(n.classePorte).not.toBeNull();
    expect(n.faixaTempo).not.toBeNull();
    expect(n.lon).toBeCloseTo(u.centroide[0], 5);
  });
});

describe("colunas do CSV publicado (o analyze do portal engole lon/lat)", () => {
  it("as coordenadas saem como 'leste' e 'norte', e nenhuma coluna se chama lon ou lat", () => {
    expect(COLUNAS_CSV_NOS).toContain("leste");
    expect(COLUNAS_CSV_NOS).toContain("norte");
    expect(COLUNAS_CSV_NOS).not.toContain("lon");
    expect(COLUNAS_CSV_NOS).not.toContain("lat");
    expect(COLUNAS_CSV_NOS).toHaveLength(COLUNAS_NOS.length);
  });

  it("a linha do CSV leva a longitude em 'leste' e a latitude em 'norte'", () => {
    const n = noPorId.get(cenario.upas[0]!.id)!;
    const linha = noParaLinhaCsv(n);
    expect(linha["leste"]).toBe(n.lon);
    expect(linha["norte"]).toBe(n.lat);
    expect(linha["id"]).toBe(n.id);
  });
});
