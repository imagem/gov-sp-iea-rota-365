/*
 * O painel de Interdição de vias: o que o gestor vê e faz.
 *
 * O cálculo (desvio, isolamento, via física, sem rastro) é coberto em `tests/domain/interdicao.test.ts`. Aqui entra o
 * que só existe na tela: a página abre JÁ com a pior via simulada, a lista de vias vem ordenada, o clique troca a via, a
 * propriedade escolhida desenha o desvio, os pedidos de outros painéis são atendidos (também os que chegam antes de o
 * painel existir), e nada é examinado enquanto a página está fechada.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import { candidatosCriticos, type ResultadoInterdicao } from "../../src/domain/interdicao";
import type { CenarioServido } from "../../src/domain/types";
import { pedirInterdicao, tomarPedido } from "../../src/state/interdicaoPedido";
import { corredoresDe } from "../../src/state/malha";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import {
  N_PROPRIEDADES,
  linhasDoCsv,
  minutos,
  montarInterdicaoPanel,
  type DadosDoMapaInterdicao,
  type FonteDoPainelInterdicao,
} from "../../src/ui/panels/InterdicaoPanel";

// O painel recebe o cenário por opção: `cenarioAtual` GERARIA o cenário no navegador se nada estivesse carregado.
vi.mock("../../src/data/repository", async (original) => ({
  ...(await original<typeof import("../../src/data/repository")>()),
  cenarioAtual: vi.fn(() => {
    throw new Error("cenarioAtual chamado");
  }),
}));

/** Poucas vias por teste: cada simulação custa ~25 ms e a suíte monta o painel dezenas de vezes. */
const N_VIAS = 12;

let cenario: CenarioServido;
let fonte: FonteDoPainelInterdicao;
let viaCritica: readonly string[];
let viaSemUso: string;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
  fonte = { segmentos: cenario.segmentos, nos: cenario.nos, upas: cenario.upas };
  viaCritica = candidatosCriticos(corredoresDe(fonte), fonte.segmentos, 1)[0]!.segIds;
  viaSemUso = cenario.segmentos.find((s) => s.nUpas === 0 && s.upasAtendidas.length === 0)!.id;
});

let raiz: HTMLElement;
let mapa: (DadosDoMapaInterdicao | null)[];
let enquadrou: unknown[];
let desmontar: (() => void) | undefined;

const montar = (extra: Partial<Parameters<typeof montarInterdicaoPanel>[1]> = {}): void => {
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  enquadrou = [];
  desmontar = montarInterdicaoPanel(raiz, {
    cenario: fonte,
    candidatos: N_VIAS,
    agendar: (fn) => fn(),
    aoAtualizarMapa: (d) => mapa.push(d),
    aoEnquadrar: (p) => enquadrou.push(p),
    ...extra,
  });
};

beforeEach(() => {
  localStorage.clear();
  reiniciarStore();
  definirCenario(cenario.segmentos);
  tomarPedido(); // um pedido pendente de um teste não pode vazar para o seguinte
  atualizar({ pagina: "interdicao" });
});
afterEach(() => {
  desmontar?.();
  desmontar = undefined;
});

const vias = (): HTMLElement[] => [...raiz.querySelectorAll<HTMLElement>("[data-via]")];
const propriedades = (): HTMLElement[] => [...raiz.querySelectorAll<HTMLElement>("[data-propriedade]")];
/** A linha da tabela de afetadas: o botão é só o código; o efeito e os tempos estão nas outras células. */
const linhaDe = (p: HTMLElement): string => p.closest("tr")?.textContent ?? "";
const cartao = (c: string): string => raiz.querySelector(`[data-campo="${c}"]`)?.textContent ?? "";
const titulo = (): string => raiz.querySelector(".iea-interd__resultado .iea-interd__titulo")?.textContent ?? "";
const ultimoMapa = (): DadosDoMapaInterdicao | null => mapa.at(-1) ?? null;
const isoladasDaLinha = (l: HTMLElement): number => Number(/^(\d[\d.]*) propriedade/.exec(l.textContent?.replace(/^\d+/, "").trim() ?? "")?.[1]?.replace(/\./g, "") ?? 0);

