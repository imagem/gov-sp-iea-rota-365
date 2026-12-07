import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import EsriMap from "@arcgis/core/Map.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer.js";
import TileLayer from "@arcgis/core/layers/TileLayer.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ID_ALTIMETRIA,
  ID_ALTIMETRIA_INDISPONIVEL,
  ID_HILLSHADE_PUBLICO,
  OPACIDADE_ALTIMETRIA,
  TITULO_ALTIMETRIA,
  aoMudarAltimetria,
  conteudoDoMarcador,
  criarAltimetria,
  criarHillshadePublico,
  criarMarcadorIndisponivel,
  definirEstadoAltimetria,
  estadoAltimetria,
} from "../../src/map/layers/altimetriaLayer";
import { indiceDeInsercao, montarAltimetria } from "../../src/map/layers/index";

// Ancorado no arquivo de teste, não em process.cwd() (mesma regra de tests/arquitetura.test.ts).
const RAIZ = join(import.meta.dirname, "..", "..");
const ITEM = "0123456789abcdef0123456789abcdef";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  definirEstadoAltimetria({ fonte: "nenhuma" });
});

describe("FR-014: só pelo item de catálogo", () => {
  it("nenhum literal da URL do ImageServer em src (a varredura enxerga arquivos)", () => {
    const arquivos = globSync("src/**/*.{ts,tsx,mts,js,mjs}", { cwd: RAIZ });
    expect(arquivos.length).toBeGreaterThan(0);
    const ocorrencias = arquivos.filter((a) => readFileSync(join(RAIZ, a), "utf8").includes("elevation.arcgis.com"));
    expect(ocorrencias).toEqual([]);
  });

  it("o carregador recebe o itemId configurado, e nada além dele", async () => {
    const carregar = vi.fn(async (_id: string) => new GraphicsLayer());
    await criarAltimetria({ itemId: ITEM, carregar });
    expect(carregar).toHaveBeenCalledExactlyOnceWith(ITEM);
  });
});

