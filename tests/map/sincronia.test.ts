import EsriMap from "@arcgis/core/Map.js";
import Extent from "@arcgis/core/geometry/Extent.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { computeScore, contextoDe } from "../../src/domain/scoring";
import type { CenarioServido } from "../../src/domain/types";
import { PERFIS } from "../../src/domain/weights";
import { montarCamadas } from "../../src/map/layers/index";
import { GRACA_MOVIMENTO_MS, comMovimentoProgramatico, gravarScores, janelaDaExtent, ligarSincronia, whereDosFiltros } from "../../src/map/sincronia";
import { criarCamadaSimulada } from "../../src/providers/mockProvider";
import { segmentosPontuados } from "../../src/state/selectors";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";

let cenario: CenarioServido;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(cenario.segmentos);
});

const lerScores = async (camada: ReturnType<typeof criarCamadaSimulada>) => {
  const r = await camada.queryFeatures({ where: "1=1", outFields: ["id", "score", "classe"], returnGeometry: false });
  return new Map(r.features.map((f) => [String(f.attributes.id), f.attributes as { score: number | null; classe: string | null }]));
};

describe("gravarScores", () => {
  it("grava score e classe de TODAS as feições (a camada nasce sem score)", async () => {
    const camada = criarCamadaSimulada("rotas", cenario);
    const antes = await lerScores(camada);
    expect([...antes.values()].every((a) => a.score === null)).toBe(true);

    const pontuados = segmentosPontuados();
    const n = await gravarScores(camada, pontuados);
    expect(n).toBe(cenario.segmentos.length);

    const depois = await lerScores(camada);
    const ctx = contextoDe(cenario.segmentos);
    for (const s of cenario.segmentos.slice(0, 200)) {
      const esperado = computeScore(s, PERFIS.Equilibrado, ctx);
      expect(depois.get(s.id)).toMatchObject({ score: esperado.score, classe: esperado.classe });
    }
  }, 120_000);

  it("regravar os mesmos pesos não edita nada; pesos novos editam só quem mudou", async () => {
    const camada = criarCamadaSimulada("rotas", cenario);
    await gravarScores(camada, segmentosPontuados());
    expect(await gravarScores(camada, segmentosPontuados())).toBe(0);

    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    const novos = segmentosPontuados();
    const gravadoAntes = await lerScores(camada);
    const esperadas = novos.filter((s) => {
      const g = gravadoAntes.get(s.id);
      return g?.score !== s.score || g?.classe !== s.classe;
    }).length;
    const editadas = await gravarScores(camada, novos);
    expect(editadas).toBeGreaterThan(0);
    expect(editadas).toBe(esperadas); // exatamente as feições cujo score ou classe mudou
    expect(editadas).toBeLessThan(cenario.segmentos.length); // e nem todas mudaram
    const depois = await lerScores(camada);
    for (const s of novos.slice(0, 300)) expect(depois.get(s.id)?.score).toBe(s.score);
  }, 120_000);
});

describe("montarCamadas: rotas simbolizadas por prioridade", () => {
  it("a camada de rotas usa o renderer de prioridade sobre `score`, e nasce com o score gravado", async () => {
    const view = { map: new EsriMap() } as unknown as MapView;
    const montadas = await montarCamadas(view, cenario, undefined, segmentosPontuados());
    const rotas = montadas.get("rotas")!.layer;
    expect(rotas.renderer?.type).toBe("class-breaks");
    expect((rotas.renderer as { field: string }).field).toBe("score");
    const scores = await lerScores(rotas);
    expect([...scores.values()].filter((a) => a.score !== null).length).toBe(cenario.segmentos.length);
  }, 120_000);
});

