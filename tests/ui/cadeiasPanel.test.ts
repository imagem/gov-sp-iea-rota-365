import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { gerarCenario } from "../../src/data/scenario";
import type { Cadeia, Cenario, SegmentoRota } from "../../src/domain/types";
import { atualizar, definirCenario, reiniciarStore, store } from "../../src/state/store";
import { AVISO_HEURISTICA, LIMIAR_MAX_M, LIMITE_LINHAS_CADEIAS, montarCadeiasPanel, textoDoLimiar, textoDoTeto, visaoDeCadeia, type DadosDoMapa } from "../../src/ui/panels/CadeiasPanel";

// D-029: painel sem Calcite. Os controles agora são `<select>`, `<input type=range>`, `.iea-tooltip`, `.iea-aviso`.
vi.mock("../../src/data/repository", async (original) => ({ ...(await original<typeof import("../../src/data/repository")>()), cenarioAtual: vi.fn(() => { throw new Error("cenarioAtual chamado"); }) }));

let cenario: Cenario;
let copiaId: string;
let cenarioComCopia: { upas: Cenario["upas"]; segmentos: SegmentoRota[]; municipios: Cenario["municipios"] };
beforeAll(() => {
  cenario = gerarCenario(SEED_PADRAO);
  const visao = visaoDeCadeia(cenario, semCopias(cenario.segmentos), "leite", 1000);
  const topo = cenario.segmentos.find((s) => s.id === visao.ranking[0]!.id)!;
  copiaId = "SEG-COPIA";
  const copia: SegmentoRota = { ...topo, id: copiaId, producaoValorRS: topo.producaoValorRS - 1 };
  cenarioComCopia = { upas: cenario.upas, municipios: cenario.municipios, segmentos: [...cenario.segmentos, copia] };
});

function semCopias(segmentos: readonly SegmentoRota[]) {
  reiniciarStore();
  definirCenario(segmentos);
  return store.contexto!;
}

let raiz: HTMLElement;
let mapa: (DadosDoMapa | null)[];
const montar = (c = cenarioComCopia, extra: Parameters<typeof montarCadeiasPanel>[1] = {}) => {
  reiniciarStore();
  definirCenario(c.segmentos);
  atualizar({ pagina: "cadeias" });
  document.body.innerHTML = "";
  raiz = document.createElement("div");
  document.body.append(raiz);
  mapa = [];
  return montarCadeiasPanel(raiz, { cenario: c, aoAtualizarMapa: (d) => mapa.push(d), ...extra });
};
beforeEach(() => {
  localStorage.clear();
  montar();
});

const seletor = () => raiz.querySelector<HTMLSelectElement>('select[data-campo="cadeia"]')!;
const slider = () => raiz.querySelector<HTMLInputElement>('input[data-campo="limiar"]')!;
const escolher = (c: string) => {
  seletor().value = c;
  seletor().dispatchEvent(new Event("change", { bubbles: true }));
};
const mover = (m: number) => {
  slider().value = String(m);
  slider().dispatchEvent(new Event("input", { bubbles: true }));
};
const campo = (c: string) => raiz.querySelector(`[data-campo="${c}"]`)?.textContent;
const br = (n: number) => Math.round(n).toLocaleString("pt-BR");
const fora = (c: Cadeia, limiar: number) => cenario.upas.filter((u) => u.cadeia === c && u.distRotaM > limiar);
const foraTodas = (limiar: number) => cenario.upas.filter((u) => u.distRotaM > limiar);
const matriz = () => raiz.querySelector('table[data-campo="matriz"]')!;
const linhasFora = () => [...raiz.querySelectorAll<HTMLElement>('table[data-campo="nao-atendidas"] tbody tr')];

