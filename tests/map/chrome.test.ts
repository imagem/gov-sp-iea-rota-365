import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type MapView from "@arcgis/core/views/MapView.js";
import { DICAS_MAPA, ROTULOS_CONTROLES_MAPA } from "../../src/config/dicas";
import { basemapClaro } from "../../src/map/basemap";
import { montarChrome, valorRedondo } from "../../src/map/chrome";
import { ID_ALTIMETRIA_INDISPONIVEL } from "../../src/map/layers/altimetriaLayer";
import { ativarLente, sairDaLente } from "../../src/state/lente";
import { atualizar, reiniciarStore, store } from "../../src/state/store";

interface CamadaFalsa {
  id: string;
  title: string;
  visible: boolean;
  opacity: number;
  listMode: string;
  renderer?: unknown;
  fullExtent?: unknown;
}
const camada = (id: string, title: string): CamadaFalsa => ({ id, title, visible: true, opacity: 1, listMode: "show" });
/** Uma camada com renderer e extensão de verdade, para testar o swatch e o enquadrar (zoom-to-layer). */
const camadaComSimbologia = (id: string, title: string): CamadaFalsa => ({
  ...camada(id, title),
  renderer: {
    type: "class-breaks",
    classBreakInfos: [
      { symbol: { type: "simple-line", color: "#2e7d32" } },
      { symbol: { type: "simple-line", color: "#b71c1c" } }, // última = representante (prioridade mais alta)
    ],
  },
  fullExtent: { tipo: "extensao-de-rotas" },
});

let camadas: CamadaFalsa[];
let view: MapView;
let goTo: ReturnType<typeof vi.fn>;
/** Host de sobreposição do mapa: desde a Task 4 guarda TODOS os controles — zoom, home, Camadas, Mapa base,
 * escala e coordenadas. Não existe mais um host separado para Camadas/Mapa base (a trilha). */
let host: HTMLElement;
const legendaFalsa = (_v: MapView, c: HTMLElement): void => {
  const l = document.createElement("div");
  l.className = "legenda-falsa";
  l.textContent = "Rotas: cor por faixa";
  c.append(l);
};

const clicar = (seletor: string): void => {
  document.querySelector<HTMLElement>(seletor)!.click();
};
const escape = (): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
};

beforeEach(() => {
  document.body.innerHTML = "";
  reiniciarStore();
  camadas = [camada("municipios", "Municípios"), camadaComSimbologia("rotas", "Rotas rurais")];
  goTo = vi.fn(() => Promise.resolve());
  view = {
    scale: 250_000,
    extent: { tipo: "inicial" },
    map: {
      basemap: { id: "World_Dark_Gray_Base" },
      layers: { toArray: () => camadas, on: () => ({ remove: () => undefined }) },
    },
    goTo,
    on: () => ({ remove: () => undefined }),
    toMap: () => ({ latitude: -20.8123, longitude: -49.3812 }),
  } as unknown as MapView;
  host = document.createElement("div");
  host.dataset["sobreposicao"] = "";
  document.body.append(host);
});

afterEach(() => {
  // Desmontar é obrigatório: a vista falsa lê a variável `camadas` VIVA, então um chrome esquecido de um teste
  // anterior continuaria aplicando a store sobre as camadas do teste seguinte.
  for (const d of desmontes.splice(0)) d();
  document.body.innerHTML = "";
  reiniciarStore();
});

const desmontes: Array<() => void> = [];
const montar = (): (() => void) => {
  const d = montarChrome(view, host, { criarLegenda: legendaFalsa });
  desmontes.push(d);
  return d;
};
const camadaPorId = (id: string): CamadaFalsa => camadas.find((c) => c.id === id)!;