describe("whereDosFiltros (featureEffect do mapa)", () => {
  const where = () => whereDosFiltros(store, segmentosPontuados());

  it("sem filtro, ou com filtro que não exclui ninguém, não há efeito", () => {
    expect(where()).toBeNull();
    atualizar({ filtros: { classes: ["Crítica", "Alta", "Média", "Baixa"] } });
    expect(where()).toBeNull();
  });

  it("filtro que nada aceita esmaece tudo", () => {
    atualizar({ filtros: { termo: "zzz-inexistente" } });
    expect(where()).toBe("1=0");
  });

  it("lista os mesmos ids que a lista mostra: mapa e lista não divergem", () => {
    atualizar({ filtros: { classes: ["Crítica"] } });
    const w = where()!;
    expect(w.startsWith("id IN (")).toBe(true);
    const ids = [...w.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const visiveis = segmentosPontuados().filter((s) => s.classe === "Crítica" && !contextoDe(cenario.segmentos).principalDe.has(s.id));
    expect(new Set(ids)).toEqual(new Set(visiveis.map((s) => s.id)));
  });

  it("filtro que aceita a maioria lista os excluídos (NOT IN), e nunca as cópias paralelas", () => {
    /*
     * O conjunto "maioria" é escolhido do cenário, e não fixado: sobre a rede viária real a esmagadora
     * maioria dos 28 mil trechos é Baixa (dois terços não atendem propriedade alguma), então
     * Crítica+Alta+Média deixou de ser maioria e a cláusula voltaria a ser `IN`. Aceitar todas as
     * classes menos a mais rara garante maioria aceita, que é a condição que este teste quer exercer.
     */
    const todas = segmentosPontuados();
    const CLASSES = ["Crítica", "Alta", "Média", "Baixa"] as const;
    const quantas = (c: (typeof CLASSES)[number]) => todas.filter((s) => s.classe === c).length;
    const rara = [...CLASSES].sort((a, b) => quantas(a) - quantas(b))[0]!;
    const aceitas = CLASSES.filter((c) => c !== rara);
    expect(todas.filter((s) => s.classe !== rara).length).toBeGreaterThan(todas.length / 2);
    atualizar({ filtros: { classes: [...aceitas] } });
    const w = where()!;
    expect(w.startsWith("id NOT IN (")).toBe(true);
    const ctx = contextoDe(cenario.segmentos);
    const ids = [...w.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(ctx.principalDe.has(id)).toBe(false);
  });

  it("escapa aspas no id", () => {
    // ids reais não têm aspas; a cláusula ainda precisa ser segura para origens externas
    const fake = [{ ...segmentosPontuados()[0]!, id: "SEG-'X" }];
    atualizar({ filtros: { termo: "SEG-'X" } });
    expect(whereDosFiltros({ filtros: store.filtros, contexto: null }, fake)).toBeNull(); // passa tudo: sem efeito
    const duas = [fake[0]!, { ...fake[0]!, id: "SEG-Y", municipios: ["Z"] }];
    expect(whereDosFiltros({ filtros: { classes: [fake[0]!.classe] }, contexto: null }, [...duas, { ...duas[1]!, id: "SEG-W", classe: fake[0]!.classe === "Baixa" ? "Alta" : "Baixa" }])).toContain("NOT IN ('SEG-W')");
    expect(whereDosFiltros({ filtros: { termo: "SEG-'X" }, contexto: null }, duas)).toBe("id IN ('SEG-''X')");
  });
});

describe("janelaDaExtent", () => {
  it("converte Web Mercator para graus", () => {
    const e = new Extent({ xmin: -5_500_000, ymin: -2_500_000, xmax: -5_400_000, ymax: -2_400_000, spatialReference: { wkid: 102100 } });
    const j = janelaDaExtent(e)!;
    expect(j[0]).toBeGreaterThan(-50);
    expect(j[0]).toBeLessThan(-48);
    expect(j[1]).toBeGreaterThan(-23);
    expect(j[1]).toBeLessThan(-20);
  });

  it("geográfica passa como está", () => {
    const e = new Extent({ xmin: -50, ymin: -21, xmax: -49, ymax: -20, spatialReference: { wkid: 4326 } });
    expect(janelaDaExtent(e)).toEqual([-50, -21, -49, -20]);
  });
});

describe("ligarSincronia: o efeito do filtro acompanha os pesos", () => {
  // Vista mínima: só o que a sincronia usa. O que está sob teste (quando o efeito é refeito e com qual `where`) é a lógica real.
  const ligar = () => {
    const camada = criarCamadaSimulada("rotas", cenario);
    const lv = { featureEffect: null as unknown as { filter: { where: string } } | null, updating: false };
    const view = { stationary: false, extent: new Extent({ xmin: 0, ymin: 0, xmax: 1, ymax: 1 }), whenLayerView: async () => lv };
    const s = ligarSincronia(view as unknown as MapView, camada);
    return { s, lv };
  };
  const esperar = () => new Promise((ok) => setTimeout(ok, 50));

  it("com filtro de classe, mudar os pesos refaz o where (mapa e lista não discordam)", async () => {
    const { s, lv } = ligar();
    atualizar({ filtros: { classes: ["Crítica"] } });
    await esperar();
    const antes = lv.featureEffect?.filter.where;
    expect(antes).toBeDefined();
    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    await esperar();
    const depois = lv.featureEffect?.filter.where;
    expect(depois).toBeDefined();
    expect(depois).not.toBe(antes);
    expect(depois).toBe(whereDosFiltros(store, segmentosPontuados()));
    s.remove();
  }, 120_000);

  it("com filtro de classe, mas sem trecho cruzando limite, o efeito não é reatribuído (where idêntico)", async () => {
    atualizar({ pesos: { F1: 1, F2: 1, F3: 1, F4: 1, F5: 1, F6: 1 } });
    const camada = criarCamadaSimulada("rotas", cenario);
    let atribuicoes = 0;
    let atual: unknown = null;
    const lv = {
      updating: false,
      get featureEffect() { return atual; },
      set featureEffect(v: unknown) { atribuicoes++; atual = v; },
    };
    const view = { stationary: false, extent: new Extent({ xmin: 0, ymin: 0, xmax: 1, ymax: 1 }), whenLayerView: async () => lv };
    const s = ligarSincronia(view as unknown as MapView, camada);
    atualizar({ filtros: { classes: ["Crítica"] } });
    await esperar();
    expect(atribuicoes).toBe(1);
    // Dobrar todos os pesos muda os números da calibração mas não o score (é média ponderada): o where fica igual.
    const atual0 = whereDosFiltros(store, segmentosPontuados());
    const candidato = { F1: 2, F2: 2, F3: 2, F4: 2, F5: 2, F6: 2 };
    expect(store.pesos).toEqual({ F1: 1, F2: 1, F3: 1, F4: 1, F5: 1, F6: 1 });
    atualizar({ pesos: candidato });
    await esperar();
    expect(whereDosFiltros(store, segmentosPontuados())).toBe(atual0);
    expect(atribuicoes).toBe(1); // os pesos mudaram, o where não: nada a repintar
    s.remove();
  }, 120_000);

  it("sem filtro de classe, mudar os pesos não mexe no efeito", async () => {
    const { s, lv } = ligar();
    atualizar({ filtros: { termo: "SEG-0001" } });
    await esperar();
    const antes = lv.featureEffect;
    atualizar({ pesos: { ...PERFIS["Foco em inclusão"] } });
    await esperar();
    expect(lv.featureEffect).toBe(antes);
    s.remove();
  }, 120_000);
});

describe("seguir mapa: movimento da própria aplicação não refiltra a lista", () => {
  // O que está sob teste é a regra real de `sincronizarJanela`. A ligação do `watch` de `stationary` do SDK à ela
  // não é exercida aqui (a vista é um objeto simples): ver o navegador.
  afterEach(() => vi.useRealTimers());

  const ligar = () => {
    const camada = criarCamadaSimulada("rotas", cenario);
    const view = {
      stationary: true,
      extent: new Extent({ xmin: 0, ymin: 0, xmax: 1, ymax: 1 }),
      whenLayerView: async () => ({ featureEffect: null, updating: false }),
    };
    return { view, s: ligarSincronia(view as unknown as MapView, camada) };
  };

  it("um goTo da aplicação não muda a janela; depois da folga, o que o usuário move volta a valer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { view, s } = ligar();
    atualizar({ seguirMapa: true });
    expect(store.janelaMapa).toEqual([0, 0, 1, 1]); // ligar o seguir-mapa lê a janela atual
    await comMovimentoProgramatico(async () => {
      view.extent = new Extent({ xmin: 10, ymin: 10, xmax: 11, ymax: 11 });
    });
    s.sincronizarJanela(); // o watch dispara logo depois do fim do goTo
    expect(store.janelaMapa).toEqual([0, 0, 1, 1]);
    vi.advanceTimersByTime(GRACA_MOVIMENTO_MS + 1);
    expect(store.janelaMapa).toEqual([0, 0, 1, 1]); // o fim da folga sem movimento do usuário não refiltra
    view.extent = new Extent({ xmin: 20, ymin: 20, xmax: 21, ymax: 21 }); // agora o usuário arrasta
    s.sincronizarJanela();
    expect(store.janelaMapa).toEqual([20, 20, 21, 21]);
    s.remove();
  });

  it("o usuário que arrasta DENTRO da folga não fica sem sincronizar: ao fim da folga a lista acompanha a tela", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { view, s } = ligar();
    atualizar({ seguirMapa: true });
    await comMovimentoProgramatico(async () => {
      view.extent = new Extent({ xmin: 10, ymin: 10, xmax: 11, ymax: 11 }); // o goTo da aplicação termina aqui
    });
    vi.advanceTimersByTime(100); // dentro da folga: o usuário arrasta e a vista assenta
    view.extent = new Extent({ xmin: 30, ymin: 30, xmax: 31, ymax: 31 });
    s.sincronizarJanela(); // o watch dispara, mas a folga ainda suprime
    expect(store.janelaMapa).toEqual([0, 0, 1, 1]);
    vi.advanceTimersByTime(GRACA_MOVIMENTO_MS); // fim da folga: ninguém mais reexecuta o watch, então a ligação confere sozinha
    expect(store.janelaMapa).toEqual([30, 30, 31, 31]);
    s.remove();
  });

  it("arrasto do usuário que interrompe o goTo (o movimento rejeita) e assenta na folga também sincroniza", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { view, s } = ligar();
    atualizar({ seguirMapa: true });
    const interrompido = comMovimentoProgramatico(async () => {
      view.extent = new Extent({ xmin: 2, ymin: 2, xmax: 3, ymax: 3 }); // meio do caminho quando o usuário pega o mapa
      throw new Error("AbortError");
    });
    await expect(interrompido).rejects.toThrow("AbortError");
    view.extent = new Extent({ xmin: 40, ymin: 40, xmax: 41, ymax: 41 });
    vi.advanceTimersByTime(GRACA_MOVIMENTO_MS + 1);
    expect(store.janelaMapa).toEqual([40, 40, 41, 41]);
    s.remove();
  });

  it("um goTo que falha ainda libera a folga (a lista não fica congelada para sempre)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { view, s } = ligar();
    atualizar({ seguirMapa: true });
    await expect(comMovimentoProgramatico(async () => { throw new Error("interrompido"); })).rejects.toThrow("interrompido");
    vi.advanceTimersByTime(GRACA_MOVIMENTO_MS + 1);
    view.extent = new Extent({ xmin: 5, ymin: 5, xmax: 6, ymax: 6 });
    s.sincronizarJanela();
    expect(store.janelaMapa).toEqual([5, 5, 6, 6]);
    s.remove();
  });
});
