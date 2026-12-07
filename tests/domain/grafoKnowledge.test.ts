import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { SEED_PADRAO } from "../../src/config/app.config";
import { desserializarCenario } from "../../src/data/artefato";
import { gerarCenario } from "../../src/data/scenario";
import { PADRAO_POR_TIPO } from "../../src/ui/panels/ClustersPanel";
import { MODELO, PADRAO_DE_CLUSTER, csvDeLinhas, montarGrafoKnowledge, type GrafoKnowledge } from "../../src/domain/grafoKnowledge";
import type { CenarioServido } from "../../src/domain/types";

// Etapa 2 do plano de Knowledge (2026-11-24): o cenário SIMULADO vira tabelas de entidades e de relações, prontas para
// o knowledge graph. Nenhum dado real entra aqui.
let cenario: CenarioServido;
let grafo: GrafoKnowledge;
// O artefato de build traz o mesmo cenário já calculado (segundos em vez de minutos); sem ele, gera-se na hora.
const ARTEFATO = "public/data/cenario-padrao.json";
beforeAll(async () => {
  cenario = existsSync(ARTEFATO) ? (await desserializarCenario(readFileSync(ARTEFATO, "utf8"))).cenario : gerarCenario(SEED_PADRAO);
  grafo = montarGrafoKnowledge(cenario);
}, 300_000);