describe("montarChrome", () => {
  it("os controles preservados continuam presentes (§6.4)", () => {
    montar();
    for (const k of ["zoom", "home", "escala", "coordenadas"]) expect(host.querySelector(`[data-controle="${k}"]`), k).toBeTruthy();
  });

  it("Camadas e Mapa base entram no mesmo host de zoom/home, não precisam de hostDeCamadas", () => {
    const hostProprio = document.createElement("div");
    // Desmonta explicitamente (e não via `montar()`): sem isto, a assinatura da store deste chrome vazaria
    // para os testes seguintes — `camadas` é uma variável fechada por REFERÊNCIA, então um chrome esquecido
    // aqui continuaria "corrigindo" a visibilidade das camadas de testes futuros.
    desmontes.push(montarChrome(view, hostProprio, { extentHome: view.extent }));
    expect(hostProprio.querySelector('[data-acao="camadas"]')).not.toBeNull();
    expect(hostProprio.querySelector('[data-acao="basemap"]')).not.toBeNull();
  });

  it("os quatro botões de navegação e os três de camadas/basemap/legenda são nativos, no MESMO grupo do canto do mapa", () => {
    montar();
    const camadasB = host.querySelector<HTMLButtonElement>('[data-acao="camadas"]')!;
    const basemapB = host.querySelector<HTMLButtonElement>('[data-acao="basemap"]')!;
    const legendaB = host.querySelector<HTMLButtonElement>('[data-acao="legenda"]')!;
    const zoomMais = host.querySelector<HTMLButtonElement>('[data-acao="zoom-mais"]')!;
    expect(camadasB.tagName).toBe("BUTTON");
    expect(camadasB.getAttribute("aria-label")).toBe("Camadas");
    expect(basemapB.getAttribute("aria-label")).toBe("Mapa base");
    expect(legendaB.getAttribute("aria-label")).toBe("Legenda");
    // Mesmo grupo que zoom/home — não mais um grupo à parte (a trilha não existe mais aqui).
    expect(camadasB.parentElement).toBe(basemapB.parentElement);
    expect(camadasB.parentElement).toBe(legendaB.parentElement);
    expect(camadasB.parentElement).toBe(zoomMais.parentElement);
    // Botão do canto do mapa, como zoom/home — não mais o estilo da trilha.
    for (const b of [camadasB, basemapB, legendaB]) {
      expect(b.className).toContain("iea-mapa-botao");
      expect(b.className).not.toContain("iea-trilha__botao");
    }
  });

  it("o popover abre a partir da âncora no host do mapa", () => {
    montar();
    const ancora = host.querySelector<HTMLButtonElement>('[data-acao="camadas"]')!;
    ancora.click();
    const popover = document.querySelector(".iea-popover-mapa")!;
    expect(popover).toBeTruthy();
    expect(host.contains(popover)).toBe(false);
    expect(popover.textContent).toContain("Rotas rurais"); // é mesmo o popover de Camadas
    expect(ancora.getAttribute("aria-expanded")).toBe("true");
    escape();
    expect(document.querySelector(".iea-popover-mapa")).toBeNull();
    expect(ancora.getAttribute("aria-expanded")).toBe("false");
  });

  it("o popover é colocado AO LADO da âncora e dentro da área do mapa, não para baixo dela", () => {
    const retangulo = (el: Element, r: Partial<DOMRect>): void => {
      el.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, ...r }) as DOMRect;
    };
    montar();
    const ancora = host.querySelector<HTMLButtonElement>('[data-acao="camadas"]')!;
    retangulo(ancora, { left: 4, right: 44, top: 200, bottom: 240, width: 40, height: 40 });
    retangulo(host, { left: 52, top: 97, right: 1440, bottom: 535, width: 1388, height: 438 });
    ancora.click();
    const p = document.querySelector<HTMLElement>(".iea-popover-mapa")!;
    expect(p.style.left).toBe("60px"); // à direita da âncora, recuado para dentro do mapa (52 + 8)
    expect(p.style.top).toBe("200px"); // alinhado ao TOPO da âncora; para baixo dela seria 248
  });

  it("o elo entre mapView.ts e chrome.ts não passa mais hostDeCamadas, e main.ts chama criarMapView com 2 argumentos", () => {
    // Dobradiça entre arquivos: quebrar qualquer elo deixa os botões sem casa, e nenhum teste de DOM veria isso.
    expect(readFileSync("src/main.ts", "utf8")).toMatch(/criarMapView\(mapContainer, sobreposicao\)/);
    expect(readFileSync("src/map/mapView.ts", "utf8")).toMatch(/montarChrome\(view, host, \{ extentHome/);
    expect(readFileSync("src/ui/shell.ts", "utf8")).not.toMatch(/trilhaMapa/);
  });

  it("a legenda não é mais laje permanente, nem seção de Camadas: tem popover próprio", () => {
    montar();
    // Nem no host, nem em lugar nenhum da página, até ser pedida.
    expect(host.querySelector("[data-legenda]")).toBeNull();
    expect(document.querySelector("[data-legenda]")).toBeNull();
    // Abrir Camadas não monta a legenda: ela não mora mais lá.
    clicar('[data-acao="camadas"]');
    expect(document.querySelector("[data-legenda]")).toBeNull();
    escape();
    clicar('[data-acao="legenda"]');
    const legenda = document.querySelector("[data-legenda]");
    expect(legenda).toBeTruthy();
    expect(legenda!.closest(".iea-popover-mapa")).toBeTruthy();
    expect(legenda!.textContent).toContain("Rotas: cor por faixa");
    // E some de novo ao fechar.
    escape();
    expect(document.querySelector("[data-legenda]")).toBeNull();
  });

  it("o botão Legenda tem um fundo diferente de Camadas e Mapa base, para não se confundir de relance", () => {
    montar();
    const camadas = host.querySelector<HTMLElement>('[data-acao="camadas"]')!;
    const legenda = host.querySelector<HTMLElement>('[data-acao="legenda"]')!;
    expect(legenda.className).toContain("iea-mapa-botao");
    expect(legenda.className).toContain("iea-mapa-botao--legenda");
    expect(camadas.className).not.toContain("iea-mapa-botao--legenda");
  });

  it("a linha de camada é compacta: nome em texto + swatch do símbolo + três ícones (enquadrar, ocultar, transparência)", () => {
    montar();
    clicar('[data-acao="camadas"]');
    const linhas = [...document.querySelectorAll<HTMLElement>(".iea-camada__linha")];
    expect(linhas).toHaveLength(2);
    // A lista mostra a camada de cima primeiro (ordem inversa do mapa).
    expect(linhas[0]!.textContent).toContain("Rotas rurais");
    expect(linhas[1]!.textContent).toContain("Municípios");
    for (const linha of linhas) {
      expect(linha.querySelector(".iea-camada__simbolo"), linha.outerHTML).toBeTruthy();
      expect(linha.querySelectorAll('[data-camada-acao]'), linha.outerHTML).toHaveLength(3);
    }
    // Rotas tem renderer de classe (cor por faixa): o swatch não é o genérico de "sem símbolo".
    expect(linhas[0]!.querySelector(".iea-camada__simbolo")!.className).toContain("iea-camada__simbolo--linha");
    expect(linhas[0]!.querySelector(".iea-camada__simbolo")!.className).not.toContain("--generico");
    // Municípios não tem renderer na camada falsa: cai no swatch genérico, nunca na cor sozinha (C-9) — o nome
    // ao lado já identifica a camada em texto.
    expect(linhas[1]!.querySelector(".iea-camada__simbolo")!.className).toContain("iea-camada__simbolo--generico");
  });

  it("ocultar/mostrar é ícone (olho aberto ou riscado) com estado em aria-pressed/aria-label, não mais texto na tela (C-9)", () => {
    montar();
    clicar('[data-acao="camadas"]');
    const botoes = [...document.querySelectorAll<HTMLButtonElement>('[data-camada-acao="ocultar"]')];
    expect(botoes).toHaveLength(2);
    expect(botoes[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(botoes[0]!.getAttribute("aria-label")).toBe("Ocultar Rotas rurais");
    botoes[0]!.click();
    expect(camadas[1]!.visible).toBe(false);
    expect(botoes[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(botoes[0]!.getAttribute("aria-label")).toBe("Mostrar Rotas rurais");
    expect(botoes[1]!.getAttribute("aria-pressed")).toBe("true"); // a outra não mudou
  });

  it("o ícone de ocultar/mostrar ESCREVE NA STORE, e é a store que move a camada do mapa (D-023)", () => {
    montar();
    clicar('[data-acao="camadas"]');
    const rotas = [...document.querySelectorAll<HTMLButtonElement>('[data-camada-acao="ocultar"]')][0]!;
    expect(store.camadasVisiveis.rotas).toBe(true);
    rotas.click();
    // O mecanismo: o clique não toca `layer.visible`; ele escreve o estado, e o assinante aplica no SDK.
    expect(store.camadasVisiveis.rotas).toBe(false);
    expect(camadaPorId("rotas").visible).toBe(false);
    rotas.click();
    expect(store.camadasVisiveis.rotas).toBe(true);
    expect(camadaPorId("rotas").visible).toBe(true);
  });

  it("enquadrar (zoom-to-layer) vai para a extensão da camada quando ela existe, e desativa o botão quando não existe", () => {
    montar();
    clicar('[data-acao="camadas"]');
    const [zoomRotas, zoomMunicipios] = [...document.querySelectorAll<HTMLButtonElement>('[data-camada-acao="zoom"]')];
    expect(zoomRotas!.disabled).toBe(false);
    expect(zoomMunicipios!.disabled).toBe(true); // camada falsa sem fullExtent
    zoomRotas!.click();
    expect(goTo.mock.calls.at(-1)![0]).toEqual({ tipo: "extensao-de-rotas" });
  });

  it("a transparência começa recolhida e o ícone correspondente abre/fecha o painel", () => {
    montar();
    clicar('[data-acao="camadas"]');
    const botaoOpacidade = document.querySelector<HTMLButtonElement>('[data-camada-acao="opacidade"]')!;
    const painel = botaoOpacidade.closest(".iea-camada")!.querySelector<HTMLElement>(".iea-camada__painel")!;
    expect(painel.hidden).toBe(true);
    expect(botaoOpacidade.getAttribute("aria-expanded")).toBe("false");
    botaoOpacidade.click();
    expect(painel.hidden).toBe(false);
    expect(botaoOpacidade.getAttribute("aria-expanded")).toBe("true");
    expect(painel.querySelector(".iea-opacidade__campo")).toBeTruthy();
    botaoOpacidade.click();
    expect(painel.hidden).toBe(true);
    expect(botaoOpacidade.getAttribute("aria-expanded")).toBe("false");
  });

  it("a store mandando SOZINHA move a camada no mapa, mesmo com o popover fechado", () => {
    montar();
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, municipios: false } });
    expect(camadaPorId("municipios").visible).toBe(false);
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, municipios: true } });
    expect(camadaPorId("municipios").visible).toBe(true);
  });

  it("a LENTE de trecho tira as UPAs DO MAPA, e sair devolve tudo — inclusive a camada ligada à mão", () => {
    camadas.push(camada("upas", "Propriedades rurais (UPAs)"), camada(ID_ALTIMETRIA_INDISPONIVEL, "Altimetria"));
    montar();
    // A altimetria nasce desligada, e o assinante já a desliga no mapa ao montar.
    expect(camadaPorId(ID_ALTIMETRIA_INDISPONIVEL).visible).toBe(false);
    // O usuário liga a altimetria à mão, ANTES de entrar na lente.
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, altimetria: true } });
    expect(camadaPorId(ID_ALTIMETRIA_INDISPONIVEL).visible).toBe(true);

    ativarLente("prioridade-critica"); // pergunta sobre TRECHOS: rotas entram, UPAs saem
    expect(camadaPorId("upas").visible).toBe(false); // o efeito NO MAPA, não só na store
    expect(camadaPorId("rotas").visible).toBe(true);
    expect(camadaPorId(ID_ALTIMETRIA_INDISPONIVEL).visible).toBe(true); // a lente não mexe no que não é da pergunta

    sairDaLente();
    expect(camadaPorId("upas").visible).toBe(true);
    expect(camadaPorId(ID_ALTIMETRIA_INDISPONIVEL).visible).toBe(true);
  });

  it("o chrome registra um ouvinte de `change` nas camadas, e por ELE a camada que chega depois recebe a store", () => {
    // O jsdom não tem o `LayerCollection` do SDK, então o evento é DISPARADO À MÃO aqui — o que o teste afirma é
    // o elo: que o ouvinte existe, que é de `change`, e que o que ele faz é igualar a camada nova à store. Quem
    // dispara de verdade é o SDK, quando `montarCamadas` adiciona as camadas DEPOIS do chrome (é o caso do boot).
    const registrados: string[] = [];
    let aoMudar: (() => void) | undefined;
    (view.map!.layers as unknown as { on: unknown }).on = (evento: string, fn: () => void) => {
      registrados.push(evento);
      aoMudar = fn;
      return { remove: () => undefined };
    };
    montar();
    expect(registrados, "o chrome não registrou ouvinte nenhum nas camadas").toContain("change");
    expect(aoMudar, "o ouvinte de `change` não foi registrado").toBeDefined();
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, upas: false } });
    camadas.push(camada("upas", "Propriedades rurais (UPAs)"));
    expect(camadaPorId("upas").visible).toBe(true); // ainda não avisada
    aoMudar?.();
    expect(camadaPorId("upas").visible).toBe(false);
  });

  it("o desmonte solta a assinatura: a store muda e nenhuma camada se mexe", () => {
    const desmontar = montar();
    desmontar();
    atualizar({ camadasVisiveis: { ...store.camadasVisiveis, rotas: false } });
    expect(camadaPorId("rotas").visible).toBe(true);
  });

  it("a legenda que falha ao carregar avisa o usuário e é tentada de novo na abertura seguinte", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let tentativas = 0;
    desmontes.push(montarChrome(view, host, {
      criarLegenda: async (v, c) => {
        if (++tentativas === 1) throw new Error("import falhou");
        legendaFalsa(v, c);
      },
    }));
    clicar('[data-acao="legenda"]');
    await vi.waitFor(() => expect(document.querySelector("[data-legenda]")!.textContent).toContain("Não foi possível carregar a legenda"));
    escape();
    clicar('[data-acao="legenda"]');
    await vi.waitFor(() => expect(document.querySelector("[data-legenda]")!.textContent).toContain("Rotas: cor por faixa"));
    expect(tentativas).toBe(2);
    expect(document.querySelector("[data-legenda]")!.textContent).not.toContain("Não foi possível");
    aviso.mockRestore();
  });

  it("o ouvinte de mudança de camadas sai ao FECHAR o popover, não só no desmonte", () => {
    const remove = vi.fn();
    (view.map!.layers as unknown as { on: unknown }).on = () => ({ remove });
    montar();
    clicar('[data-acao="camadas"]');
    expect(remove).not.toHaveBeenCalled();
    escape();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("abrir Camadas com o Mapa base já aberto mantém a lista viva: uma camada adicionada aparece", () => {
    let aoMudar: (() => void) | undefined;
    const removidos: number[] = [];
    (view.map!.layers as unknown as { on: unknown }).on = (_: string, fn: () => void) => {
      const id = removidos.length + (aoMudar ? 100 : 0);
      aoMudar = fn;
      return { remove: () => { removidos.push(id); if (aoMudar === fn) aoMudar = undefined; } };
    };
    montar();
    clicar('[data-acao="basemap"]');
    clicar('[data-acao="camadas"]');
    expect(document.querySelectorAll(".iea-popover-mapa")).toHaveLength(1);
    expect(aoMudar, "o ouvinte de camadas foi levado pelo fechamento do Mapa base").toBeDefined();
    camadas.push(camada("clusters", "Manchas de porte"));
    aoMudar!();
    expect(document.querySelector(".iea-popover-mapa")!.textContent).toContain("Manchas de porte");
    escape();
    expect(aoMudar).toBeUndefined(); // e sai ao fechar
  });

  it("a escala tem role para o aria-label ser anunciado", () => {
    montar();
    expect(host.querySelector('[data-controle="escala"]')!.getAttribute("role")).toBe("img");
  });

  it("camadas com listMode hide ficam fora da lista", () => {
    camadas.push({ ...camada("aux", "Auxiliar"), listMode: "hide" });
    montar();
    clicar('[data-acao="camadas"]');
    expect(document.querySelector(".iea-popover-mapa")!.textContent).not.toContain("Auxiliar");
  });

  it("segundo clique na âncora fecha o popover, e o foco volta à âncora ao fechar com Escape (C-9)", () => {
    montar();
    const botao = document.querySelector<HTMLElement>('[data-acao="camadas"]')!;
    botao.click();
    expect(document.querySelector(".iea-popover-mapa")).not.toBeNull();
    botao.click();
    expect(document.querySelector(".iea-popover-mapa")).toBeNull();
    botao.click();
    expect(document.activeElement).not.toBe(botao); // o foco entrou no popover
    escape();
    expect(document.querySelector(".iea-popover-mapa")).toBeNull();
    expect(document.activeElement).toBe(botao);
  });

  it("Camadas e Basemap não ficam abertos ao mesmo tempo", () => {
    montar();
    clicar('[data-acao="camadas"]');
    clicar('[data-acao="basemap"]');
    expect(document.querySelectorAll(".iea-popover-mapa")).toHaveLength(1);
    expect(document.querySelector(".iea-popover-mapa")!.textContent).toContain("Mapa claro de ruas");
  });

  it("o popover de Mapa base mostra uma miniatura por opção (claro, escuro, satélite, terreno, híbrido)", () => {
    montar();
    clicar('[data-acao="basemap"]');
    const opcoes = document.querySelectorAll(".iea-camada__botao[data-basemap]");
    expect(opcoes).toHaveLength(5);
    const chaves = [...opcoes].map((o) => (o as HTMLElement).dataset["basemap"]);
    expect(chaves.sort()).toEqual(["claro", "escuro", "hibrido", "satelite", "terreno"]);
    for (const o of opcoes) expect((o as HTMLElement).style.backgroundImage).toMatch(/^url\(/);
  });

  it("trocar o basemap atribui o basemap pedido à vista e diz qual está em uso", () => {
    montar();
    clicar('[data-acao="basemap"]');
    const escuro = document.querySelector<HTMLButtonElement>('[data-basemap="escuro"]')!;
    const claro = document.querySelector<HTMLButtonElement>('[data-basemap="claro"]')!;
    expect(escuro.getAttribute("aria-pressed")).toBe("true"); // cinza escuro em uso (id inicial da vista falsa)
    expect(escuro.textContent).toContain("Em uso");
    claro.click();
    expect(basemapClaro().id).toBeTruthy();
    expect(view.map!.basemap!.id).toBe(basemapClaro().id);
    expect(claro.getAttribute("aria-pressed")).toBe("true");
    expect(escuro.getAttribute("aria-pressed")).toBe("false");
  });

  it("a nota sobre o basemap seguir o tema da interface não existe mais (não é mais verdade)", () => {
    montar();
    clicar('[data-acao="basemap"]');
    expect(document.querySelector(".iea-popover-mapa")!.textContent).not.toContain("acompanhar o tema");
  });

  it("zoom e home agem na vista", () => {
    montar();
    clicar('[data-acao="zoom-mais"]');
    expect(goTo.mock.calls.at(-1)![0]).toEqual({ scale: 125_000 });
    clicar('[data-acao="zoom-menos"]');
    expect(goTo.mock.calls.at(-1)![0]).toEqual({ scale: 500_000 });
    clicar('[data-controle="home"]');
    expect(goTo.mock.calls.at(-1)![0]).toEqual({ tipo: "inicial" });
  });

  it("todo controle tem exatamente uma dica, com o texto certo, e é focável para a dica valer por teclado (C-9)", () => {
    montar();
    const seletor = '[data-acao], [data-controle="home"], [data-controle="escala"], [data-controle="coordenadas"]';
    const alvos = [...host.querySelectorAll<HTMLElement>(seletor)];
    expect(alvos.length).toBe(Object.keys(ROTULOS_CONTROLES_MAPA).length);
    const vistos = new Set<string>();
    for (const a of alvos) {
      expect(a.tabIndex, a.outerHTML).toBeGreaterThanOrEqual(0);
      const ids = (a.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
      expect(ids, a.outerHTML).toHaveLength(1);
      vistos.add(document.getElementById(ids[0]!)!.textContent ?? "");
    }
    expect([...vistos].sort()).toEqual(Object.values(DICAS_MAPA).sort());
  });

  it("o desmonte descarta as dicas, os nós e o popover aberto (nada órfão no body)", () => {
    const antes = document.querySelectorAll(".iea-dica").length;
    const desmontar = montar();
    expect(document.querySelectorAll(".iea-dica").length).toBe(antes + Object.keys(ROTULOS_CONTROLES_MAPA).length);
    clicar('[data-acao="camadas"]');
    desmontar();
    expect(document.querySelectorAll(".iea-dica").length).toBe(antes);
    expect(document.querySelector(".iea-popover-mapa")).toBeNull();
    expect(host.children).toHaveLength(0);
  });

  it("a escala mostra um valor redondo que cabe na barra", () => {
    montar();
    const rotulo = host.querySelector('[data-controle="escala"] .iea-escala__rotulo')!.textContent!;
    expect(rotulo).toMatch(/^\d+ (km|m)$/);
    expect(valorRedondo(5300)).toBe(5000);
    expect(valorRedondo(730)).toBe(500);
    expect(valorRedondo(2999)).toBe(2000);
    expect(valorRedondo(0)).toBe(0);
  });
});
