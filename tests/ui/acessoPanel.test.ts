import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO, VELOCIDADE_ACESSO_KMH, VELOCIDADE_KMH } from "../../src/config/app.config";
import { MUNICIPIOS } from "../../src/config/municipios";
import { gerarCenario } from "../../src/data/scenario";
import { caminhoMinimo, construirGrafo, custoMin, type Grafo } from "../../src/domain/graph";
import type { Cenario, Upa } from "../../src/domain/types";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import { AVISO_APROXIMACAO, TITULO_ACESSO, montarAcessoPanel, type DadosDoMapaAcesso } from "../../src/ui/panels/AcessoPanel";

// D-029: painel sem Calcite. Controles agora são `<select>`, `<input type=range>`, `.iea-aviso`.
vi.mock("../../src/data/repository", async (original) => ({ ...(await original<typeof import("../../src/data/repository")>()), cenarioAtual: vi.fn(() => { throw new Error("cenarioAtual chamado"); }) }));

let cenario: Cenario;
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
});

let raiz: HTMLElement;
let mapa: (DadosDoMapaAcesso | null)[];
const montar = (c: Pick<Cenario, "upas" | "segmentos" | "nos" | "municipios"> = cenario, extra: Parameters<typeof montarAcessoPanel>[1] = {}) => {
  reiniciarStore();
  definirCenario(c.segmentos);
  atualizar({ pagina: "acesso" });
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  return montarAcessoPanel(raiz, { cenario: c, aoAtualizarMapa: (d) => mapa.push(d), ...extra });
};
beforeEach(() => {
  localStorage.clear();
  montar();
});

const seletor = () => raiz.querySelector<HTMLSelectElement>('select[data-campo="municipio"]')!;
const slider = () => raiz.querySelector<HTMLInputElement>('input[data-campo="tempo"]')!;
const escolher = (m: string) => {
  seletor().value = m;
  seletor().dispatchEvent(new Event("change", { bubbles: true }));
};
const mover = (m: number) => {
  slider().value = String(m);
  slider().dispatchEvent(new Event("input", { bubbles: true }));
};
const modo = (m: "limiar" | "faixas") => (raiz.querySelector(`[data-acao="modo-${m}"]`) as HTMLButtonElement).click();
const escopo = (e: "captacao" | "proprio") => (raiz.querySelector(`[data-acao="escopo-${e}"]`) as HTMLButtonElement).click();
const campo = (c: string) => raiz.querySelector(`[data-campo="${c}"]`)?.textContent;
const br = (n: number) => n.toLocaleString("pt-BR");

// Oráculo independente: `tempoSedeMin` foi calculado na geração do cenário (atribuirUpasASegmentos), por outro caminho de código.
const doMunicipio = (m: string): Upa[] => cenario.upas.filter((u) => u.municipio === m);
const dentroDe = (m: string, min: number) => doMunicipio(m).filter((u) => u.tempoSedeMin <= min).length;
const faixaOraculo = (t: number) => (!Number.isFinite(t) ? "Inalcançável" : t <= 15 ? "0–15" : t <= 30 ? "15–30" : t <= 45 ? "30–45" : t <= 60 ? "45–60" : ">60");
// Oráculo da captação: para CADA propriedade, um Dijkstra próprio (caminhoMinimo) até a sede, mais o acesso a pé.
// Outro caminho de código que o painel (que usa UMA árvore por sede). Guardado por município: é o cálculo caro do arquivo.
let grafoOraculo: Grafo | undefined;
const cacheOraculo = new Map<string, Map<string, number>>();
function oraculoDe(municipio: string): Map<string, number> {
  const feito = cacheOraculo.get(municipio);
  if (feito) return feito;
  grafoOraculo ??= construirGrafo(cenario.segmentos, cenario.nos);
  const sede = cenario.nos.find((n) => n.sedeDe === municipio)!.id;
  const r = new Map<string, number>();
  for (const u of cenario.upas) {
    const c = caminhoMinimo(grafoOraculo, u.noAcessoId, sede);
    r.set(u.id, c === null ? Number.POSITIVE_INFINITY : c.custoMin + (u.distRotaM / 1000 / VELOCIDADE_ACESSO_KMH) * 60);
  }
  cacheOraculo.set(municipio, r);
  return r;
}
const maiorMunicipio = (): string => MUNICIPIOS.map((m) => m.nome).sort((a, b) => doMunicipio(b).length - doMunicipio(a).length)[0]!;
/** Maior município em que TODA propriedade alcança a sede; escolhido do cenário, não fixado no teste. */
const municipioSemInalcancavel = (): string =>
  MUNICIPIOS.map((m) => m.nome)
    .filter((n) => doMunicipio(n).every((u) => Number.isFinite(u.tempoSedeMin)))
    .sort((a, b) => doMunicipio(b).length - doMunicipio(a).length)[0]!;