describe("a página abre com a resposta, sem nenhum clique", () => {
  it("lista as vias examinadas e já simula a pior delas", () => {
    montar();
    expect(vias().length).toBeGreaterThan(0);
    expect(titulo()).toMatch(/^Via fechada: /);
    expect(cartao("isoladas")).toMatch(/\d/);
    expect(raiz.querySelector('[aria-pressed="true"][data-via]')).not.toBeNull();
  });

  it("a via simulada aparece no mapa, com as propriedades afetadas", () => {
    montar();
    const d = ultimoMapa()!;
    expect(d.interditadas.length).toBeGreaterThan(0);
    expect(d.isoladas.length + d.desviadas.length).toBeGreaterThan(0);
    // Propriedade é polígono (lista de anéis de [lon, lat]), nunca um ponto solto.
    for (const aneis of [...d.isoladas, ...d.desviadas]) {
      expect(aneis.length).toBeGreaterThan(0);
      for (const anel of aneis) for (const par of anel) expect(par).toHaveLength(2);
    }
    expect(d.propriedades.length).toBeGreaterThan(0);
    expect(d.rotas.length).toBeGreaterThan(0);
    expect(d.caminho).toBeNull();
  });

  it("enquadra a via junto com as propriedades afetadas, não só os 270 m da via", () => {
    montar();
    const paths = enquadrou.at(-1) as unknown[][];
    expect(paths.length).toBeGreaterThanOrEqual(2);
  });

  it("a lista vem do pior para o menos pior: propriedades isoladas em ordem não crescente", () => {
    montar();
    const n = vias().map((v) => isoladasDaLinha(v));
    expect(n.length).toBeGreaterThan(1);
    for (let i = 1; i < n.length; i++) expect(n[i]!).toBeLessThanOrEqual(n[i - 1]!);
  });

  it("a produção exibida leva o chip de vintage do LUPA (C-2)", () => {
    montar();
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
  });
});

describe("o grafo de quem fica isolado", () => {
  it("aparece no resultado da via simulada, com um nó da via e ao menos uma propriedade", () => {
    montar();
    const g = raiz.querySelector(".iea-interd__resultado .iea-grafo-iso");
    expect(g).not.toBeNull();
    expect(g!.querySelectorAll("g[data-no='via']")).toHaveLength(1);
    expect(g!.querySelectorAll("g[data-tipo='Propriedade']").length).toBeGreaterThan(0);
  });

  it("tem moldura com zoom (o componente interativo, D-061)", () => {
    montar();
    const g = raiz.querySelector(".iea-interd__resultado .iea-grafo-iso")!;
    for (const a of ["ampliar", "reduzir", "enquadrar"]) expect(g.querySelector(`button[data-acao="${a}"]`), a).not.toBeNull();
  });

  it("sem a página Relações liberada, não há 'Abrir em Relações'", () => {
    montar({ relacoesLiberadas: false });
    expect(raiz.querySelector("[data-acao='abrir-relacoes']")).toBeNull();
  });

  it("liberada: 'Abrir em Relações' leva ao corredor simulado", () => {
    montar({ relacoesLiberadas: true });
    raiz.querySelector<HTMLButtonElement>("[data-acao='abrir-relacoes']")!.click();
    expect(store.pagina).toBe("relacoes");
    expect(store.consultaRelacoes[0]).toBe("REG");
    expect(store.consultaRelacoes[1]).toMatch(/^COR-/);
  });

  it("some junto com o resultado ao limpar a via", () => {
    montar();
    raiz.querySelector<HTMLElement>('[data-acao="limpar"]')!.click();
    expect(raiz.querySelector(".iea-grafo-iso")).toBeNull();
  });
});

describe("nada é examinado com a página fechada", () => {
  it("montado fora da página, o painel espera: sem vias, sem mapa", () => {
    atualizar({ pagina: null });
    montar();
    expect(vias()).toHaveLength(0);
    expect(titulo()).toBe("Efeito da interdição");
  });

  it("ao abrir a página o exame começa e a pior via é simulada", () => {
    atualizar({ pagina: null });
    montar();
    atualizar({ pagina: "interdicao" });
    expect(vias().length).toBeGreaterThan(0);
    expect(titulo()).toMatch(/^Via fechada: /);
  });

  it("fechar a página apaga a sobreposição do mapa", () => {
    montar();
    expect(ultimoMapa()).not.toBeNull();
    atualizar({ pagina: null });
    expect(ultimoMapa()).toBeNull();
  });

  it("desmontar cancela o exame em andamento e esvazia o mapa", () => {
    const fila: (() => void)[] = [];
    montar({ agendar: (fn) => void fila.push(fn) });
    expect(vias()).toHaveLength(0); // o primeiro lote só roda quando o agendador o chama
    desmontar!();
    desmontar = undefined;
    expect(ultimoMapa()).toBeNull();
    const antes = mapa.length;
    expect(() => fila.forEach((f) => f())).not.toThrow();
    expect(mapa.length).toBe(antes); // o lote cancelado não desenha nada
  });
});

