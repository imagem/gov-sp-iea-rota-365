import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_DISPONIVEL } from "../../src/auth/portalAuth";
import { TEXTO_SELO } from "../../src/ui/common/SeloSimulado";
import { ATRIBUICAO_OSM } from "../../src/ui/panels/provenienciaFicha";
import { aplicarIntencao } from "../../src/state/despacho";
import { atualizar, reiniciarStore, store } from "../../src/state/store";
import { montarShell, NOME_APLICACAO, PAGINA_PADRAO, TITULO_APP } from "../../src/ui/shell";
import { TITULO_OBRAS } from "../../src/ui/panels/ObrasPanel";
import { TITULO_RANKING } from "../../src/ui/panels/RankingPanel";
import { TITULO_CADEIAS } from "../../src/ui/panels/CadeiasPanel";
import { TITULO_APTIDAO } from "../../src/ui/panels/AptidaoPanel";
import { abrirProveniencia, TITULO_PROVENIENCIA } from "../../src/ui/panels/ProvenienciaPanel";

// O shell não usa Calcite, mas os painéis que ele referencia pelo título importam componentes Calcite, que não sobem
// no jsdom (o Lit lança ao anexar o shadow root). Só as DEFINIÇÕES são anuladas.
vi.mock("@esri/calcite-components/components/calcite-action", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-action-bar", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-action-group", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-button", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-panel", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-shell", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-shell-panel", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-combobox", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-combobox-item", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-input-text", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-label", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-option", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-select", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-switch", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-notice", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-slider", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-tooltip", () => ({}));
vi.mock("@esri/calcite-components/components/calcite-input", () => ({}));

const sistema = { claro: false, folhas: false, ouvintes: new Set<(ev: MediaQueryListEvent) => void>() };
const consulta = (q: string) =>
  ({
    get matches() {
      if (q.includes("max-width")) return sistema.folhas;
      return q.includes("light") ? sistema.claro : !sistema.claro;
    },
    media: q,
    addEventListener: (_: string, fn: (ev: MediaQueryListEvent) => void) => {
      if (q.includes("prefers-color-scheme")) sistema.ouvintes.add(fn);
    },
    removeEventListener: () => undefined,
  }) as unknown as MediaQueryList;
const virarSistema = (claro: boolean): void => {
  sistema.claro = claro;
  for (const fn of [...sistema.ouvintes]) fn({ matches: !claro } as MediaQueryListEvent);
};

let root: HTMLElement;
beforeEach(() => {
  sistema.claro = false;
  sistema.folhas = false;
  sistema.ouvintes.clear();
  vi.stubGlobal("matchMedia", consulta);
  window.matchMedia = consulta;
  atualizar({ tema: "sistema", selecionado: null, pagina: null, provenienciaAberta: false });
  sessionStorage.clear();
  document.head.querySelectorAll("link[data-teste-sdk]").forEach((l) => l.remove());
  for (const t of ["dark", "light"]) {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = `/assets/arcgis/esri/themes/${t}/main.css`;
    l.media = "not all";
    l.dataset["testeSdk"] = "";
    document.head.append(l);
  }
  document.documentElement.removeAttribute("data-tema");
  document.documentElement.classList.remove("calcite-mode-dark");
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById("app")!;
});

const acao = (n: string) => root.querySelector(`button[data-acao='${n}']`) as HTMLButtonElement;
const painel = () => root.querySelector(".iea-painel-esq") as HTMLElement | null;
const tituloDoPainel = () => painel()?.querySelector(".iea-painel-esq__titulo")?.textContent ?? null;
const painelVisivel = (): boolean => !!painel() && !painel()!.hidden;