describe("montagem", () => {
  it("sem cenário carregado não consulta o cenário nem lança", async () => {
    const { cenarioAtual } = await import("../../src/data/repository");
    reiniciarStore();
    document.body.innerHTML = "";
    const r = document.createElement("div");
    expect(() => montarAcessoPanel(r)).not.toThrow();
    expect(cenarioAtual).not.toHaveBeenCalled();
    expect(r.textContent).toContain("Aguardando o cenário");
  });

  it("o aviso de aproximação (FR-066) é permanente, literal, e o chip da base LUPA (C-2) está no painel", () => {
    expect(AVISO_APROXIMACAO).toBe("aproximação sobre o grafo de rotas; service area real exige ArcGIS Network Analyst");
    const aviso = raiz.querySelector('[data-campo="aviso-aproximacao"]')!;
    expect(aviso.textContent).toContain(AVISO_APROXIMACAO);
    expect(aviso.hasAttribute("closable")).toBe(false);
    expect(aviso.hasAttribute("open")).toBe(true);
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
  });

  it("a tabela de velocidades (FR-065) está visível no painel, com os valores da configuração e o acesso a 5 km/h", () => {
    const t = raiz.querySelector('[data-campo="velocidades"]')!;
    expect(t.tagName).toBe("TABLE");
    const linhas = [...t.querySelectorAll("tbody tr")].map((tr) => tr.textContent);
    for (const [classe, v] of Object.entries(VELOCIDADE_KMH)) expect(linhas.some((l) => l!.includes(classe) && l!.includes(`${v} km/h`)), classe).toBe(true);
    // "25 km/h" (Terra) também termina em "5 km/h": a linha do acesso é achada pelo rótulo, e o valor tem de ser exatamente 5.
    const acesso = [...t.querySelectorAll("tbody tr")].find((tr) => /propriedade/i.test(tr.querySelector("th")!.textContent!))!;
    expect(acesso.querySelector("td")!.textContent).toBe("5 km/h");
    expect(t.closest("[title],[hidden]")).toBeNull();
  });

  it("fala em cobertura de serviços de saúde e segurança, sem 'isócrona' na tela", () => {
    expect(TITULO_ACESSO).toBe("Cobertura de serviços");
    const t = raiz.textContent!;
    expect(t).toMatch(/saúde/);
    expect(t).toMatch(/segurança/);
    expect(t).not.toMatch(/isócron|isocron/i);
    // "service area" só aparece dentro do aviso obrigatório.
    const semAviso = t.split(AVISO_APROXIMACAO).join("");
    expect(semAviso).not.toMatch(/service area/i);
  });

  it("o seletor tem os 24 municípios mais a opção vazia; o slider vai de 5 a 120 em passos de 5 (FR-061)", () => {
    const valores = [...seletor().querySelectorAll("option")].map((o) => o.getAttribute("value"));
    expect(valores).toEqual(["", ...MUNICIPIOS.map((m) => m.nome)]);
    expect([slider().getAttribute("min"), slider().getAttribute("max"), slider().getAttribute("step")]).toEqual(["5", "120", "5"]);
  });

  it("antes de escolher um município a página já responde: o mapa mostra a regional inteira e a tabela os 24", () => {
    const d = mapa.at(-1)!;
    expect(d).not.toBeNull();
    expect(d.sede).toBeNull();
    // Regional + dentro/fora: o mapa desenha só a EXCEÇÃO (2026-11-23). Dez mil pontos "dentro" escondiam os poucos que
    // importam; a contagem do que está dentro fica no contador e na legenda.
    expect(d.upas.length).toBeGreaterThan(0);
    expect(d.upas.some((u) => u.categoria === "dentro"), "o que está dentro não vira ponto").toBe(false);
    const [dentro] = campo("contador")!.match(/[\d.]+/g)!.map((n) => Number(n.replace(/\./g, "")));
    expect(d.upas).toHaveLength(cenario.upas.length - dentro!);
    expect(campo("de-outros")).toMatch(/só as que ficam fora/);
    expect(raiz.querySelectorAll("tr[data-municipio]")).toHaveLength(24);
  });

  it("por faixas de tempo, a regional continua desenhando todas (a faixa é a resposta)", () => {
    raiz.querySelector<HTMLElement>('[data-acao="modo-faixas"]')!.click();
    expect(mapa.at(-1)!.upas).toHaveLength(cenario.upas.length);
  });
});