describe("o exame é feito aos poucos, e a tela mostra o andamento", () => {
  it("entre um lote e outro a lista cresce e o texto diz quantas vias já foram examinadas", () => {
    const fila: (() => void)[] = [];
    montar({ agendar: (fn) => void fila.push(fn) });
    fila.shift()!(); // um lote
    expect(raiz.querySelector(".iea-interd__progresso")?.textContent).toMatch(/Examinando.* de /);
    while (fila.length > 0) fila.shift()!();
    expect(raiz.querySelector(".iea-interd__progresso")?.textContent).toMatch(/vias examinadas/);
  });
});

describe("escolher outra via", () => {
  it("o clique troca a via, marca só a linha escolhida e reenquadra", () => {
    montar();
    const outra = vias()[1]!.dataset["via"]!;
    const antes = titulo();
    vias()[1]!.click();
    // A lista é repintada a cada seleção: o elemento clicado já não está na página, então a conferência é pelo id.
    expect(vias().filter((v) => v.getAttribute("aria-pressed") === "true").map((v) => v.dataset["via"])).toEqual([outra]);
    expect(titulo()).not.toBe("");
    expect(titulo()).not.toBe(antes);
    expect(enquadrou.length).toBeGreaterThan(1);
  });

  it("Limpar tira o resultado da tela e a sobreposição do mapa", () => {
    montar();
    raiz.querySelector<HTMLButtonElement>('[data-acao="limpar"]')!.click();
    expect(titulo()).toBe("Efeito da interdição");
    expect(ultimoMapa()).toBeNull();
    expect(vias().some((v) => v.getAttribute("aria-pressed") === "true")).toBe(false);
  });
});

describe("o resultado é legível", () => {
  it("os três graus de efeito somam as propriedades afetadas que o texto anuncia", () => {
    montar();
    const n = (c: string): number => Number(cartao(c).match(/(\d[\d.]*)/)![1]!.replace(/\./g, ""));
    const soma = n("isoladas") + n("desvio-longo") + n("desvio-curto");
    const dito = Number(/(\d[\d.]*) propriedades? afetadas?/.exec(raiz.textContent ?? "")![1]!.replace(/\./g, ""));
    expect(soma).toBe(dito);
  });

  it("os cartões de efeito levam FORMA além de cor (C-9): círculo para isolada, quadrado para desvio", () => {
    montar();
    expect(raiz.querySelector('[data-campo="isoladas"] .iea-interd__marca--isolada')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="desvio-longo"] .iea-interd__marca--desvio')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="desvio-curto"] .iea-interd__marca--desvio')).not.toBeNull();
  });

  it("as tabelas têm legenda, cabeçalho de coluna e de linha, e números alinhados à direita", () => {
    montar();
    for (const campo of ["por-municipio", "por-cadeia"]) {
      const t = raiz.querySelector(`table[data-campo="${campo}"]`)!;
      expect(t.querySelector("caption")?.textContent).toBeTruthy();
      expect(t.querySelectorAll('thead th[scope="col"]').length).toBe(4);
      expect(t.querySelectorAll('tbody th[scope="row"]').length).toBeGreaterThan(0);
      expect(t.querySelector("td.iea-interd__num")).not.toBeNull();
    }
  });

  it("cadeia aparece pelo nome, não pelo código", () => {
    montar();
    const cadeias = [...raiz.querySelectorAll('table[data-campo="por-cadeia"] tbody th')].map((th) => th.textContent ?? "");
    expect(cadeias.length).toBeGreaterThan(0);
    for (const c of cadeias) expect(c).toMatch(/^[A-ZÀ-Ú]/);
  });

  it("a nota de quem já não tinha acesso diz quantas propriedades ficam fora da conta", () => {
    montar();
    expect(raiz.textContent).toMatch(/já não alcançava a sede antes desta interdição/);
  });
});