describe("shell (§3.11): barra, trilha, janelas flutuantes, mapa, rodapé", () => {
  // EXCEÇÃO À NFR-206, declarada e repetida: a lista literal foi ESTENDIDA com `painelPanorama`
  // (V-006), nunca afrouxada. Continua nomeando cada contêiner e continua exigindo todos dentro do
  // shell. `painelRota` saiu junto com a página Rota A→B (2026-11-10).
  it("devolve os contêineres das oito páginas e da proveniência, todos dentro do shell", () => {
    const { mapContainer, painelEsq, painelPesos, painelPlano, painelCadeias, painelAcesso, painelClusters, painelAptidao, painelPanorama, painelDir } =
      montarShell(root);
    for (const c of [
      mapContainer,
      painelEsq,
      painelPesos,
      painelPlano,
      painelCadeias,
      painelAcesso,
      painelClusters,
      painelAptidao,
      painelPanorama,
      painelDir,
    ])
      expect(root.contains(c)).toBe(true);
  });

  // X-008 continua: o assistente é SOBREPOSIÇÃO, não página — não entra na trilha. O que mudou (2026-11-10)
  // é de onde ele é chamado. Na barra ele era um ícone entre tema, sino e usuário, que são controles de
  // conta e de aparência; o assistente não é nenhum dos dois. Agora é um botão flutuante sobre o mapa.
  it("o assistente é chamado por um botão flutuante sobre o mapa, fora da barra e fora da trilha (X-008)", () => {
    const { botaoAssistente, trilha, mapContainer } = montarShell(root);
    expect(botaoAssistente.dataset["acao"]).toBe("assistente");
    expect(botaoAssistente.getAttribute("aria-label")).toBe("Assistente");
    expect(trilha.contains(botaoAssistente), "o botão foi parar na trilha das páginas").toBe(false);
    expect(root.querySelector("header")?.contains(botaoAssistente), "o botão voltou para o tripleto").toBe(false);
    expect(mapContainer.contains(botaoAssistente), "o botão não está sobre o mapa").toBe(true);
    expect(botaoAssistente.classList.contains("iea-assistente-fab")).toBe(true);
  });

  it("a Rota A→B saiu da trilha (2026-11-10): nenhum ícone a abre", () => {
    montarShell(root);
    expect(root.querySelector('[data-acao="rota"]'), "o ícone da Rota A→B voltou à trilha").toBeNull();
  });

  it("a trilha ganhou o botão do Panorama, e ele abre a página sem mexer nas outras", () => {
    montarShell(root);
    const botao = acao("panorama");
    expect(botao, "o ícone do Panorama não está na trilha").not.toBeNull();
    expect(botao.getAttribute("aria-pressed")).toBe("false");
    botao.click();
    expect(tituloDoPainel()).toBe("Panorama da regional");
    expect(botao.getAttribute("aria-pressed")).toBe("true");
    // E ele alterna como os outros: clicar de novo fecha.
    botao.click();
    expect(painelVisivel()).toBe(false);
  });

  it("é síncrono: o selo já está na barra antes de o mapa existir (R-BOOT, C-1)", () => {
    montarShell(root);
    expect(root.querySelector(".iea-selo")).not.toBeNull();
    expect(root.querySelector(".iea-selo")?.textContent).toBe(TEXTO_SELO);
  });

  // 2026-11-23: a faixa de créditos sobre o mapa (selo, vintage, atribuição) saiu. O selo foi para a barra
  // superior, ao lado de "Ver introdução"; a vintage do LUPA já vive na ficha de cada página (C-2) e a atribuição do
  // OpenStreetMap (ODbL, C-14) passou para o texto da introdução, que o mesmo botão reabre.
  it("o mapa não carrega mais faixa de créditos, nem chip de vintage, nem atribuição (2026-11-23)", () => {
    const { mapContainer } = montarShell(root);
    expect(mapContainer.querySelector(".iea-creditos")).toBeNull();
    expect(root.querySelector(".iea-atribuicao")).toBeNull();
    expect(root.querySelector("iea-vintage-chip")).toBeNull();
  });

  it("a atribuição do OpenStreetMap e a vintage do LUPA continuam ao alcance: estão na introdução (C-2, C-14)", () => {
    montarShell(root);
    const intro = root.querySelector(".iea-splash")?.textContent ?? "";
    expect(intro).toContain(ATRIBUICAO_OSM);
    expect(intro).toMatch(/LUPA 2016\/17/);
  });

  it("há só um selo, na barra superior, colado ao botão de introdução, sem controle (C-1)", () => {
    const { mapContainer } = montarShell(root);
    const selos = [...root.querySelectorAll(".iea-selo")];
    expect(selos.length).toBe(1);
    const selo = selos[0]!;
    expect(selo.closest("header.iea-topo"), "o selo tem de morar na barra superior").not.toBeNull();
    expect(mapContainer.contains(selo), "o selo saiu de cima do mapa").toBe(false);
    const ajuda = root.querySelector<HTMLElement>('[data-acao="ajuda"]');
    expect(ajuda, "botão Ver introdução").not.toBeNull();
    expect(selo.nextElementSibling?.firstElementChild, "o selo vem imediatamente antes do botão de introdução").toBe(ajuda);
    expect(selo.querySelector("button, a, [tabindex]")).toBeNull();
  });

  it("há um ícone na trilha para cada página — e nenhum para a proveniência (2026-11-10)", () => {
    montarShell(root);
    for (const n of ["obras", "pesos", "ranking", "plano", "cadeias", "acesso", "clusters", "aptidao", "panorama"]) {
      expect(acao(n), `trilha sem ícone de ${n}`).not.toBeNull();
      expect(acao(n).tagName).toBe("BUTTON");
    }
    expect(root.querySelector('[data-acao="proveniencia"]'), "o ícone da proveniência voltou à trilha").toBeNull();
  });

  it("a página inicial são as obras de perenização: nasce aberta, e os outros ícones permanecem recolhidos", () => {
    montarShell(root);
    expect(store.pagina).toBe(PAGINA_PADRAO);
    expect(painelVisivel()).toBe(true);
    expect(tituloDoPainel()).toBe(TITULO_OBRAS);
    expect(acao("obras").getAttribute("aria-pressed")).toBe("true");
    for (const n of ["pesos", "ranking", "plano", "cadeias", "acesso", "clusters", "aptidao"]) {
      expect(acao(n).getAttribute("aria-pressed"), `${n} deveria estar recolhido`).toBe("false");
    }
  });

  it("só uma página fica visível por vez; abrir uma troca a que estava visível", () => {
    montarShell(root);
    acao("ranking").click();
    expect(tituloDoPainel()).toBe(TITULO_RANKING);
    expect(painelVisivel()).toBe(true);
    acao("cadeias").click();
    expect(tituloDoPainel()).toBe(TITULO_CADEIAS);
    // só um corpo de painel na tela: o conteúdo do Ranking saiu, não ficou um segundo nó visível ao lado.
    expect(root.querySelectorAll(".iea-painel-esq").length).toBe(1);
  });

  it("fechar o painel pelo botão X zera a página e desmarca o ícone da trilha", () => {
    montarShell(root);
    expect(store.pagina).toBe("obras");
    const fechar = painel()!.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!;
    fechar.click();
    expect(store.pagina).toBeNull();
    expect(painelVisivel()).toBe(false);
    expect(acao("obras").getAttribute("aria-pressed")).toBe("false");
  });

  it("fechar o painel com uma lente acesa (sem a Proveniência) sai da lente, restaura os filtros anteriores e fecha o painel de vez", () => {
    montarShell(root);
    atualizar({ pagina: "pesos" });
    const filtrosDoUsuario = store.filtros;
    aplicarIntencao("corredores-criticos");
    expect(store.pagina).toBe("ranking");
    expect(store.lenteAtiva).toBe("prioridade-critica");
    expect(store.filtros.classes).toEqual(["Crítica"]); // a lente realmente mexeu em algo
    const fechar = painel()!.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!;
    fechar.click();
    expect(store.lenteAtiva).toBeNull();
    // I2 (revisão final): o × sempre fecha o painel de vez — `sairDaLente()` já restaurou os filtros e a
    // página de antes da lente, mas o último passo de `fecharAtual` zera `pagina` de novo, então o painel
    // não reabre na página anterior.
    expect(store.pagina).toBeNull();
    expect(store.filtros).toEqual(filtrosDoUsuario); // os filtros que a lente tinha mexido voltaram
    expect(painelVisivel()).toBe(false); // o painel realmente fechou, não só "pagina" ficou null por acaso
  });

  it("uma lente acesa com a Proveniência aberta por cima fecha a Proveniência na hora (I1) e o × depois fecha o painel de vez (I2)", () => {
    // A barra de lentes fica sempre visível, independente do painel: uma lente pode acender com a Proveniência
    // já aberta. Antes da revisão final isso deixava `pagina` setado E `provenienciaAberta: true` ao mesmo
    // tempo — a lente acendia na barra mas sua página nunca aparecia, porque `sincronizarPainel` dá
    // prioridade à Proveniência (glitch de exibição, I1). Agora a invariante mora em `escreverCampos`
    // (store.ts): a Proveniência fecha no MESMO instante em que o despacho da lente escreve `pagina`.
    montarShell(root);
    const filtrosDoUsuario = store.filtros;
    // Sem ícone na trilha desde 2026-11-10: a ficha é aberta pelo ESTADO, que é o caminho que sobrou (e o
    // único que a invariante I1 de `escreverCampos` sempre governou — o botão só escrevia estes dois campos).
    atualizar({ pagina: null, provenienciaAberta: true });
    expect(store.provenienciaAberta).toBe(true);
    aplicarIntencao("corredores-criticos");
    expect(store.lenteAtiva).toBe("prioridade-critica");
    expect(store.filtros.classes).toEqual(["Crítica"]); // a lente realmente mexeu em algo
    expect(store.provenienciaAberta).toBe(false); // o glitch não existe mais: fechou já ao acender a lente
    expect(store.pagina).toBe("ranking");
    expect(tituloDoPainel()).toBe(TITULO_RANKING); // e a página da lente realmente aparece no painel
    const fechar = painel()!.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!;
    fechar.click();
    expect(store.lenteAtiva).toBeNull();
    expect(store.filtros).toEqual(filtrosDoUsuario); // RESTAURADO de verdade, não só o aceso apagado
    expect(store.provenienciaAberta).toBe(false);
    expect(store.pagina).toBeNull(); // I2: o × fecha o painel de vez, não volta a mostrar a página da lente
    expect(painelVisivel()).toBe(false);
  });

  it("o estado de página na store movimenta o painel: lentes trocam de página sem tocar na trilha", () => {
    montarShell(root);
    atualizar({ pagina: "aptidao" });
    expect(painelVisivel()).toBe(true);
    expect(tituloDoPainel()).toBe(TITULO_APTIDAO);
    expect(acao("aptidao").getAttribute("aria-pressed")).toBe("true");
  });

  it("tema: o botão alterna claro/escuro e o atributo data-tema espelha", () => {
    montarShell(root);
    expect(temaEfetivoNoHtml()).toBe("escuro");
    const b = root.querySelector("button[data-acao='tema']") as HTMLButtonElement;
    b.click();
    expect(temaEfetivoNoHtml()).toBe("claro");
    b.click();
    expect(temaEfetivoNoHtml()).toBe("escuro");
  });

  it("tema por sistema: sem preferência explícita, segue prefers-color-scheme", () => {
    montarShell(root);
    virarSistema(true);
    expect(temaEfetivoNoHtml()).toBe("claro");
    virarSistema(false);
    expect(temaEfetivoNoHtml()).toBe("escuro");
  });

  it("em tablet retrato (max-width 900), o shell marca o modo folhas", () => {
    sistema.folhas = true;
    montarShell(root);
    expect((root.querySelector(".iea-shell") as HTMLElement).dataset["modo"]).toBe("folhas");
  });

  // Sem `contentinfo` desde 2026-11-10 e sem a faixa de créditos desde 2026-11-23: o que sobrou de landmark é o
  // banner (com o selo), a região do mapa e as zonas de cada página.
  it("landmarks: banner com título, região do mapa nomeada, nada de rodapé nem créditos", () => {
    const { mapContainer } = montarShell(root);
    expect(root.querySelector("header h1")?.textContent).toBe(TITULO_APP);
    expect(root.querySelector(".iea-marca__logo--escuro")?.getAttribute("alt")).toBe(NOME_APLICACAO);
    expect(root.querySelector("footer"), "o rodapé de largura inteira voltou").toBeNull();
    expect(mapContainer.querySelector(".iea-creditos")).toBeNull();
    expect(mapContainer.getAttribute("aria-label")).toBe("Mapa da regional");
  });

  it("nenhum ancestral de um selo está hidden ou aria-hidden (C-1)", () => {
    montarShell(root);
    for (const selo of root.querySelectorAll(".iea-selo")) {
      for (let e: Element | null = selo; e !== null; e = e.parentElement) {
        expect(e.hasAttribute("hidden")).toBe(false);
        expect(e.getAttribute("aria-hidden")).not.toBe("true");
      }
    }
  });

  it("o CSS nunca esconde .iea-selo (display:none, visibility:hidden, opacity:0)", () => {
    const css = readFileSync("src/styles/app.css", "utf8") + readFileSync("src/styles/tokens.css", "utf8");
    const regras = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes("iea-selo"));
    expect(regras.length).toBeGreaterThan(0);
    for (const [, , corpo] of regras) {
      expect(corpo).not.toMatch(/display\s*:\s*none/);
      expect(corpo).not.toMatch(/visibility\s*:\s*hidden/);
      expect(corpo).not.toMatch(/opacity\s*:\s*0(?![.\d])/);
    }
  });

  it("o painel tem cabeçalho com título dinâmico e botão fechar, sem arrastar nem colapsar", () => {
    montarShell(root);
    const p = painel()!;
    expect(p.querySelector(".iea-painel-esq__cab")).not.toBeNull();
    expect(tituloDoPainel()).toBe(TITULO_OBRAS);
    expect(p.querySelector('[data-acao="fechar"]')).not.toBeNull();
    // nenhum vestígio de arrastar, redimensionar ou colapsar: a mecânica inteira que a janela antiga tinha.
    expect(p.querySelector("[data-colapsada]")).toBeNull();
    expect(p.hasAttribute("data-colapsada")).toBe(false);
    expect(p.querySelector(".iea-janela__resize")).toBeNull();
    acao("ranking").click();
    expect(tituloDoPainel()).toBe(TITULO_RANKING); // o título muda com a página mostrada, é o MESMO cabeçalho
  });

  // A ficha PERDEU os dois botões que a abriam (ícone da trilha e botão do rodapé), mas não perdeu a ficha:
  // ela segue montada e governada por `store.provenienciaAberta`, com o mesmo conteúdo. Este teste é o que
  // garante que a remoção foi dos pontos de entrada, e não da capacidade — e é o contrato de que o despacho
  // por intenção continua tendo para onde abrir.
  it("a proveniência continua montada e abre pelo estado, sem botão na moldura", () => {
    montarShell(root);
    expect(root.querySelector('[data-acao="proveniencia"]'), "o ícone voltou à trilha").toBeNull();
    expect(store.provenienciaAberta).toBe(false);
    // `abrirProveniencia()` é o que sobrou como porta: expande o painel E força a pintura da ficha. Era o que
    // o botão do rodapé chamava — o botão morreu, a função pública não.
    abrirProveniencia();
    expect(store.provenienciaAberta).toBe(true);
    expect(painelVisivel()).toBe(true);
    expect(tituloDoPainel()).toBe(TITULO_PROVENIENCIA);
    expect(root.textContent).toContain("Proveniência por camada");
    atualizar({ provenienciaAberta: false });
    expect(painelVisivel()).toBe(false);
  });

  it("definirAoMostrarRanking liga o gancho: é chamado toda vez que o Ranking fica visível, inclusive a primeira", () => {
    const shell = montarShell(root);
    let chamadas = 0;
    shell.definirAoMostrarRanking(() => {
      chamadas++;
    });
    acao("ranking").click(); // primeira vez que o Ranking fica visível depois de ligar o gancho
    expect(chamadas).toBe(1);
    acao("cadeias").click(); // sai do Ranking: não chama de novo
    expect(chamadas).toBe(1);
    acao("ranking").click(); // volta ao Ranking: chama de novo
    expect(chamadas).toBe(2);
  });

  it("abrir uma página fecha a Proveniência, e abrir a Proveniência fecha a página", () => {
    montarShell(root);
    atualizar({ pagina: "ranking" });
    expect(store.provenienciaAberta).toBe(false);
    atualizar({ pagina: null, provenienciaAberta: true });
    expect(store.pagina).toBeNull();
    expect(store.provenienciaAberta).toBe(true);
    // E o caminho de volta: abrir uma página fecha a ficha, que é a outra metade da exclusão mútua.
    atualizar({ pagina: "ranking" });
    expect(store.provenienciaAberta).toBe(false);
  });

  it("o splash aparece ao montar o shell, e o botão de ajuda do tripleto reabre depois de fechado", async () => {
    const raiz = document.createElement("div");
    document.body.append(raiz);
    montarShell(raiz);
    const splash = raiz.querySelector<HTMLElement>(".iea-splash")!;
    if (AUTH_DISPONIVEL) {
      // Com credenciais, a abertura é a janela de credenciamento; a introdução só abre pelo botão de ajuda.
      expect(splash.hidden).toBe(true);
      await vi.waitFor(() => expect(raiz.querySelector<HTMLElement>(".iea-credencial")?.hidden).toBe(false));
      raiz.querySelector<HTMLButtonElement>('.iea-credencial button[data-via="publico"]')!.click();
      expect(raiz.querySelector<HTMLElement>(".iea-credencial")!.hidden).toBe(true);
      raiz.querySelector<HTMLButtonElement>('[data-acao="ajuda"]')!.click();
      expect(splash.hidden).toBe(false);
      return;
    }
    expect(splash.hidden).toBe(false);
    splash.querySelector<HTMLButtonElement>('[data-acao="pular"]')!.click();
    expect(splash.hidden).toBe(true);
    raiz.querySelector<HTMLButtonElement>('[data-acao="ajuda"]')!.click();
    expect(splash.hidden).toBe(false);
  });

  it("o popover do usuário não cita Knowledge nem Network Analysis", () => {
    const raiz = document.createElement("div");
    document.body.append(raiz);
    montarShell(raiz);
    const pop = raiz.querySelector<HTMLElement>('[aria-label="Usuário"]');
    expect(pop?.textContent ?? "").not.toMatch(/Knowledge|Network Analysis/);
    expect(raiz.querySelector(".iea-analises")).toBeNull();
  });

  it("o chip de acesso mora na barra com credenciais, e não existe sem elas (O-002)", () => {
    const raiz = document.createElement("div");
    document.body.append(raiz);
    montarShell(raiz);
    const chip = raiz.querySelector<HTMLElement>(".iea-topo .iea-chip-acesso");
    if (AUTH_DISPONIVEL) {
      expect(chip, "com login possível, a barra diz em que caminho a pessoa está").not.toBeNull();
      expect(chip!.dataset["acesso"]).toBe("publico");
    } else {
      expect(chip, "sem as duas variáveis não há UI de login nenhuma").toBeNull();
    }
  });
});