describe("escopo: área de captação (primário) e próprio município", () => {
  it("a captação é o escopo inicial, e a tela diz por extenso qual escopo mostra", () => {
    escolher("Tanabi");
    expect(raiz.querySelector('[data-acao="escopo-captacao"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(campo("escopo-texto")).toBe("Mostrando a área de captação da sede de Tanabi: todas as propriedades do mapa, de qualquer município, dentro do tempo até essa sede.");
    escopo("proprio");
    expect(raiz.querySelector('[data-acao="escopo-proprio"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(campo("escopo-texto")).toBe("Mostrando só as propriedades do próprio município de Tanabi, dentro do tempo até a sede de Tanabi.");
    expect(mapa.at(-1)!.escopo).toBe("proprio");
  });

  it("captação: conta as propriedades de TODOS os municípios; o mapa recebe todas as UPAs", () => {
    escolher("Tanabi");
    expect(mapa.at(-1)!.escopo).toBe("captacao");
    expect(mapa.at(-1)!.upas).toHaveLength(cenario.upas.length);
    expect(campo("contador")).toMatch(/^[\d.]+ dentro · [\d.]+ fora/);
    // Sobre a rede viária REAL há propriedades sem caminho até a sede (componentes desligadas do
    // recorte rural, R-10/R-11): o contador ganha a terceira parcela, e as três é que somam o total.
    const [dentro, fora, inalc] = campo("contador")!.match(/[\d.]+/g)!.map((n) => Number(n.replace(/\./g, "")));
    expect(dentro! + fora! + (inalc ?? 0)).toBe(cenario.upas.length);
  });

  it("captação bate com um oráculo independente (caminho mínimo propriedade a propriedade), incluindo as de outros municípios", () => {
    const m = "Tanabi";
    escolher(m);
    mover(30);
    const o = oraculoDe(m);
    const dentro = cenario.upas.filter((u) => o.get(u.id)! <= 30);
    // Inalcançável é classe à parte, e o oráculo a reconhece pelo mesmo critério do painel: não há
    // caminho da propriedade até a sede no grafo real.
    const inalc = cenario.upas.filter((u) => !Number.isFinite(o.get(u.id)!)).length;
    expect(inalc).toBeGreaterThan(0);
    const de = (cat: string) => mapa.at(-1)!.upas.filter((u) => u.categoria === cat).map((u) => u.id).sort();
    expect(de("dentro")).toEqual(dentro.map((u) => u.id).sort());
    expect(campo("contador")).toBe(
      `${br(dentro.length)} dentro · ${br(cenario.upas.length - dentro.length - inalc)} fora · ${br(inalc)} inalcançáveis`,
    );
    const deOutros = dentro.filter((u) => u.municipio !== m).length;
    expect(deOutros).toBeGreaterThan(0); // a captação cruza a divisa: sem isso o teste não provaria a leitura nova
    expect(campo("de-outros")).toBe(`Das que estão dentro, ${br(deOutros)} são de outros municípios.`);
  }, 120_000);

  it("próprio município: o contador volta a ser o de um filtro sobre tempoSedeMin", () => {
    const m = maiorMunicipio();
    escolher(m);
    escopo("proprio");
    const total = doMunicipio(m).length;
    const inalc = doMunicipio(m).filter((u) => !Number.isFinite(u.tempoSedeMin)).length;
    // Sobre a rede real o maior município tem propriedades sem caminho até a própria sede; a terceira
    // parcela do contador é a classe Inalcançável, que não entra em "fora".
    const cauda = inalc === 0 ? "" : ` · ${br(inalc)} ${inalc === 1 ? "inalcançável" : "inalcançáveis"}`;
    const dentro = dentroDe(m, 60);
    expect(campo("contador")).toBe(`${br(dentro)} dentro · ${br(total - dentro - inalc)} fora${cauda}`);
    expect(campo("de-outros")).toBe("");
    expect(mapa.at(-1)!.upas).toHaveLength(total);
    mover(20);
    const b = dentroDe(m, 20);
    expect(b).toBeLessThan(dentro); // há propriedades entre 20 e 60 min
    expect(campo("contador")).toBe(`${br(b)} dentro · ${br(total - b - inalc)} fora${cauda}`);
    expect(mapa.at(-1)!.upas.filter((u) => u.categoria === "dentro").map((u) => u.id).sort()).toEqual(doMunicipio(m).filter((u) => u.tempoSedeMin <= 20).map((u) => u.id).sort());
  });

  it("a captação da sede inclui propriedades que não são do município, e o próprio município é um subconjunto dela", () => {
    escolher("Tanabi");
    mover(30);
    const cap = mapa.at(-1)!.upas.filter((u) => u.categoria === "dentro").length;
    escopo("proprio");
    const prop = mapa.at(-1)!.upas.filter((u) => u.categoria === "dentro").length;
    expect(cap).toBeGreaterThan(prop);
  });

  it("o tempo é preso a 5–120 min, em passos de 5, e vai para a store", () => {
    mover(9999);
    expect(store.tempoLimiteMin).toBe(120);
    mover(1);
    expect(store.tempoLimiteMin).toBe(5);
    mover(32);
    expect(store.tempoLimiteMin).toBe(30);
  });

  it("o mapa recebe a sede do município escolhido como ponto de partida; voltar a nenhum município limpa o mapa", () => {
    escolher("Tanabi");
    // A sede do mapa é a REAL (BC250), que vem do cenário — não a aproximada de `MUNICIPIOS.sede`.
    expect(mapa.at(-1)!.sede).toEqual(cenario.municipios.find((m) => m.nome === "Tanabi")!.sedeCoord);
    expect(mapa.at(-1)!.sede).not.toEqual(MUNICIPIOS.find((m) => m.nome === "Tanabi")!.sede);
    escolher("");
    expect(store.municipioFoco).toBeNull();
    // Sem município, volta à visão regional: todas as propriedades, sem sede de partida.
    expect(mapa.at(-1)!.sede).toBeNull();
    expect(mapa.at(-1)!.upas.length, "regional: só a exceção").toBeGreaterThan(0);
    expect(mapa.at(-1)!.upas.some((u) => u.categoria === "dentro")).toBe(false);
  });
});

describe("faixas", () => {
  it("as faixas da captação somam o total de UPAs e cada contagem bate com o oráculo independente", () => {
    const m = "Tanabi";
    escolher(m);
    modo("faixas");
    const o = oraculoDe(m);
    const esperado = new Map<string, number>();
    for (const u of cenario.upas) esperado.set(faixaOraculo(o.get(u.id)!), (esperado.get(faixaOraculo(o.get(u.id)!)) ?? 0) + 1);
    const lido = new Map([...raiz.querySelectorAll("[data-faixa]")].map((e) => [(e as HTMLElement).dataset["faixa"]!, Number(e.querySelector("[data-n]")!.textContent!.replace(/\D/g, ""))]));
    for (const f of ["0–15", "15–30", "30–45", "45–60", ">60"]) expect(lido.get(f), f).toBe(esperado.get(f) ?? 0);
    expect([...lido.values()].reduce((a, b) => a + b, 0)).toBe(cenario.upas.length);
    expect(mapa.at(-1)!.modo).toBe("faixas");
  }, 120_000);

  it("no próprio município as faixas somam o total dele e batem com tempoSedeMin", () => {
    const m = maiorMunicipio();
    escolher(m);
    escopo("proprio");
    modo("faixas");
    const esperado = new Map<string, number>();
    for (const u of doMunicipio(m)) esperado.set(faixaOraculo(u.tempoSedeMin), (esperado.get(faixaOraculo(u.tempoSedeMin)) ?? 0) + 1);
    const lido = new Map([...raiz.querySelectorAll("[data-faixa]")].map((e) => [(e as HTMLElement).dataset["faixa"]!, Number(e.querySelector("[data-n]")!.textContent!.replace(/\D/g, ""))]));
    for (const f of ["0–15", "15–30", "30–45", "45–60", ">60"]) expect(lido.get(f), f).toBe(esperado.get(f) ?? 0);
    expect([...lido.values()].reduce((a, b) => a + b, 0)).toBe(doMunicipio(m).length);
  });

  it("nas faixas o tempo único não vale: o slider fica desabilitado, e voltar ao limiar o reabilita", () => {
    escolher("Tanabi");
    modo("faixas");
    expect(slider().hasAttribute("disabled")).toBe(true);
    modo("limiar");
    expect(slider().hasAttribute("disabled")).toBe(false);
    expect(mapa.at(-1)!.modo).toBe("limiar");
  });

  it("os botões dos dois toggles dizem qual está ativo (aria-pressed)", () => {
    const b = (a: string) => raiz.querySelector(`[data-acao="${a}"]`)!.getAttribute("aria-pressed");
    expect([b("modo-limiar"), b("modo-faixas")]).toEqual(["true", "false"]);
    modo("faixas");
    expect([b("modo-limiar"), b("modo-faixas")]).toEqual(["false", "true"]);
  });
});

/*
 * A classe Inalcançável deixou de ser hipótese quando a rede passou a ser a REAL do OpenStreetMap: o
 * recorte rural (R-11) tem 7 componentes conexas, e 112 das 10.199 propriedades não alcançam a sede do
 * seu município por estrada. Antes, sobre a malha sintética (conexa por construção), eram zero — e era
 * esse zero que estes testes afirmavam. O que eles afirmam agora é a REGRA: a classe aparece quando há
 * propriedade sem caminho e some quando não há, em vez de ficar na tela marcando zero.
 */
describe("Inalcançável", () => {
  /*
   * Cenário sem nenhuma propriedade isolada: o mesmo da seed padrão, com as 112 sem caminho
   * recebendo um tempo finito. É preciso construí-lo porque a tabela por município mostra as 24
   * linhas mesmo no escopo próprio — basta UM município com propriedade isolada para a coluna
   * aparecer, e sobre a rede real há cinco. Escolher um município "limpo" não basta mais.
   *
   * As 112 são REMOVIDAS, e não corrigidas: o painel não lê `tempoSedeMin`, ele refaz o caminho
   * mínimo no grafo a partir de `noAcessoId`. Reescrever o campo não mudaria o que ele mede.
   */
  const semIlhas = (): Pick<Cenario, "upas" | "segmentos" | "nos" | "municipios"> => ({
    ...cenario,
    upas: cenario.upas.filter((u) => Number.isFinite(u.tempoSedeMin)),
  });

  it("sem nenhuma propriedade isolada a classe some da tela, em vez de aparecer com zero", () => {
    montar(semIlhas());
    escolher(municipioSemInalcancavel());
    escopo("proprio");
    expect(raiz.textContent).not.toMatch(/inalcanç/i);
    modo("faixas");
    expect(raiz.textContent).not.toMatch(/inalcanç/i);
    expect(raiz.querySelector('[data-faixa="Inalcançável"]')).toBeNull();
  });

  it("na captação, que olha o cenário inteiro, a classe aparece com a contagem real", () => {
    const inalc = cenario.upas.filter((u) => !Number.isFinite(u.tempoSedeMin)).length;
    expect(inalc).toBeGreaterThan(0);
    escolher("Tanabi");
    expect(campo("contador")).toContain(`${br(inalc)} inalcançáveis`);
    modo("faixas");
    expect(raiz.querySelector('[data-faixa="Inalcançável"]')!.textContent).toContain(br(inalc));
  });

  describe("com uma propriedade sem caminho", () => {
    let alvo: Upa;
    let comIlha: Pick<Cenario, "upas" | "segmentos" | "nos" | "municipios">;
    beforeAll(() => {
      alvo = cenario.upas.find((u) => u.municipio === "Tanabi")!;
      comIlha = { ...cenario, upas: cenario.upas.map((u) => (u.id === alvo.id ? { ...u, noAcessoId: "NO-QUE-NAO-EXISTE" } : u)) };
    });

    it("aparece como terceira contagem na captação, e o mapa a marca", () => {
      const base = cenario.upas.filter((u) => !Number.isFinite(u.tempoSedeMin)).map((u) => u.id);
      montar(comIlha);
      escolher("Tanabi");
      expect(campo("contador")).toMatch(new RegExp(` · ${br(base.length + 1)} inalcançáveis$`));
      expect(mapa.at(-1)!.upas.filter((u) => u.categoria === "Inalcançável").map((u) => u.id).sort()).toEqual(
        [...base, alvo.id].sort(),
      );
    });

    it("no próprio município fecha a conta de Tanabi", () => {
      montar(comIlha);
      escolher("Tanabi");
      escopo("proprio");
      const total = doMunicipio("Tanabi").length;
      const dentro = doMunicipio("Tanabi").filter((u) => u.id !== alvo.id && u.tempoSedeMin <= 60).length;
      expect(campo("contador")).toBe(`${br(dentro)} dentro · ${br(total - 1 - dentro)} fora · 1 inalcançável`);
    });

    it("nas faixas ganha item próprio na legenda", () => {
      montar(comIlha);
      escolher("Tanabi");
      modo("faixas");
      // A legenda conta o cenário inteiro: as inalcançáveis da rede real mais a ilha criada aqui.
      const inalcDaRede = cenario.upas.filter((u) => !Number.isFinite(u.tempoSedeMin)).length;
      expect(raiz.querySelector('[data-faixa="Inalcançável"]')!.textContent).toContain(br(inalcDaRede + 1));
    });

    it("nunca escreve Infinity nem NaN, em nenhum modo ou escopo, com ou sem município", () => {
      montar(comIlha);
      const ruim = /Infinity|∞|NaN|undefined/;
      expect(raiz.textContent).not.toMatch(ruim);
      for (const e of ["captacao", "proprio"] as const) {
        escolher("Tanabi");
        escopo(e);
        expect(raiz.textContent).not.toMatch(ruim);
        modo("faixas");
        expect(raiz.textContent).not.toMatch(ruim);
        mover(5);
        modo("limiar");
        expect(raiz.textContent).not.toMatch(ruim);
      }
    });

    it("a tabela mostra a coluna de inalcançáveis só quando há alguma", () => {
      montar(comIlha);
      escolher("Tanabi");
      expect(raiz.querySelector('[data-coluna="inalcancaveis"]')).not.toBeNull();
      // Sem nenhuma propriedade isolada no cenário, a coluna some. Com qualquer uma — a artificial
      // acima ou as 112 reais — ela fica, porque a tabela mostra as 24 linhas em qualquer escopo.
      montar(semIlhas());
      escolher("Tanabi");
      expect(raiz.querySelector('[data-coluna="inalcancaveis"]')).toBeNull();
    });
  });
});

describe("tabela por município (FR-067)", () => {
  it("captação: mostra de quais municípios vêm as propriedades ao alcance; cada linha bate com o oráculo e a soma fecha com o contador", () => {
    const m = "Tanabi";
    escolher(m);
    mover(30);
    const o = oraculoDe(m);
    const linhas = [...raiz.querySelectorAll<HTMLElement>("tr[data-municipio]")];
    let soma = 0;
    for (const tr of linhas) {
      const nome = tr.dataset["municipio"]!;
      const dele = cenario.upas.filter((u) => u.municipio === nome);
      const dentro = dele.filter((u) => o.get(u.id)! <= 30).length;
      expect(tr.querySelector('[data-coluna="total"]')!.textContent, nome).toBe(br(dele.length));
      expect(tr.querySelector('[data-coluna="dentro"]')!.textContent, nome).toBe(br(dentro));
      soma += dentro;
    }
    expect(soma).toBe(cenario.upas.filter((u) => o.get(u.id)! <= 30).length);
    expect(linhas.length).toBeGreaterThan(1); // a captação cruza a divisa: há mais de uma origem
    expect(linhas.some((tr) => tr.dataset["municipio"] !== m)).toBe(true);
    // só entram municípios com alguma propriedade ao alcance (a linha do próprio município sempre entra)
    for (const tr of linhas) if (tr.dataset["municipio"] !== m) expect(Number(tr.querySelector('[data-coluna="dentro"]')!.textContent!.replace(/\./g, ""))).toBeGreaterThan(0);
    expect(campo("tabela-titulo")).toContain(`sede de ${m}`);
  }, 120_000);

  it("sem município escolhido, ou no escopo próprio, a tabela é a de 24 linhas com filtros independentes que somam o cenário", () => {
    mover(30);
    let soma = 0;
    for (const m of MUNICIPIOS) {
      const tr = raiz.querySelector<HTMLElement>(`tr[data-municipio="${m.nome}"]`)!;
      const total = doMunicipio(m.nome).length;
      const dentro = dentroDe(m.nome, 30);
      // "Fora" é fora POR TEMPO; a propriedade sem caminho até a sede tem coluna própria e não entra aqui.
      const inalc = doMunicipio(m.nome).filter((u) => !Number.isFinite(u.tempoSedeMin)).length;
      expect(tr.querySelector('[data-coluna="total"]')!.textContent, m.nome).toBe(br(total));
      expect(tr.querySelector('[data-coluna="dentro"]')!.textContent, m.nome).toBe(br(dentro));
      expect(tr.querySelector('[data-coluna="fora"]')!.textContent, m.nome).toBe(br(total - dentro - inalc));
      soma += total;
    }
    expect(soma).toBe(cenario.upas.length);
  });

  it("a tabela acompanha o tempo do slider", () => {
    const m = maiorMunicipio();
    const cel = () => raiz.querySelector(`tr[data-municipio="${m}"] [data-coluna="dentro"]`)!.textContent;
    mover(15);
    const a = cel();
    mover(90);
    expect(cel()).not.toBe(a);
    expect(cel()).toBe(br(dentroDe(m, 90)));
  });

  it("o botão do município na tabela o escolhe, e a linha escolhida é marcada", () => {
    (raiz.querySelector('tr[data-municipio="Tanabi"] button') as HTMLButtonElement).click();
    expect(store.municipioFoco).toBe("Tanabi");
    expect(raiz.querySelector('tr[data-municipio="Tanabi"]')!.getAttribute("aria-current")).toBe("true");
    expect(raiz.querySelectorAll('tr[aria-current="true"]')).toHaveLength(1);
  });
});

describe("auditoria do tempo (FR-065)", () => {
  it("a tabela diz que o relevo entra na conta, com o fator que o custo do grafo de fato aplica", () => {
    // O fator declarado tem de ser o que custoMin aplica: 20% de declividade multiplica o tempo por 1,5 e a saturação é 20%.
    const plano = custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 0 });
    const ingreme = custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 20 });
    expect(ingreme / plano).toBeCloseTo(1.5, 9);
    expect(custoMin({ extensaoKm: 10, classeSuperficie: "Terra", declividadeMediaPct: 50 })).toBeCloseTo(ingreme, 9);
    const nota = campo("fator-relevo")!;
    expect(nota).toContain("×1,5");
    expect(nota).toContain("20%");
    expect(nota).toContain("0,5");
    expect(nota).toMatch(/relevo/i);
  });
});