describe("montagem", () => {
  it("sem cenário carregado não consulta o cenário nem lança", async () => {
    const { cenarioAtual } = await import("../../src/data/repository");
    reiniciarStore();
    document.body.innerHTML = "";
    const r = document.createElement("div");
    expect(() => montarCadeiasPanel(r)).not.toThrow();
    expect(cenarioAtual).not.toHaveBeenCalled();
    expect(r.textContent).toContain("Aguardando o cenário");
  });

  it("o chip da base LUPA (C-2) e o aviso da heurística (C-7) estão no painel antes de qualquer cadeia", () => {
    expect(store.cadeia).toBeNull();
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
    const aviso = raiz.querySelector('[data-campo="aviso-heuristica"]')!;
    expect(aviso.textContent).toContain(AVISO_HEURISTICA);
    expect(AVISO_HEURISTICA).toBe("ordenação heurística; roteirização real exige ArcGIS Network Analyst (VRP)");
    expect(aviso.hasAttribute("closable")).toBe(false);
    expect(aviso.hasAttribute("open")).toBe(true);
  });

  it("seletor tem as 8 cadeias mais a opção vazia", () => {
    const valores = [...seletor().querySelectorAll("option")].map((o) => o.getAttribute("value"));
    expect(valores).toEqual(["", "leite", "ovos", "hortalicas", "cafe", "cana", "citros", "graos", "corte"]);
  });

  it("sem cadeia não há tonelagem na tela: nada de toneladas somadas entre cadeias (R-VALOR)", () => {
    expect(raiz.textContent).not.toContain("t/ano");
    // A visão geral desenha as não atendidas de TODAS as cadeias, e nenhuma sequência (que é de uma cadeia só).
    expect(mapa.at(-1)!.naoAtendidas).toHaveLength(foraTodas(1000).length);
    expect(mapa.at(-1)!.sequencia).toEqual([]);
  });
});

describe("regra do limiar (FR-055)", () => {
  it("o texto diz linha reta, camada L5 'Distância das Rotas', padrão 1.000 m e a faixa 200 a 7.000", () => {
    const t = textoDoLimiar(1000);
    for (const parte of ["linha reta", "L5", "Distância das Rotas", "1.000 m", "200", "7.000"]) expect(t).toContain(parte);
  });
  it("o tooltip e o nome acessível do botão de informação levam o mesmo texto", () => {
    const tip = raiz.querySelector('[data-campo="tooltip-limiar"]')!;
    const botao = raiz.querySelector('[data-acao="regra-limiar"]')!;
    expect(tip.textContent).toBe(textoDoLimiar(1000));
    expect(botao.getAttribute("aria-label")).toContain(textoDoLimiar(1000));
    mover(2500);
    expect(tip.textContent).toBe(textoDoLimiar(2500));
    expect(botao.getAttribute("aria-label")).toContain(textoDoLimiar(2500));
  });
});

describe("uma cadeia escolhida", () => {
  it("a contagem de não atendidas é a de um filtro independente sobre as UPAs, com total e percentual", () => {
    escolher("leite");
    const n = fora("leite", 1000).length;
    const total = cenario.upas.filter((u) => u.cadeia === "leite").length;
    expect(store.cadeia).toBe("leite");
    expect(campo("total")).toBe(br(total));
    expect(campo("nao-atendidas")).toBe(`${br(n)} (${((100 * n) / total).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)`);
    expect(campo("vivo")).toContain(`${br(n)} de ${br(total)} propriedades de Leite`);
  });

  it("mexer no limiar muda a contagem ao vivo, e o mapa recebe exatamente as UPAs não atendidas", () => {
    escolher("leite");
    const a = fora("leite", 1000).length;
    mover(600);
    const b = fora("leite", 600).length;
    expect(b).toBeGreaterThan(a);
    expect(campo("nao-atendidas")).toContain(br(b));
    const dados = mapa.at(-1)!;
    expect(dados.naoAtendidas.map((u) => u.id).sort()).toEqual(fora("leite", 600).map((u) => u.id).sort());
    mover(2000);
    expect(mapa.at(-1)!.naoAtendidas).toHaveLength(fora("leite", 2000).length);
  });

  it("o limiar é preso a 200–7.000 m, em passos de 100", () => {
    mover(99999);
    expect(store.limiarDistM).toBe(7000);
    mover(3);
    expect(store.limiarDistM).toBe(200);
    mover(1234);
    expect(store.limiarDistM).toBe(1200);
  });

  it("acima da maior distância do cenário a contagem é zero e a tela diz por quê", () => {
    escolher("leite");
    mover(LIMIAR_MAX_M);
    expect(campo("nao-atendidas")).toContain("0 (0%)");
    const maior = Math.max(...cenario.upas.map((u) => u.distRotaM));
    expect(campo("dica-limiar")).toBe(textoDoTeto(maior));
    expect(campo("dica-limiar")).toContain(`Nenhuma UPA além de ${br(maior)} m`);
    expect(campo("dica-limiar")).toContain("rede viária real deste cenário");
    expect(campo("dica-limiar")).toContain("sem as ruas das cidades");
    expect(mapa.at(-1)!.naoAtendidas).toEqual([]);
  });

  it("trocar de cadeia reordena a lista de rotas", () => {
    const ids = () => [...raiz.querySelectorAll("li[data-id]")].map((e) => (e as HTMLElement).dataset["id"]);
    escolher("leite");
    const leite = ids();
    escolher("citros");
    const citros = ids();
    expect(leite.length).toBeGreaterThan(0);
    expect(citros.length).toBeGreaterThan(0);
    expect(citros).not.toEqual(leite);
  });

  it("toneladas aparecem só da cadeia escolhida, iguais à soma das UPAs dela", () => {
    escolher("ovos");
    const t = cenario.upas.filter((u) => u.cadeia === "ovos").reduce((a, u) => a + u.producaoTAno, 0);
    expect(campo("toneladas")).toBe(`${br(t)} t/ano`);
  });

  it("voltar a nenhuma cadeia volta à visão geral: todas as não atendidas, sem sequência", () => {
    escolher("leite");
    expect(mapa.at(-1)!.sequencia.length).toBeGreaterThan(0);
    escolher("");
    expect(store.cadeia).toBeNull();
    expect(mapa.at(-1)!.naoAtendidas).toHaveLength(foraTodas(1000).length);
    expect(mapa.at(-1)!.sequencia).toEqual([]);
  });
});