function temaEfetivoNoHtml(): "claro" | "escuro" {
  const t = document.documentElement.getAttribute("data-tema");
  return t === "claro" ? "claro" : "escuro";
}

describe("shell: isolamento de estado", () => {
  it("remontar não lança quando o root é substituído e a store é tocada em seguida", () => {
    montarShell(root);
    reiniciarStore();
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById("app")!;
    expect(() => {
      montarShell(root);
      atualizar({ tema: "escuro" });
      atualizar({ tema: "claro" });
    }).not.toThrow();
  });
});

// Orientação do Raul (2026-11): filtros à esquerda, resultados à direita (recolhe), tabelas embaixo. As páginas
// migram uma a uma: a que pede zonas ao shell ganha as três; as outras continuam no painel único de sempre.
describe("shell: layout em três zonas", () => {
  const zonaDir = () => root.querySelector<HTMLElement>(".iea-zona--dir")!;
  const zonaBaixo = () => root.querySelector<HTMLElement>(".iea-zona--baixo")!;
  const mapa = () => root.querySelector<HTMLElement>(".iea-mapa")!;
  const corpoDoPainel = () => painel()!.querySelector<HTMLElement>(".iea-painel-esq__corpo")!;

  it("página sem zonas: só o painel da esquerda, na largura de sempre", () => {
    montarShell(root);
    expect(painelVisivel()).toBe(true);
    expect(zonaDir().hidden).toBe(true);
    expect(zonaBaixo().hidden).toBe(true);
    expect(mapa().dataset["painelEsq"]).toBeUndefined();
    expect(mapa().dataset["zonaDir"]).toBeUndefined();
  });

  it("página com zonas: resultados à direita, tabela embaixo, filtros num painel estreito; trocar de página as esconde", () => {
    const s = montarShell(root);
    const z = s.zonasDaPagina("aptidao", { resultados: "Matriz e distribuição", tabela: "Propriedades da seleção" });
    acao("aptidao").click();
    expect(tituloDoPainel()).toBe(TITULO_APTIDAO);
    expect(corpoDoPainel().firstElementChild).toBe(s.painelAptidao);
    expect(zonaDir().hidden).toBe(false);
    expect(zonaDir().querySelector(".iea-zona__titulo")!.textContent).toBe("Matriz e distribuição");
    expect(zonaDir().contains(z.resultados)).toBe(true);
    expect(zonaBaixo().hidden).toBe(false);
    expect(zonaBaixo().contains(z.tabela)).toBe(true);
    expect(mapa().dataset["painelEsq"]).toBe("estreito");
    expect(mapa().dataset["zonaDir"]).toBe("aberta");
    expect(mapa().dataset["zonaBaixo"]).toBe("aberta");

    acao("obras").click();
    expect(zonaDir().hidden).toBe(true);
    expect(zonaBaixo().hidden).toBe(true);
    expect(mapa().dataset["painelEsq"]).toBeUndefined();
    expect(mapa().dataset["zonaDir"]).toBeUndefined();
  });

  it("pedir as zonas duas vezes devolve os mesmos contêineres (a página monta uma vez, mas o shell não pode duplicar)", () => {
    const s = montarShell(root);
    const a = s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    const b = s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    expect(b.resultados).toBe(a.resultados);
    expect(b.tabela).toBe(a.tabela);
  });

  it("o × fecha as três zonas juntas", () => {
    const s = montarShell(root);
    s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    acao("aptidao").click();
    painel()!.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!.click();
    expect(painelVisivel()).toBe(false);
    expect(zonaDir().hidden).toBe(true);
    expect(zonaBaixo().hidden).toBe(true);
  });

  it("recolher uma zona fica marcado no mapa, para os controles e os créditos acompanharem", () => {
    const s = montarShell(root);
    s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    acao("aptidao").click();
    zonaDir().querySelector<HTMLButtonElement>('[data-acao="recolher"]')!.click();
    expect(mapa().dataset["zonaDir"]).toBe("recolhida");
    zonaBaixo().querySelector<HTMLButtonElement>('[data-acao="recolher"]')!.click();
    expect(mapa().dataset["zonaBaixo"]).toBe("recolhida");
  });

  // Pedido do usuário (2026-11-23): nos Clusters a lista embaixo não corre até a borda da tela; para no limite da coluna
  // de resultados, que desce até o pé do mapa. A página escolhe; as outras seguem com a tabela larga.
  it("a página pode pedir a tabela só até a coluna de resultados; o mapa marca isso enquanto ela está aberta", () => {
    const s = montarShell(root);
    s.zonasDaPagina("clusters", { resultados: "R", tabela: "T" }, { tabela: "ate-resultados" });
    s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    acao("clusters").click();
    expect(mapa().dataset["tabela"]).toBe("ate-resultados");
    acao("aptidao").click();
    expect(mapa().dataset["tabela"], "a outra página volta à tabela larga").toBeUndefined();
    acao("clusters").click();
    painel()!.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!.click();
    expect(mapa().dataset["tabela"], "sem zonas na tela, sem marca").toBeUndefined();
  });

  it("o CSS encurta a tabela até a coluna de resultados e estica a coluna até o pé do mapa", () => {
    const css = readFileSync("src/styles/app.css", "utf8");
    expect(css).toMatch(/\.iea-mapa\[data-tabela="ate-resultados"\] \.iea-zona--baixo \{[^}]*right: calc\(var\(--espaco-3\) \+ var\(--ocupa-dir\)\)/);
    expect(css).toMatch(/\.iea-mapa\[data-tabela="ate-resultados"\] \.iea-zona--dir \{[^}]*bottom: var\(--espaco-3\)/);
  });

  it("modo folhas (tablet retrato): sem zonas sobre o mapa; resultados e tabela entram no painel, depois dos filtros", () => {
    sistema.folhas = true;
    const s = montarShell(root);
    const z = s.zonasDaPagina("aptidao", { resultados: "R", tabela: "T" });
    acao("aptidao").click();
    expect(zonaDir().hidden).toBe(true);
    expect(zonaBaixo().hidden).toBe(true);
    const filhos = [...corpoDoPainel().children];
    expect(filhos[0]).toBe(s.painelAptidao);
    expect(filhos.some((f) => f.contains(z.resultados))).toBe(true);
    expect(filhos.some((f) => f.contains(z.tabela))).toBe(true);
    expect(filhos.findIndex((f) => f.contains(z.resultados))).toBeLessThan(filhos.findIndex((f) => f.contains(z.tabela)));
  });
});