describe("entidades", () => {
  it("uma linha por município, propriedade, trecho e entroncamento do cenário", () => {
    expect(grafo.entidades.Municipio).toHaveLength(cenario.municipios.length);
    expect(grafo.entidades.Propriedade).toHaveLength(cenario.upas.length);
    expect(grafo.entidades.Trecho).toHaveLength(cenario.segmentos.length);
    expect(grafo.entidades.Entroncamento).toHaveLength(cenario.nos.length);
    expect(grafo.entidades.Cadeia).toHaveLength(8);
  });
  it("uma sede por município, ligada ao entroncamento da sede", () => {
    expect(grafo.entidades.Sede).toHaveLength(cenario.municipios.length);
    expect(grafo.relacoes.NO_ENTRONCAMENTO).toHaveLength(cenario.municipios.length);
  });
  it("ids únicos dentro de cada tipo", () => {
    for (const [tipo, linhas] of Object.entries(grafo.entidades)) {
      expect(new Set(linhas.map((l) => l["id"])).size, tipo).toBe(linhas.length);
    }
  });
  it("só traz as colunas que o modelo declara, na ordem do modelo", () => {
    for (const [tipo, linhas] of Object.entries(grafo.entidades)) {
      const colunas = ["id", ...MODELO.entidades[tipo as keyof typeof MODELO.entidades].propriedades.map((p) => p.nome)];
      expect(Object.keys(linhas[0]!), tipo).toEqual(colunas);
    }
  });
  it("propriedade inalcançável tem tempo vazio (null), nunca 'Infinity'", () => {
    const sem = cenario.upas.filter((u) => !Number.isFinite(u.tempoSedeMin));
    expect(sem.length).toBeGreaterThan(0);
    const linhas = grafo.entidades.Propriedade.filter((l) => l["tempoSedeMin"] === null);
    expect(linhas).toHaveLength(sem.length);
    expect(csvDeLinhas(["id", "tempoSedeMin"], linhas)).not.toMatch(/Infinity/);
  });
  it("todo trecho carrega a geometria em WKT, e toda propriedade, longitude e latitude", () => {
    expect(String(grafo.entidades.Trecho[0]!["wkt"])).toMatch(/^MULTILINESTRING \(\(/);
    const p = grafo.entidades.Propriedade[0]!;
    expect(typeof p["lon"]).toBe("number");
    expect(typeof p["lat"]).toBe("number");
  });
});

describe("relações", () => {
  const ids = (tipo: keyof GrafoKnowledge["entidades"]) => new Set(grafo.entidades[tipo].map((l) => l["id"]));
  it("toda relação aponta para entidades que existem, dos tipos que o modelo declara", () => {
    for (const [nome, linhas] of Object.entries(grafo.relacoes)) {
      const def = MODELO.relacoes[nome as keyof typeof MODELO.relacoes];
      const o = ids(def.origem);
      const d = ids(def.destino);
      for (const l of linhas) {
        expect(o.has(l["origem"] as string), `${nome}: origem ${String(l["origem"])}`).toBe(true);
        expect(d.has(l["destino"] as string), `${nome}: destino ${String(l["destino"])}`).toBe(true);
      }
    }
  });
  it("cada propriedade está em um município, produz uma cadeia e acessa por um entroncamento", () => {
    for (const nome of ["EM_MUNICIPIO", "PRODUZ", "ACESSA_POR"] as const) expect(grafo.relacoes[nome], nome).toHaveLength(cenario.upas.length);
  });
  it("cada trecho começa e termina em um entroncamento", () => {
    expect(grafo.relacoes.COMECA_EM).toHaveLength(cenario.segmentos.length);
    expect(grafo.relacoes.TERMINA_EM).toHaveLength(cenario.segmentos.length);
  });
  it("USA_TRECHO reproduz exatamente as propriedades atendidas de cada trecho", () => {
    const esperado = cenario.segmentos.reduce((n, s) => n + s.upasAtendidas.length, 0);
    expect(grafo.relacoes.USA_TRECHO).toHaveLength(esperado);
    const sem = montarGrafoKnowledge(cenario, { incluirUso: false });
    expect(sem.relacoes.USA_TRECHO).toHaveLength(0);
  });
  it("DEPENDE_SO_DE só liga a propriedade a um trecho que ela usa, e existe pelo menos uma", () => {
    const usa = new Map(cenario.segmentos.map((s) => [s.id, new Set(s.upasAtendidas)]));
    expect(grafo.relacoes.DEPENDE_SO_DE.length).toBeGreaterThan(0);
    for (const l of grafo.relacoes.DEPENDE_SO_DE) expect(usa.get(l["destino"] as string)!.has(l["origem"] as string)).toBe(true);
    const unicos = new Set(grafo.relacoes.DEPENDE_SO_DE.map((l) => `${String(l["origem"])}>${String(l["destino"])}`));
    expect(unicos.size).toBe(grafo.relacoes.DEPENDE_SO_DE.length);
  });
  it("MEMBRO_DE: cada propriedade está em no máximo um cluster por porte, com os padrões da página de Clusters", () => {
    expect(PADRAO_DE_CLUSTER).toEqual(PADRAO_POR_TIPO);
    expect(grafo.entidades.Cluster.length).toBeGreaterThan(0);
    const porTipo = new Map<string, Set<string>>();
    for (const l of grafo.relacoes.MEMBRO_DE) {
      const tipo = String(grafo.entidades.Cluster.find((c) => c["id"] === l["destino"])!["tipo"]);
      const vistos = porTipo.get(tipo) ?? porTipo.set(tipo, new Set()).get(tipo)!;
      expect(vistos.has(l["origem"] as string)).toBe(false);
      vistos.add(l["origem"] as string);
    }
  });
});

describe("determinismo e CSV", () => {
  it("duas montagens dão as mesmas linhas na mesma ordem (C-5)", () => {
    const outra = montarGrafoKnowledge(cenario, { incluirUso: false, incluirDependencia: false });
    expect(outra.entidades).toEqual(grafo.entidades);
    expect(outra.relacoes.MEMBRO_DE).toEqual(grafo.relacoes.MEMBRO_DE);
    expect(outra.relacoes.DEPENDE_SO_DE).toHaveLength(0);
  });
  it("CSV: cabeçalho, aspas duplicadas, vírgula e quebra de linha escapadas, vazio para null", () => {
    const csv = csvDeLinhas(["id", "nome", "x"], [{ id: "A", nome: 'Fazenda "Boa", 2\nlinha', x: null }, { id: "B", nome: "São José", x: 1.5 }]);
    expect(csv).toBe('id,nome,x\nA,"Fazenda ""Boa"", 2\nlinha",\nB,São José,1.5\n');
  });
});