describe("visão regional: a resposta antes de qualquer escolha", () => {
  it("conta, para a regional inteira, quem está a até X min da sede do PRÓPRIO município", () => {
    mover(30);
    const dentro = MUNICIPIOS.reduce((t, m) => t + dentroDe(m.nome, 30), 0);
    expect(campo("contador")).toMatch(new RegExp(`^${br(dentro).replace(".", "\\.")} dentro`));
    expect(campo("resumo")).toMatch(/regional/);
    const cats = mapa.at(-1)!.upas.length;
    expect(cats).toBe(cenario.upas.length - dentro);
  });

  it("nomeia o município de menor cobertura", () => {
    mover(30);
    const pct = (m: string) => dentroDe(m, 30) / Math.max(1, doMunicipio(m).length);
    const pior = MUNICIPIOS.map((m) => m.nome).sort((a, b) => pct(a) - pct(b) || (a < b ? -1 : 1))[0]!;
    expect(campo("pior")).toContain(pior);
  });

  it("a tabela vem da pior cobertura para a melhor", () => {
    mover(30);
    const linhas = [...raiz.querySelectorAll<HTMLElement>("tr[data-municipio]")];
    const pcts = linhas.map((tr) => {
      const m = tr.dataset["municipio"]!;
      return dentroDe(m, 30) / Math.max(1, doMunicipio(m).length);
    });
    for (let i = 1; i < pcts.length; i++) expect(pcts[i]!).toBeGreaterThanOrEqual(pcts[i - 1]!);
  });

  it("a área de captação só faz sentido com um município: os botões de escopo aparecem ao escolher", () => {
    const grupo = () => raiz.querySelector<HTMLElement>('[data-acao="escopo-captacao"]')!.closest<HTMLElement>("[role=group]")!;
    expect(grupo().hidden).toBe(true);
    escolher("Tanabi");
    expect(grupo().hidden).toBe(false);
  });

  it("nas faixas, a visão regional também soma o cenário inteiro", () => {
    modo("faixas");
    const n = [...raiz.querySelectorAll("[data-faixa] [data-n]")].reduce((t, e) => t + Number(e.textContent!.replace(/\./g, "")), 0);
    expect(n).toBe(cenario.upas.length);
  });
});

