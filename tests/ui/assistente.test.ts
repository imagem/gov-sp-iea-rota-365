import { beforeEach, describe, expect, it } from "vitest";
import { FICHAS, SELO_DO_ASSISTENTE, VIZINHAS } from "../../src/state/assistente";
import { PAGINAS, reiniciarStore, store } from "../../src/state/store";
import { ROTULO_CAMPO, TITULO_ASSISTENTE, montarAssistente, type PainelAssistente } from "../../src/ui/common/Assistente";

/*
 * A SOBREPOSIÇÃO DO ASSISTENTE (Bloco X, X-008).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "O painel monta e tem um campo de texto" passa com um assistente
 * que esconde o repertório até alguém errar, que responde a recusa num beco sem saída, e que virou
 * página sem ninguém perceber. As três coisas estão travadas abaixo, lidas do DOM renderizado.
 */

let host: HTMLElement;
let painel: PainelAssistente;
const montar = (): PainelAssistente => {
  reiniciarStore();
  document.body.innerHTML = "";
  host = document.createElement("div");
  document.body.append(host);
  painel = montarAssistente(host);
  painel.abrir();
  return painel;
};

const raiz = () => host.querySelector<HTMLElement>(".iea-assistente")!;
const campo = () => raiz().querySelector<HTMLInputElement>('input[data-campo="pergunta"]')!;
const forma = () => raiz().querySelector<HTMLFormElement>("form")!;
const turnos = () => [...raiz().querySelectorAll<HTMLElement>(".iea-assistente__turno")];
const ultimaResposta = () => [...raiz().querySelectorAll<HTMLElement>(".iea-assistente__turno--assistente")].at(-1)!;
const perguntar = (texto: string): void => {
  campo().value = texto;
  forma().dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
};

beforeEach(() => {
  montar();
});

describe("é sobreposição, não página (X-008)", () => {
  it("não entra em PAGINAS", () => {
    expect([...PAGINAS] as string[]).not.toContain("assistente");
  });

  it("é um diálogo nomeado, que abre e fecha sem mexer na faixa de trabalho", () => {
    expect(raiz().getAttribute("role")).toBe("dialog");
    expect(raiz().getAttribute("aria-label")).toBe(TITULO_ASSISTENTE);
    const paginaAntes = store.pagina;
    painel.fechar();
    expect(painel.aberto()).toBe(false);
    expect(raiz().hidden).toBe(true);
    painel.alternar();
    expect(painel.aberto()).toBe(true);
    expect(store.pagina, "abrir e fechar o assistente não pode trocar a página").toBe(paginaAntes);
  });

  it("Escape fecha", () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(painel.aberto()).toBe(false);
  });
});

describe("o repertório está visível ANTES de qualquer pergunta (X-003)", () => {
  it("todas as fichas estão na tela desde o começo, com rótulo e exemplo", () => {
    const botoes = [...raiz().querySelectorAll<HTMLElement>(".iea-assistente__fichas .iea-assistente__ficha")];
    expect(botoes.length).toBe(FICHAS.length);
    for (const f of FICHAS) {
      const b = botoes.find((x) => x.dataset["intencao"] === f.intencao);
      expect(b, `ficha ausente: ${f.intencao}`).toBeDefined();
      expect(b!.textContent).toContain(f.rotulo);
      expect(b!.textContent, "a ficha ensina o rótulo mas não como perguntar").toContain(f.exemplo);
    }
  });

  it("clicar numa ficha executa, sem ninguém digitar nada", () => {
    const b = raiz().querySelector<HTMLButtonElement>('.iea-assistente__ficha[data-intencao="plano-atual"]')!;
    b.click();
    expect(store.pagina).toBe("plano");
    expect(ultimaResposta().dataset["executou"]).toBe("true");
    expect(turnos().length, "o clique deixa a pergunta e a resposta no log").toBe(2);
  });
});

describe("a recusa é clicável, nunca um beco (X-005, D-046)", () => {
  it('"não sei" vem com as TRÊS vizinhas em botão', () => {
    perguntar("qual é a capital da França");
    const resposta = ultimaResposta();
    expect(resposta.textContent).toMatch(/^Não sei responder isso\. Sei responder: /);
    expect(resposta.dataset["executou"]).toBe("false");
    const saidas = [...raiz().querySelectorAll<HTMLElement>(".iea-assistente__vizinhas .iea-assistente__ficha")];
    expect(saidas.length).toBe(VIZINHAS);
  });

  it("clicar numa vizinha da recusa executa de verdade", () => {
    perguntar("blablabla");
    const saida = raiz().querySelector<HTMLButtonElement>(".iea-assistente__vizinhas .iea-assistente__ficha")!;
    const intencao = saida.dataset["intencao"]!;
    saida.click();
    expect(ultimaResposta().dataset["executou"]).toBe("true");
    expect(store.intencaoAtiva?.id).toBe(intencao);
  });

  it("o pedido que não cabe no vocabulário também oferece saída, e NÃO quebra a tela", () => {
    expect(() => perguntar("rotas de café em Tanabi")).not.toThrow();
    expect(ultimaResposta().textContent).toMatch(/não sei combinar/);
    expect(raiz().querySelectorAll(".iea-assistente__vizinhas .iea-assistente__ficha").length).toBe(VIZINHAS);
  });
});

describe("a conversa", () => {
  it("pergunta e resposta ficam no log, e o campo esvazia", () => {
    perguntar("corredores críticos");
    expect(turnos().length).toBe(2);
    expect(turnos()[0]!.textContent).toBe("corredores críticos");
    expect(turnos()[1]!.textContent).toMatch(/^Abri /);
    expect(campo().value).toBe("");
  });

  it("pergunta vazia não vira turno nenhum", () => {
    perguntar("   ");
    expect(turnos().length).toBe(0);
  });

  it("o log é anunciado a quem lê por áudio", () => {
    const log = raiz().querySelector(".iea-assistente__conversa")!;
    expect(log.getAttribute("role")).toBe("log");
    expect(log.getAttribute("aria-live")).toBe("polite");
  });

  it("o campo tem rótulo acessível, não só placeholder", () => {
    expect(campo().getAttribute("aria-label")).toBe(ROTULO_CAMPO);
  });
});

describe("o selo determinístico (X-007)", () => {
  it("está na tela, literal, e não tem como ser dispensado", () => {
    const selo = raiz().querySelector(".iea-assistente__selo")!;
    expect(selo.textContent).toBe(SELO_DO_ASSISTENTE);
    expect(selo.querySelector("button, a, [tabindex]")).toBeNull();
  });
});

describe("nenhum número é inventado na tela (X-006, C-19)", () => {
  it("todo algarismo da resposta veio da pergunta", () => {
    for (const p of ["propriedades a mais de 30 min da sede", "café entre 400 e 600 m", "plano atual", "oi"]) {
      montar();
      perguntar(p);
      const naPergunta = p.match(/\d+/g) ?? [];
      for (const d of ultimaResposta().textContent?.match(/\d+/g) ?? [])
        expect(naPergunta, `a resposta a "${p}" inventou ${d}`).toContain(d);
    }
  });
});