describe("hierarquia e rótulo do caminho", () => {
  it("a sequência vem antes do ranking por caminho, e o ranking diz que são produtores cujo caminho passa pelo trecho", () => {
    escolher("leite");
    const seq = raiz.querySelector(".iea-cadeias__bloco--destaque")!;
    const rank = raiz.querySelector(".iea-cadeias__bloco--secundario")!;
    expect(seq.compareDocumentPosition(rank) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(seq.textContent).toContain("Sequência de coleta");
    expect(rank.textContent).toContain("produtores cujo caminho até a sede passa por este trecho");
    expect(rank.textContent).not.toContain("produtores ·");
  });
});

describe("sem dupla contagem", () => {
  it("a cópia paralela da via principal fica fora da lista de rotas e da sequência", () => {
    escolher("leite");
    const idsNaTela = [...raiz.querySelectorAll<HTMLElement>("[data-id]")].map((e) => e.dataset["id"]);
    expect(idsNaTela).not.toContain(copiaId);
    const topo = visaoDeCadeia(cenarioComCopia, store.contexto!, "leite", 1000).ranking[0]!;
    expect(cenarioComCopia.segmentos.find((s) => s.id === copiaId)!.upasAtendidas).toEqual(cenario.segmentos.find((s) => s.id === topo.id)!.upasAtendidas);
    expect(mapa.at(-1)!.sequencia.map((s) => s.id)).not.toContain(copiaId);
  });

  it("produtores alcançados pela sequência são a UNIÃO: menos que a soma por rota, e o texto da tela usa a união", () => {
    escolher("leite");
    const v = visaoDeCadeia(cenarioComCopia, store.contexto!, "leite", 1000);
    const somaPorRota = v.sequencia.reduce((a, p) => a + p.seg.nUpas, 0);
    const uniao = new Set(v.sequencia.flatMap((p) => p.seg.upasAtendidas));
    expect(v.produtoresNaSequencia).toBe(uniao.size);
    expect(uniao.size).toBeLessThan(somaPorRota);
    expect(v.sequencia.reduce((a, p) => a + p.novos, 0)).toBe(uniao.size);
    expect(campo("produtores-sequencia")).toContain(`alcançam ${br(uniao.size)} produtores distintos`);
    expect(campo("produtores-sequencia")).not.toContain(br(somaPorRota) + " produtores");
  });

  it("cada rota do ranking conta só os produtores da cadeia que ela atende a até o limiar", () => {
    const v = visaoDeCadeia(cenarioComCopia, store.contexto!, "leite", 1000);
    const upas = new Map(cenario.upas.map((u) => [u.id, u]));
    for (const s of v.ranking) {
      const original = cenario.segmentos.find((o) => o.id === s.id)!;
      const esperados = original.upasAtendidas.filter((id) => upas.get(id)!.cadeia === "leite" && upas.get(id)!.distRotaM <= 1000);
      expect(s.nUpas).toBe(esperados.length);
    }
    expect(v.ranking.map((s) => s.nUpas)).toEqual([...v.ranking.map((s) => s.nUpas)].sort((a, b) => b - a));
  });
});

describe("tabela município × cadeia (FR-056)", () => {
  it("município sem UPA da cadeia mostra —, nunca NaN", () => {
    const sem = { ...cenarioComCopia, upas: cenario.upas.filter((u) => !(u.municipio === "Adolfo" && u.cadeia === "leite")) };
    montar(sem);
    const linha = [...matriz().querySelectorAll("tbody tr")].find((tr) => tr.querySelector("th")!.textContent === "Adolfo")!;
    expect(linha.querySelector('td[data-cadeia="leite"]')!.textContent).toBe("—");
    expect(matriz().textContent).not.toContain("NaN");
  });

  it("uma linha por município do cenário, oito colunas de cadeia, e a coluna da cadeia escolhida em destaque", () => {
    escolher("cafe");
    expect(matriz().querySelectorAll("tbody tr")).toHaveLength(cenario.municipios.length);
    expect(matriz().querySelectorAll("thead th")).toHaveLength(9);
    expect(matriz().querySelectorAll("thead th.iea-cadeias__col-ativa")).toHaveLength(1);
    expect(matriz().querySelector("thead th.iea-cadeias__col-ativa")!.textContent).toBe("Café");
  });
});

describe("Ver", () => {
  it("o botão da rota chama aoSelecionar com o id; o da propriedade chama aoDestacarUpa", () => {
    const aoSelecionar = vi.fn();
    const aoDestacarUpa = vi.fn();
    montar(cenarioComCopia, { aoSelecionar, aoDestacarUpa });
    escolher("leite");
    const primeiraRota = raiz.querySelector<HTMLElement>('li[data-id] [data-acao="ver"]')!;
    const idRota = primeiraRota.closest<HTMLElement>("li")!.dataset["id"]!;
    primeiraRota.click();
    expect(aoSelecionar).toHaveBeenCalledWith(idRota);
    const primeiraUpa = raiz.querySelector<HTMLElement>('tr[data-upa] [data-acao="ver-upa"]')!;
    primeiraUpa.click();
    expect(aoDestacarUpa).toHaveBeenCalledWith(primeiraUpa.closest<HTMLElement>("tr")!.dataset["upa"]);
    const maisLonge = fora("leite", 1000).sort((a, b) => b.distRotaM - a.distRotaM)[0]!;
    expect(aoDestacarUpa.mock.calls[0]![0]).toBe(maisLonge.id);
  });
});

describe("estado da store", () => {
  it("mudar cadeia e limiar por fora da interface repinta o painel e os controles", () => {
    atualizar({ cadeia: "corte", limiarDistM: 1500 });
    expect(seletor().value).toBe("corte");
    expect(Number(slider().value)).toBe(1500);
    expect(campo("nao-atendidas")).toContain(br(fora("corte", 1500).length));
  });
});

describe("visão geral: a resposta antes de escolher uma cadeia", () => {
  it("diz quantas propriedades da regional estão fora do alcance de uma rota, e qual cadeia tem mais", () => {
    const n = foraTodas(1000).length;
    expect(campo("vivo")).toContain(`${br(n)} de ${br(cenario.upas.length)} propriedades`);
    const porCadeia = new Map<string, number>();
    for (const u of foraTodas(1000)) porCadeia.set(u.cadeia, (porCadeia.get(u.cadeia) ?? 0) + 1);
    const nomes: Record<string, string> = { leite: "Leite", ovos: "Ovos", hortalicas: "Hortaliças", cafe: "Café", cana: "Cana", citros: "Citros", graos: "Grãos", corte: "Corte" };
    const maior = [...porCadeia.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
    expect(campo("vivo")).toContain(nomes[maior]!);
  });

  it("compara as oito cadeias, cada uma com quantas e quantos % estão fora; clicar escolhe a cadeia", () => {
    const botoes = [...raiz.querySelectorAll<HTMLButtonElement>('[data-acao="escolher-cadeia"]')];
    expect(botoes.map((b) => b.dataset["cadeia"])).toEqual(["leite", "ovos", "hortalicas", "cafe", "cana", "citros", "graos", "corte"]);
    const leite = botoes.find((b) => b.dataset["cadeia"] === "leite")!.closest("tr")!;
    expect(leite.querySelector('[data-col="fora"]')!.textContent).toBe(br(fora("leite", 1000).length));
    botoes.find((b) => b.dataset["cadeia"] === "ovos")!.click();
    expect(store.cadeia).toBe("ovos");
  });
});

describe("a tabela das não atendidas, embaixo", () => {
  it("lista as não atendidas da cadeia, da mais distante para a mais próxima, até o limite", () => {
    escolher("leite");
    const esperadas = fora("leite", 1000).sort((a, b) => b.distRotaM - a.distRotaM || (a.id < b.id ? -1 : 1));
    expect(linhasFora().length).toBe(Math.min(LIMITE_LINHAS_CADEIAS, esperadas.length));
    expect(linhasFora()[0]!.dataset["upa"]).toBe(esperadas[0]!.id);
  });

  it("tem cabeçalho de coluna, propriedade como cabeçalho de linha e a distância à direita", () => {
    escolher("leite");
    const t = raiz.querySelector('table[data-campo="nao-atendidas"]')!;
    expect([...t.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Propriedade", "Município", "Cadeia", "Distância até a rota (m)", "Valor da produção (R$/ano)"]);
    expect(t.querySelector('tbody th[scope="row"] [data-acao="ver-upa"]')).not.toBeNull();
    expect(t.querySelector("td.iea-grade__num")).not.toBeNull();
  });

  it("na visão geral lista as não atendidas de todas as cadeias; a barra traz a contagem e o CSV", () => {
    const cadeias = new Set(linhasFora().map((tr) => tr.querySelector('[data-col="cadeia"]')!.textContent));
    expect(cadeias.size).toBeGreaterThan(1);
    const barra = raiz.querySelector(".iea-grade__ferramentas")!;
    expect(barra.querySelector('[data-acao="csv"]')).not.toBeNull();
    expect(barra.querySelector('[data-campo="contagem"]')!.textContent).toMatch(/\d/);
  });
});

describe("as três zonas: parâmetros à esquerda, resultado à direita, tabelas embaixo", () => {
  let resultados: HTMLElement;
  let tabela: HTMLElement;
  beforeEach(() => {
    resultados = document.createElement("div");
    tabela = document.createElement("div");
    montar(cenarioComCopia, { zonas: { resultados, tabela } });
    document.body.append(resultados, tabela);
  });

  it("à esquerda: cadeia, limiar e o chip da base", () => {
    expect(raiz.querySelector('select[data-campo="cadeia"]')).not.toBeNull();
    expect(raiz.querySelector('input[data-campo="limiar"]')).not.toBeNull();
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
    expect(raiz.querySelector('[data-campo="vivo"]')).toBeNull();
  });

  it("à direita: a leitura, a comparação entre cadeias e a sequência de coleta", () => {
    expect(resultados.querySelector('[data-campo="vivo"]')).not.toBeNull();
    expect(resultados.querySelector('[data-acao="escolher-cadeia"]')).not.toBeNull();
    expect(resultados.querySelector('[data-campo="aviso-heuristica"]')).not.toBeNull();
  });

  it("embaixo: as não atendidas e a matriz município × cadeia", () => {
    expect(tabela.querySelector('table[data-campo="nao-atendidas"]')).not.toBeNull();
    expect(tabela.querySelector('table[data-campo="matriz"]')).not.toBeNull();
  });
});

describe("o desenho só vive com a página aberta", () => {
  it("fechar a página limpa o mapa; reabrir repõe o desenho", () => {
    expect(mapa.at(-1)).not.toBeNull();
    atualizar({ pagina: "acesso" });
    expect(mapa.at(-1)).toBeNull();
    atualizar({ pagina: "cadeias" });
    expect(mapa.at(-1)!.naoAtendidas.length).toBeGreaterThan(0);
  });
});