describe("shell: página Relações (D-061)", () => {
  const NOS = "https://saopaulo.exemplo/server/rest/services/Hosted/iea_relacoes_nos/FeatureServer/0";
  const ARESTAS = "https://saopaulo.exemplo/server/rest/services/Hosted/iea_relacoes_arestas/FeatureServer/0";
  const PAGINAS_DE_HOJE = ["obras", "interdicao", "pesos", "ranking", "plano", "cadeias", "acesso", "clusters", "aptidao", "panorama"];
  const trilhaDePaginas = () => [...root.querySelectorAll<HTMLButtonElement>(".iea-trilha__grupo:not(.iea-trilha__grupo--fim) button[data-acao]")].map((b) => b.dataset["acao"]);

  beforeEach(() => {
    vi.stubEnv("VITE_RELACOES_NOS_URL", NOS);
    vi.stubEnv("VITE_RELACOES_ARESTAS_URL", ARESTAS);
    vi.stubEnv("VITE_RELACOES_FONTE", "");
    history.replaceState(null, "", "/");
    reiniciarStore();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    history.replaceState(null, "", "/");
    reiniciarStore();
  });

  it("sem sessão, o ícone de Relações não existe e a trilha é a de hoje", () => {
    montarShell(root);
    expect(acao("relacoes")).toBeNull();
    expect(trilhaDePaginas()).toEqual(PAGINAS_DE_HOJE);
  });

  it("com a sessão confirmada, o ícone aparece no fim da trilha, sem recarregar", () => {
    const s = montarShell(root);
    s.aplicarAcessoRelacoes(true);
    expect(trilhaDePaginas()).toEqual([...PAGINAS_DE_HOJE, "relacoes"]);
    acao("relacoes").click();
    expect(store.pagina).toBe("relacoes");
  });

  it("perdida a liberação com a página aberta, o ícone some e a página fecha", () => {
    const s = montarShell(root);
    s.aplicarAcessoRelacoes(true);
    atualizar({ pagina: "relacoes" });
    s.aplicarAcessoRelacoes(false);
    expect(acao("relacoes")).toBeNull();
    expect(store.pagina).toBeNull();
  });

  it("sem liberação, a página não abre nem por fora (lente, assistente, URL)", () => {
    montarShell(root);
    atualizar({ pagina: "relacoes" });
    expect(store.pagina).toBeNull();
  });

  it("?rel= sem sessão não abre; com a sessão confirmada abre no caminho da URL", () => {
    history.replaceState(null, "", "/?rel=REG,CAD-leite&relf=Grande:30-60");
    const s = montarShell(root);
    expect(store.pagina).not.toBe("relacoes");
    s.aplicarAcessoRelacoes(true);
    expect(store.pagina).toBe("relacoes");
    expect(store.consultaRelacoes).toEqual(["REG", "CAD-leite"]);
    expect(store.filtroRelacoes).toEqual({ porte: "Grande", faixa: "30-60" });
  });

  it("aberta com as zonas, o painel da esquerda fica largo (o grafo é o assunto)", () => {
    const s = montarShell(root);
    s.zonasDaPagina("relacoes", { resultados: "Relações: nó selecionado", tabela: "Propriedades relacionadas" });
    s.aplicarAcessoRelacoes(true);
    acao("relacoes").click();
    expect(root.querySelector<HTMLElement>(".iea-mapa")!.dataset["painelEsq"]).toBe("largo");
    expect(root.querySelector(".iea-painel-esq__corpo")!.firstElementChild).toBe(s.painelRelacoes);
  });
});