describe("a propriedade escolhida mostra o desvio no mapa", () => {
  it("o clique desenha o caminho de antes e de depois; um segundo clique o apaga", () => {
    montar();
    const alvo = propriedades().find((p) => !linhaDe(p).includes("sem acesso")) ?? propriedades()[0]!;
    alvo.click();
    const c = ultimoMapa()!.caminho;
    expect(c).not.toBeNull();
    expect(c!.antes.length).toBeGreaterThan(0);
    expect(alvo.getAttribute("aria-pressed")).toBe("true");
    propriedades().find((p) => p.dataset["propriedade"] === alvo.dataset["propriedade"])!.click();
    expect(ultimoMapa()!.caminho).toBeNull();
  });

  it("propriedade isolada: o caminho de depois é nulo, e a linha diz 'sem acesso'", () => {
    montar();
    const isolada = propriedades().find((p) => linhaDe(p).includes("sem acesso"));
    if (isolada === undefined) return; // a via pior do cenário pode não isolar ninguém; o domínio cobre o caso
    isolada.click();
    expect(ultimoMapa()!.caminho!.depois).toBeNull();
  });
});

describe("a tabela das propriedades afetadas", () => {
  const afetadasDitas = (): number => Number(/(\d[\d.]*) propriedades? afetadas?/.exec(raiz.textContent ?? "")![1]!.replace(/\./g, ""));

  it("traz uma linha por propriedade afetada, até o limite, e não só as dez primeiras", () => {
    montar();
    const linhas = raiz.querySelectorAll('table[data-campo="afetadas"] tbody tr');
    expect(linhas.length).toBe(Math.min(N_PROPRIEDADES, afetadasDitas()));
    expect(linhas.length).toBeGreaterThan(10);
  });

  it("tem cabeçalho de coluna, código da propriedade como cabeçalho de linha e números à direita", () => {
    montar();
    const t = raiz.querySelector('table[data-campo="afetadas"]')!;
    const colunas = [...t.querySelectorAll('thead th[scope="col"]')].map((th) => th.textContent);
    expect(colunas).toEqual(["Propriedade", "Efeito", "Município", "Cadeia", "Antes", "Depois", "Acréscimo", "Produção/ano"]);
    expect(t.querySelector('tbody th[scope="row"] button[data-propriedade]')).not.toBeNull();
    expect(t.querySelector("td.iea-grade__num")).not.toBeNull();
  });

  it("o efeito de cada linha leva forma além de cor (C-9)", () => {
    montar();
    const linhas = raiz.querySelectorAll<HTMLElement>('table[data-campo="afetadas"] tbody tr');
    expect(linhas.length).toBeGreaterThan(0);
    for (const tr of linhas) {
      expect(tr.querySelector(".iea-interd__marca"), tr.textContent ?? "").not.toBeNull();
    }
  });

  it("a contagem diz quantas aparecem e de quantas; o CSV fica na barra da tabela", () => {
    montar();
    const contagem = raiz.querySelector('[data-campo="contagem"]')?.textContent ?? "";
    expect(contagem).toMatch(/\d/);
    const barra = raiz.querySelector(".iea-grade__ferramentas")!;
    expect(barra.querySelector('button[data-acao="csv"]')).not.toBeNull();
  });

  it("sem via escolhida, a tabela some e a contagem diz o que fazer", () => {
    montar();
    raiz.querySelector<HTMLButtonElement>('[data-acao="limpar"]')!.click();
    expect(raiz.querySelector('table[data-campo="afetadas"]')).toBeNull();
    expect(raiz.querySelector('[data-campo="contagem"]')?.textContent).toMatch(/Escolha uma via/);
    expect(raiz.querySelector<HTMLButtonElement>('button[data-acao="csv"]')!.disabled).toBe(true);
  });
});

describe("as três zonas: filtros à esquerda, resultado à direita, tabela embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  const montarEmZonas = (): void => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    montar({ zonas: { resultados, tabela } });
    document.body.append(resultados, tabela);
  };

  it("a esquerda fica com a explicação e a lista de vias, que é o que se escolhe", () => {
    montarEmZonas();
    expect(raiz.querySelector(".iea-obras__explicacao")).not.toBeNull();
    expect(raiz.querySelectorAll("[data-via]").length).toBeGreaterThan(0);
    expect(raiz.querySelector(".iea-interd__resultado")).toBeNull();
    expect(raiz.querySelector('table[data-campo="afetadas"]')).toBeNull();
  });

  it("a direita fica com o efeito: título, cartões e os resumos por município e por cadeia", () => {
    montarEmZonas();
    expect(resultados.querySelector(".iea-interd__titulo")?.textContent).toMatch(/^Via fechada: /);
    expect(resultados.querySelector('[data-campo="isoladas"]')).not.toBeNull();
    expect(resultados.querySelector('table[data-campo="por-municipio"]')).not.toBeNull();
    expect(resultados.querySelector('table[data-campo="afetadas"]')).toBeNull();
  });

  it("embaixo fica a tabela das propriedades, com a contagem e o CSV", () => {
    montarEmZonas();
    expect(tabela.querySelector('table[data-campo="afetadas"]')).not.toBeNull();
    expect(tabela.querySelector('button[data-acao="csv"]')).not.toBeNull();
    expect(tabela.querySelector('[data-campo="contagem"]')).not.toBeNull();
  });

  it("clicar numa propriedade da tabela de baixo desenha o caminho dela no mapa", () => {
    montarEmZonas();
    tabela.querySelector<HTMLButtonElement>("[data-propriedade]")!.click();
    expect(ultimoMapa()!.caminho).not.toBeNull();
  });
});

