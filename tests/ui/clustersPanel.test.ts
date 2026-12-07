import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { atualizar, reiniciarStore } from "../../src/state/store";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { agrupar, classePorte, contextoPorte, indicePorte } from "../../src/domain/clusters";
import type { Cenario, Upa } from "../../src/domain/types";
import {
  DECLARACAO_METODO,
  PADRAO_POR_TIPO,
  TITULO_CLUSTERS,
  csvDosClusters,
  montarClustersPanel,
  type DadosDoMapaClusters,
} from "../../src/ui/panels/ClustersPanel";

// D-029: painel sem Calcite. Controles agora são HTML custom (`<input type=range>`, `<button>`, `.iea-aviso`).

// Os padrões do PAINEL, por porte (2026-11-21): os de §3.8 (5 km, 8) juntam 921 dos 935 grandes produtores deste cenário
// numa mancha só. Grandes e pequenos têm densidades muito diferentes, e cada porte tem o seu padrão.
const EPS_PADRAO_M = PADRAO_POR_TIPO.grande.epsM;
const MIN_PTS_PADRAO = PADRAO_POR_TIPO.grande.minPts;
const EPS_PEQUENA_M = PADRAO_POR_TIPO.pequena.epsM;
const MIN_PTS_PEQUENA = PADRAO_POR_TIPO.pequena.minPts;

let cenario: Cenario;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

const grandesDoCenario = (): Upa[] => {
  const ctx = contextoPorte(cenario.upas);
  return cenario.upas.filter((u) => classePorte(indicePorte(u, ctx)) === "Grande");
};

let raiz: HTMLElement;
let mapa: (DadosDoMapaClusters | null)[];
const montar = (extra: Parameters<typeof montarClustersPanel>[1] = {}) => {
  reiniciarStore();
  atualizar({ pagina: "clusters" });
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  return montarClustersPanel(raiz, { cenario, aoAtualizarMapa: (d) => mapa.push(d), ...extra });
};
beforeEach(() => montar());

const campo = (c: string) => raiz.querySelector(`[data-campo="${c}"]`);
const clicar = (acao: string) => (raiz.querySelector(`[data-acao="${acao}"]`) as HTMLButtonElement).click();
const slider = (c: string) => raiz.querySelector<HTMLElement & { value: unknown }>(`[data-campo="${c}"]`)!;
const mover = (c: string, v: number) => {
  slider(c).value = v;
  slider(c).dispatchEvent(new Event("input", { bubbles: true }));
};
const itensClusters = () => [...raiz.querySelectorAll("[data-cluster]")];