describe("criarAltimetria: configuração e degradação (FR-015)", () => {
  it("sem item configurado devolve null com motivo e NÃO chama o carregador (zero requisições)", async () => {
    const carregar = vi.fn();
    for (const itemId of ["", "   "]) {
      const r = await criarAltimetria({ itemId, carregar });
      expect(r.layer).toBeNull();
      expect(r.motivo).toMatch(/não configurad/i);
      expect(r.motivo).not.toMatch(/VITE_/); // nome de variável de ambiente não vai para a tela
    }
    vi.stubEnv("VITE_ALTIMETRIA_ITEM_ID", "");
    const r = await criarAltimetria({ carregar });
    expect(r.layer).toBeNull();
    expect(r.motivo).toMatch(/não configurad/i);
    expect(carregar).not.toHaveBeenCalled();
  });

  it("lê VITE_ALTIMETRIA_ITEM_ID quando não recebe o item", async () => {
    vi.stubEnv("VITE_ALTIMETRIA_ITEM_ID", ` ${ITEM} `);
    const carregar = vi.fn(async (_id: string) => new GraphicsLayer());
    await criarAltimetria({ carregar });
    expect(carregar).toHaveBeenCalledExactlyOnceWith(ITEM);
  });

  it("valor que não é itemId é recusado sem ir à rede", async () => {
    const carregar = vi.fn();
    const r = await criarAltimetria({ itemId: "https://exemplo.org/servico", carregar });
    expect(r.layer).toBeNull();
    expect(r.motivo).toMatch(/indisponível/i);
    expect(r.detalhe).toMatch(/32 hexadecimais/);
    expect(carregar).not.toHaveBeenCalled();
  });

  it("falha de carga do item degrada em vez de propagar", async () => {
    const carregar = vi.fn().mockRejectedValue(new Error("Item exige assinatura"));
    const r = await criarAltimetria({ itemId: ITEM, carregar });
    expect(r.layer).toBeNull();
    expect(r.motivo).toMatch(/indisponível/i);
    // o texto do SDK (em inglês) vai para o console, não para a tela
    expect(r.motivo).not.toContain("Item exige assinatura");
    expect(r.detalhe).toContain("Item exige assinatura");
  });

  it("item pendurado não segura o boot: o tempo limite degrada", async () => {
    const carregar = vi.fn(() => new Promise<never>(() => {}));
    const t0 = Date.now();
    const r = await criarAltimetria({ itemId: ITEM, carregar, tempoLimiteMs: 30 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.layer).toBeNull();
    expect(r.motivo).toMatch(/indisponível/i);
    expect(r.detalhe).toMatch(/tempo limite/);
  });

  it("item carregado recebe id, título em pt-BR e opacidade 0,6", async () => {
    const r = await criarAltimetria({ itemId: ITEM, carregar: async () => new GraphicsLayer() });
    expect(r.motivo).toBeUndefined();
    expect(r.layer?.id).toBe(ID_ALTIMETRIA);
    expect(r.layer?.title).toBe("Altimetria — relevo sombreado");
    expect(TITULO_ALTIMETRIA).toBe("Altimetria — relevo sombreado");
    expect(r.layer?.opacity).toBe(0.6);
    expect(OPACIDADE_ALTIMETRIA).toBe(0.6);
  });
});

describe("substituto gratuito de relevo (FR-016)", () => {
  it("é um TileLayer público, com opacidade 0,6", () => {
    const l = criarHillshadePublico();
    expect(l).toBeInstanceOf(TileLayer);
    expect(l.id).toBe(ID_HILLSHADE_PUBLICO);
    expect(l.opacity).toBe(0.6);
    // regressão: em `normal` o JPEG cinza opaco desbota o basemap
    expect(l.blendMode).toBe("multiply");
    expect(l.legendEnabled).toBe(false);
    expect(l.url).toMatch(/^https:\/\/services\.arcgisonline\.com\/.+World_Hillshade\/MapServer$/);
    expect(l.title).toMatch(/relevo público/i);
  });

  it("o marcador diz 'indisponível' no título (texto, não só cor) e nasce desligado", () => {
    const m = criarMarcadorIndisponivel("Altimetria não configurada");
    expect(m.id).toBe(ID_ALTIMETRIA_INDISPONIVEL);
    expect(m.title).toMatch(/indisponível/i);
    expect(m.visible).toBe(false);
  });
});

describe("conteúdo do painel da altimetria indisponível", () => {
  it("mostra o motivo em texto e em tooltip; outras camadas não têm painel próprio", () => {
    const m = criarMarcadorIndisponivel("Altimetria do Living Atlas não configurada");
    const el = conteudoDoMarcador(m)!;
    expect(el.textContent).toContain("não configurada");
    expect(el.title).toBe("Altimetria do Living Atlas não configurada");
    expect(conteudoDoMarcador(new GraphicsLayer())).toBeNull();
  });
});

describe("montarAltimetria: liga a camada ao mapa", () => {
  const camadasDeCenario = () => ["municipios", "rotas", "upas", "sedes"].map((id) => new GraphicsLayer({ id }));

  it("sem item: o retorno antecipado não faz requisição (sem vista, não prova o resto do C-3)", async () => {
    const fetchEspiao = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("rede proibida"));
    const xhrEspiao = vi.spyOn(XMLHttpRequest.prototype, "open");
    const mapa = new EsriMap();
    await montarAltimetria(mapa, { itemId: "" });
    await montarAltimetria(mapa, { itemId: "   " });
    expect(fetchEspiao).not.toHaveBeenCalled();
    expect(xhrEspiao).not.toHaveBeenCalled();
  });

  it("sem item: sem camada de rede, marcador indisponível, aplicação intacta, estado registrado", async () => {
    const carregar = vi.fn();
    const mapa = new EsriMap();
    for (const l of camadasDeCenario()) mapa.add(l);
    const antes = mapa.layers.length;
    const r = await montarAltimetria(mapa, { itemId: "", carregar });
    expect(carregar).not.toHaveBeenCalled();
    expect(r.fonte).toBe("nenhuma");
    expect(r.motivo).toMatch(/não configurad/i);
    expect(estadoAltimetria()).toEqual(r);
    // só o marcador entrou, na base; nem a camada de assinatura nem o substituto foram adicionados
    expect(mapa.layers.length).toBe(antes + 1);
    expect(mapa.layers.getItemAt(0)?.id).toBe(ID_ALTIMETRIA_INDISPONIVEL);
    expect(mapa.findLayerById(ID_HILLSHADE_PUBLICO)).toBeUndefined();
    expect(mapa.layers.toArray().filter((l) => l.type === "tile" || l.type === "imagery")).toEqual([]);
  });

  it("ligar o marcador põe o hillshade público sob todas as camadas; desligar o remove", async () => {
    const mapa = new EsriMap();
    for (const l of camadasDeCenario()) mapa.add(l);
    await montarAltimetria(mapa, { itemId: "" });
    const marcador = mapa.findLayerById(ID_ALTIMETRIA_INDISPONIVEL)!;

    marcador.visible = true;
    const publico = mapa.findLayerById(ID_HILLSHADE_PUBLICO);
    expect(publico).toBeDefined();
    expect(mapa.layers.indexOf(publico!)).toBe(0);
    expect(estadoAltimetria().fonte).toBe("hillshade-publico");
    expect(estadoAltimetria().motivo).toMatch(/não configurad/i);

    marcador.visible = false;
    expect(mapa.findLayerById(ID_HILLSHADE_PUBLICO)).toBeUndefined();
    expect(estadoAltimetria().fonte).toBe("nenhuma");
  });

  it("os ouvintes de estado são avisados e podem sair", async () => {
    const ouvinte = vi.fn();
    const sair = aoMudarAltimetria(ouvinte);
    const mapa = new EsriMap();
    await montarAltimetria(mapa, { itemId: "" });
    expect(ouvinte).toHaveBeenCalledWith({ fonte: "nenhuma", motivo: expect.stringMatching(/não configurad/i) });
    sair();
    ouvinte.mockClear();
    mapa.findLayerById(ID_ALTIMETRIA_INDISPONIVEL)!.visible = true;
    expect(ouvinte).not.toHaveBeenCalled();
  });

  it("com item carregado e desenho confirmado pela vista, o estado é living-atlas", async () => {
    const mapa = new EsriMap();
    for (const l of camadasDeCenario()) mapa.add(l);
    const verificar = vi.fn(async () => ({}));
    const r = await montarAltimetria(mapa, { itemId: ITEM, carregar: async () => new GraphicsLayer(), verificar });
    expect(verificar).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ fonte: "living-atlas" });
    expect(mapa.layers.getItemAt(0)?.id).toBe(ID_ALTIMETRIA);
    expect(mapa.findLayerById(ID_ALTIMETRIA_INDISPONIVEL)).toBeUndefined();
    expect(indiceDeInsercao(mapa.layers.toArray().map((l) => l.id), "altimetria")).toBe(0);
  });

  it("item carregado mas sem confirmação da vista: NÃO afirma living-atlas", async () => {
    const mapa = new EsriMap();
    const r = await montarAltimetria(mapa, { itemId: ITEM, carregar: async () => new GraphicsLayer() });
    expect(r.fonte).toBe("carregada-sem-verificar");
    expect(mapa.findLayerById(ID_ALTIMETRIA)).toBeDefined();
  });

  it("a vista não consegue desenhar a camada: ela sai do mapa e o caminho degradado assume", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const mapa = new EsriMap();
    const r = await montarAltimetria(mapa, {
      itemId: ITEM,
      carregar: async () => new GraphicsLayer(),
      verificar: () => Promise.reject(new Error("layerview-create-error")),
    });
    expect(r.fonte).toBe("nenhuma");
    expect(r.motivo).toMatch(/indisponível/i);
    expect(mapa.findLayerById(ID_ALTIMETRIA)).toBeUndefined();
    expect(mapa.findLayerById(ID_ALTIMETRIA_INDISPONIVEL)).toBeDefined();
  });

  it("verificação pendurada também degrada, pelo tempo limite", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const mapa = new EsriMap();
    const r = await montarAltimetria(mapa, {
      itemId: ITEM,
      carregar: async () => new GraphicsLayer(),
      verificar: () => new Promise<never>(() => {}),
      tempoLimiteMs: 30,
    });
    expect(r.fonte).toBe("nenhuma");
    expect(mapa.findLayerById(ID_ALTIMETRIA)).toBeUndefined();
  });

  it("falha do item: marcador com o motivo da falha, sem lançar", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mapa = new EsriMap();
    const r = await montarAltimetria(mapa, { itemId: ITEM, carregar: () => Promise.reject(new Error("403")) });
    expect(r.fonte).toBe("nenhuma");
    expect(r.motivo).toMatch(/indisponível/i);
    expect(mapa.findLayerById(ID_ALTIMETRIA_INDISPONIVEL)).toBeDefined();
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(String(aviso.mock.calls[0]?.[0])).toContain("403"); // o detalhe técnico está no console
  });
});