describe("pedidos de outros painéis", () => {
  it("um pedido simula a via pedida e mostra o rótulo dela", () => {
    montar();
    pedirInterdicao({ rotulo: "Obra de teste", segIds: viaCritica });
    expect(titulo()).toBe("Via fechada: Obra de teste");
    expect(store.pagina).toBe("interdicao");
  });

  it("o pedido abre a página mesmo quando ela estava fechada", () => {
    atualizar({ pagina: "obras" });
    montar();
    pedirInterdicao({ rotulo: "Obra de teste", segIds: viaCritica });
    expect(store.pagina).toBe("interdicao");
    expect(titulo()).toBe("Via fechada: Obra de teste");
  });

  it("um pedido que chega ANTES de o painel existir espera e é atendido ao montar", () => {
    atualizar({ pagina: null });
    pedirInterdicao({ rotulo: "Pedido adiantado", segIds: viaCritica }); // o `import()` do painel ainda está a caminho
    montar();
    expect(titulo()).toBe("Via fechada: Pedido adiantado");
  });

  it("um pedido sem trecho nenhum é ignorado", () => {
    montar();
    const antes = titulo();
    pedirInterdicao({ rotulo: "Vazio", segIds: [] });
    expect(titulo()).toBe(antes);
  });

  it("via que ninguém usa: o painel diz que nada muda, em vez de uma tela de zeros", () => {
    montar();
    pedirInterdicao({ rotulo: "Via sem uso", segIds: [viaSemUso] });
    expect(raiz.textContent).toMatch(/Nenhuma propriedade muda de caminho/);
    expect(raiz.querySelector('[data-campo="isoladas"]')).toBeNull();
  });
});

describe("minutos", () => {
  it("abaixo de uma hora, em minutos; daí em diante, horas e minutos com dois dígitos", () => {
    expect(minutos(0)).toBe("0 min");
    expect(minutos(42.4)).toBe("42 min");
    expect(minutos(59.6)).toBe("1 h 00");
    expect(minutos(65)).toBe("1 h 05");
    expect(minutos(125)).toBe("2 h 05");
  });

  it("infinito é 'sem acesso', nunca 'Infinity min'", () => {
    expect(minutos(Number.POSITIVE_INFINITY)).toBe("sem acesso");
  });
});

describe("linhasDoCsv", () => {
  const r = {
    afetadas: [
      { upaId: "UPA-1", municipio: "Tanabi", cadeia: "leite", valorRS: 1000, antesMin: 10, depoisMin: 25.5, acrescimoMin: 15.5, acrescimoPct: 155, efeito: "desvio-longo" },
      { upaId: "UPA-2", municipio: "Tanabi", cadeia: "cafe", valorRS: 500, antesMin: 8, depoisMin: Number.POSITIVE_INFINITY, acrescimoMin: Number.POSITIVE_INFINITY, acrescimoPct: Number.POSITIVE_INFINITY, efeito: "isolada" },
    ],
  } as unknown as ResultadoInterdicao;

  it("uma linha por propriedade afetada, com vírgula decimal e o efeito por extenso", () => {
    const l = linhasDoCsv(r, "Tanabi · 2,0 km");
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ Propriedade: "UPA-1", Cadeia: "Leite", "Tempo até a sede depois (min)": "25,5", Efeito: "Desvio longo", "Via interditada": "Tanabi · 2,0 km" });
  });

  it("isolada sai como 'sem acesso', nunca como 'Infinity'", () => {
    const l = linhasDoCsv(r, "x");
    expect(l[1]!["Tempo até a sede depois (min)"]).toBe("sem acesso");
    expect(l[1]!["Acréscimo (min)"]).toBe("sem acesso");
    expect(JSON.stringify(l)).not.toContain("Infinity");
  });

  it("declara a base da produção (C-2)", () => {
    expect(linhasDoCsv(r, "x")[0]!["Base da produção"]).toMatch(/LUPA/);
  });
});