describe("montagem", () => {
  it("tem título e a declaração de método exigida (FR-076), com o texto literal", () => {
    expect(raiz.querySelector("section")!.getAttribute("aria-label")).toBe(TITULO_CLUSTERS);
    expect(DECLARACAO_METODO).toBe("agrupamento por densidade (DBSCAN) sobre centroides; Hot Spot Analysis do ArcGIS Pro em produção");
    expect(campo("metodo")!.textContent).toContain(DECLARACAO_METODO);
  });

  it("a legenda mostra os três cortes de porte, numéricos e com rótulo (FR-072)", () => {
    const l = campo("legenda")!;
    expect(l.querySelector('[data-faixa="Grande"]')!.textContent).toMatch(/Grande/);
    expect(l.textContent).toContain("0,70");
    expect(l.textContent).toContain("0,35");
    expect(l.querySelector('[data-faixa="Média"]')).not.toBeNull();
    expect(l.querySelector('[data-faixa="Pequena"]')).not.toBeNull();
  });

  it("começa nos grandes players, com eps e minPts nos padrões do painel para esse porte", () => {
    expect(raiz.querySelector('[data-acao="tipo-grande"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(Number(slider("eps").value)).toBe(EPS_PADRAO_M);
    expect(Number(slider("minpts").value)).toBe(MIN_PTS_PADRAO);
  });
});

describe("lista e ficha dos clusters", () => {
  it("lista um item por cluster do DBSCAN, com id, nº de UPAs, área somada e centroide (FR-073)", () => {
    const esperados = agrupar(grandesDoCenario(), EPS_PADRAO_M, MIN_PTS_PADRAO, "grande");
    expect(esperados.length).toBeGreaterThan(0);
    expect(itensClusters()).toHaveLength(esperados.length);
    const primeiro = esperados[0]!;
    const tr = raiz.querySelector<HTMLElement>(`[data-cluster="${primeiro.id}"]`)!;
    expect(tr.textContent).toContain(primeiro.id);
    expect(tr.querySelector('[data-col="propriedades"]')!.textContent).toBe(primeiro.nUpas.toLocaleString("pt-BR"));
    expect(tr.querySelector('[data-col="area"]')!.textContent).toMatch(/^\d/); // área somada, em ha (o cabeçalho diz)
  });

  it("clicar num cluster abre a ficha com o perfil agregado e as cadeias predominantes (FR-074)", () => {
    const esperados = agrupar(grandesDoCenario(), EPS_PADRAO_M, MIN_PTS_PADRAO, "grande");
    const alvo = esperados[0]!;
    (raiz.querySelector(`[data-cluster="${alvo.id}"] [data-acao="ver-cluster"]`) as HTMLButtonElement).click();
    const ficha = campo("ficha")!;
    expect(ficha.textContent).toContain(alvo.id);
    expect(ficha.textContent).toContain(`${alvo.nEquipamentos.toLocaleString("pt-BR")}`);
    const cadeias = campo("cadeias")!;
    for (const c of alvo.cadeiasPredominantes) expect(cadeias.textContent!.toLowerCase()).toContain(c === "hortalicas" ? "hortali" : c.slice(0, 4));
  });

  it("o mapa recebe o centroide e os pontos de cada cluster", () => {
    const esperados = agrupar(grandesDoCenario(), EPS_PADRAO_M, MIN_PTS_PADRAO, "grande");
    const d = mapa.at(-1)!;
    expect(d).not.toBeNull();
    expect(d!.clusters).toHaveLength(esperados.length);
    // O painel ordena do maior para o menor; o domínio não. A conferência é pelo id.
    const noMapa = d!.clusters.find((c) => c.id === esperados[0]!.id)!;
    expect(noMapa.pontos.length).toBe(esperados[0]!.nUpas);
    expect(noMapa.centroide).toEqual(esperados[0]!.centroide);
  });
});

describe("controles", () => {
  it("o toggle troca para pequena produção e reagrupa a outra classe (FR-075)", () => {
    clicar("tipo-pequena");
    expect(raiz.querySelector('[data-acao="tipo-pequena"]')!.getAttribute("aria-pressed")).toBe("true");
    const ctx = contextoPorte(cenario.upas);
    const pequenas = cenario.upas.filter((u) => classePorte(indicePorte(u, ctx)) === "Pequena");
    const esperados = agrupar(pequenas, EPS_PEQUENA_M, MIN_PTS_PEQUENA, "pequena");
    expect(Number(slider("eps").value)).toBe(EPS_PEQUENA_M);
    expect(Number(slider("minpts").value)).toBe(MIN_PTS_PEQUENA);
    expect(itensClusters()).toHaveLength(esperados.length);
    expect(mapa.at(-1)!.tipo).toBe("pequena");
  });

  it("minPts muito alto esvazia a lista sem lançar, e a tela diz que não há cluster", () => {
    mover("minpts", 999);
    expect(itensClusters()).toHaveLength(0);
    expect(campo("resumo")!.textContent).toMatch(/nenhum/i);
    expect(mapa.at(-1)!.clusters).toHaveLength(0);
  });

  it("aumentar o eps não diminui o número de UPAs agrupadas (clusters se fundem, ninguém some)", () => {
    const upasEm = () => mapa.at(-1)!.clusters.reduce((s, c) => s + c.pontos.length, 0);
    mover("eps", EPS_PADRAO_M);
    const antes = upasEm();
    mover("eps", EPS_PADRAO_M * 3);
    expect(upasEm()).toBeGreaterThanOrEqual(antes);
  });
});

describe("exportação CSV (FR-078)", () => {
  it("o CSV tem cabeçalho e uma linha por cluster, com ; e as cadeias predominantes", () => {
    const clusters = agrupar(grandesDoCenario(), EPS_PADRAO_M, MIN_PTS_PADRAO, "grande");
    const csv = csvDosClusters(clusters);
    const linhas = csv.trim().split("\r\n");
    expect(linhas).toHaveLength(clusters.length + 1);
    expect(linhas[0]).toContain("id;");
    expect(linhas[0]!.split(";").length).toBeGreaterThanOrEqual(7);
    expect(linhas[1]).toContain(clusters[0]!.id);
    expect(linhas[1]!.split(";")).toContain(String(clusters[0]!.nUpas));
  });
});

describe("os padrões por porte respondem a pergunta", () => {
  const classe = (c: "Grande" | "Pequena") => {
    const ctx = contextoPorte(cenario.upas);
    return cenario.upas.filter((u) => classePorte(indicePorte(u, ctx)) === c);
  };

  it("os padrões de cada porte dão várias manchas, e nenhuma engole a classe inteira", () => {
    for (const [c, tipo] of [["Grande", "grande"], ["Pequena", "pequena"]] as const) {
      const upas = classe(c);
      const p = PADRAO_POR_TIPO[tipo];
      const cs = agrupar(upas, p.epsM, p.minPts, tipo);
      expect(cs.length, `${c}: ${cs.length} clusters`).toBeGreaterThan(10);
      expect(Math.max(...cs.map((x) => x.nUpas)), `${c}: o maior cluster`).toBeLessThan(upas.length / 4);
    }
  });

  it("trocar de porte e voltar devolve os padrões daquele porte, mesmo depois de mexer nos parâmetros", () => {
    mover("eps", 9000);
    clicar("tipo-pequena");
    clicar("tipo-grande");
    expect(Number(slider("eps").value)).toBe(EPS_PADRAO_M);
    expect(Number(slider("minpts").value)).toBe(MIN_PTS_PADRAO);
  });
});

describe("a página abre com a resposta", () => {
  const ordenados = () => agrupar(grandesDoCenario(), EPS_PADRAO_M, MIN_PTS_PADRAO, "grande").sort((a, b) => b.nUpas - a.nUpas || (a.id < b.id ? -1 : 1));

  it("o perfil do MAIOR cluster já está aberto, sem nenhum clique", () => {
    const maior = ordenados()[0]!;
    expect(campo("ficha")!.textContent).toContain(maior.id);
    expect(raiz.querySelector(`[data-cluster="${maior.id}"]`)!.getAttribute("aria-current")).toBe("true");
  });

  it("os cartões somam o que os clusters reúnem: quantos, propriedades, área e equipamentos", () => {
    const cs = ordenados();
    const texto = (t: string) => raiz.querySelector(`[data-total="${t}"]`)?.textContent ?? "";
    expect(texto("clusters")).toContain(cs.length.toLocaleString("pt-BR"));
    expect(texto("propriedades")).toContain(cs.reduce((t, c) => t + c.nUpas, 0).toLocaleString("pt-BR"));
    expect(texto("equipamentos")).toContain(cs.reduce((t, c) => t + c.nEquipamentos, 0).toLocaleString("pt-BR"));
    expect(texto("area")).toMatch(/ha/);
  });

  it("diz para que serve: os grandes players são onde levar assessoria, seguro e crédito", () => {
    expect(raiz.textContent).toMatch(/assessoria/);
  });

  it("a lista é uma tabela: cabeçalhos de coluna, cluster como cabeçalho de linha, números à direita", () => {
    const t = raiz.querySelector('table[data-campo="clusters"]')!;
    expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Cluster", "Propriedades", "Área total (ha)", "Área de produção (ha)", "Equipamentos", "Cadeias predominantes", "Centro (lat, lon)"]);
    expect(t.querySelector('tbody th[scope="row"] [data-acao="ver-cluster"]')).not.toBeNull();
    expect(t.querySelector("td.iea-grade__num")).not.toBeNull();
  });

  it("clicar noutro cluster troca o perfil e centraliza o mapa nele", () => {
    const focos: unknown[] = [];
    montar({ aoFocar: (c) => focos.push(c) });
    // Os grandes players, nos padrões, formam um cluster só; a pequena produção tem vários.
    clicar("tipo-pequena");
    const ctx = contextoPorte(cenario.upas);
    const pequenas = cenario.upas.filter((u) => classePorte(indicePorte(u, ctx)) === "Pequena");
    const lista = agrupar(pequenas, EPS_PEQUENA_M, MIN_PTS_PEQUENA, "pequena").sort((a, b) => b.nUpas - a.nUpas || (a.id < b.id ? -1 : 1));
    expect(lista.length).toBeGreaterThan(1);
    expect(campo("ficha")!.textContent).toContain(lista[0]!.id);
    const segundo = lista[1]!;
    (raiz.querySelector(`[data-cluster="${segundo.id}"] [data-acao="ver-cluster"]`) as HTMLButtonElement).click();
    expect(campo("ficha")!.textContent).toContain(segundo.id);
    expect(focos.at(-1)).toEqual(segundo.centroide);
  });
});

describe("as três zonas: parâmetros à esquerda, resultado à direita, tabela embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    montar({ zonas: { resultados, tabela } });
    document.body.append(resultados, tabela);
  });

  it("a esquerda fica com o porte, os parâmetros, a legenda e o método", () => {
    expect(raiz.querySelector('[data-acao="tipo-grande"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="eps"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="legenda"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="metodo"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="ficha"]')).toBeNull();
  });

  it("a direita fica com o resumo, os cartões e o perfil", () => {
    expect(resultados.querySelector('[data-campo="resumo"]')).not.toBeNull();
    expect(resultados.querySelector('[data-total="clusters"]')).not.toBeNull();
    expect(resultados.querySelector('[data-campo="ficha"]')).not.toBeNull();
  });

  it("embaixo fica a tabela dos clusters, com a contagem e o CSV", () => {
    expect(tabela.querySelector('table[data-campo="clusters"]')).not.toBeNull();
    expect(tabela.querySelector('[data-acao="csv"]')).not.toBeNull();
    expect(tabela.querySelector('[data-campo="contagem"]')).not.toBeNull();
  });
});

describe("o desenho só vive com a página aberta", () => {
  it("fechar a página limpa o mapa; reabrir repõe os clusters", () => {
    expect(mapa.at(-1)).not.toBeNull();
    atualizar({ pagina: "obras" });
    expect(mapa.at(-1)).toBeNull();
    atualizar({ pagina: "clusters" });
    expect(mapa.at(-1)!.clusters.length).toBeGreaterThan(0);
  });
});