describe("as três zonas: parâmetros à esquerda, resultado à direita, tabela embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    montar(cenario, { zonas: { resultados, tabela } });
    document.body.append(resultados, tabela);
  });

  it("à esquerda: município, escopo, modo, tempo e as velocidades usadas", () => {
    expect(raiz.querySelector('select[data-campo="municipio"]')).not.toBeNull();
    expect(raiz.querySelector('input[data-campo="tempo"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="velocidades"]')).not.toBeNull();
    expect(raiz.querySelector('[data-campo="contador"]')).toBeNull();
  });

  it("à direita: a contagem, a legenda e o resumo", () => {
    expect(resultados.querySelector('[data-campo="contador"]')).not.toBeNull();
    expect(resultados.querySelector('[data-campo="legenda"]')).not.toBeNull();
    expect(resultados.querySelector('[data-campo="pior"]')).not.toBeNull();
  });

  it("embaixo: a tabela por município", () => {
    expect(tabela.querySelectorAll("tr[data-municipio]")).toHaveLength(24);
    expect(tabela.querySelector('[data-campo="tabela-titulo"]')).not.toBeNull();
  });
});

describe("o desenho só vive com a página aberta", () => {
  it("fechar a página limpa o mapa; reabrir repõe o desenho", () => {
    expect(mapa.at(-1)).not.toBeNull();
    atualizar({ pagina: "cadeias" });
    expect(mapa.at(-1)).toBeNull();
    atualizar({ pagina: "acesso" });
    expect(mapa.at(-1)!.upas.length, "regional: só a exceção").toBeGreaterThan(0);
    expect(mapa.at(-1)!.upas.some((u) => u.categoria === "dentro")).toBe(false);
  });
});
