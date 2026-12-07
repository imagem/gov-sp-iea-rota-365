import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirPopover, popoverAbertoEm } from "../../src/ui/common/Popover";

let ancora: HTMLButtonElement;
let conteudo: HTMLElement;
let fora: HTMLButtonElement;

const popover = (): HTMLElement | null => document.querySelector<HTMLElement>(".iea-popover-mapa");
const tecla = (key: string): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
};

beforeEach(() => {
  document.body.innerHTML = "";
  ancora = document.createElement("button");
  ancora.textContent = "Camadas";
  fora = document.createElement("button");
  fora.textContent = "Fora";
  conteudo = document.createElement("div");
  const interno = document.createElement("button");
  interno.textContent = "Dentro";
  conteudo.append(interno);
  document.body.append(ancora, fora);
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("abrirPopover", () => {
  it("é vidro forte, ganha o foco e marca a âncora como expandida (C-9)", () => {
    abrirPopover(ancora, conteudo);
    const p = popover()!;
    expect(p.classList.contains("vidro-forte")).toBe(true);
    expect(p.getAttribute("role")).toBe("dialog");
    expect(p.contains(document.activeElement)).toBe(true);
    expect(ancora.getAttribute("aria-expanded")).toBe("true");
    expect(popoverAbertoEm(ancora)).toBe(true);
  });

  it("fecha por Escape e devolve o foco à âncora (C-9)", () => {
    abrirPopover(ancora, conteudo);
    expect(document.activeElement).not.toBe(ancora); // o foco estava dentro: a volta tem de ser feita, não herdada
    tecla("Escape");
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(ancora);
    expect(ancora.getAttribute("aria-expanded")).toBe("false");
  });

  it("Escape devolve o foco à âncora mesmo se o foco já tinha saído do popover", () => {
    abrirPopover(ancora, conteudo);
    fora.focus();
    tecla("Escape");
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(ancora);
  });

  it("outras teclas não fecham", () => {
    abrirPopover(ancora, conteudo);
    tecla("Enter");
    tecla("a");
    expect(popover()).not.toBeNull();
  });

  it("fecha ao clicar fora, e não ao clicar dentro", () => {
    abrirPopover(ancora, conteudo);
    conteudo.querySelector("button")!.click();
    popover()!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(popover()).not.toBeNull();
    fora.click();
    expect(popover()).toBeNull();
    expect(ancora.getAttribute("aria-expanded")).toBe("false");
  });

  it("clicar fora com o foco DENTRO do popover não o devolve à âncora (o foco vai para onde se clicou)", () => {
    abrirPopover(ancora, conteudo);
    expect(popover()!.contains(document.activeElement)).toBe(true); // o caso real: foco dentro
    fora.click();
    expect(popover()).toBeNull();
    expect(document.activeElement).not.toBe(ancora);
  });

  it("aoFechar roda em qualquer fechamento: Escape, clique fora e fechador", () => {
    let n = 0;
    abrirPopover(ancora, conteudo, () => n++);
    tecla("Escape");
    abrirPopover(ancora, conteudo, () => n++);
    fora.click();
    abrirPopover(ancora, conteudo, () => n++)();
    expect(n).toBe(3);
  });

  it("o clique na âncora não conta como fora (quem alterna é o botão)", () => {
    abrirPopover(ancora, conteudo);
    ancora.click();
    expect(popover()).not.toBeNull();
  });

  it("o fechador devolvido fecha, é idempotente e solta os ouvintes", () => {
    const fechar = abrirPopover(ancora, conteudo);
    fechar();
    fechar();
    expect(popover()).toBeNull();
    expect(popoverAbertoEm(ancora)).toBe(false);
    ancora.focus();
    tecla("Escape"); // ouvinte removido: nada a fazer, e nada quebra
    expect(document.activeElement).toBe(ancora);
  });

  it("só um popover por vez: abrir outro fecha o anterior", () => {
    const outra = document.createElement("button");
    document.body.append(outra);
    abrirPopover(ancora, conteudo);
    abrirPopover(outra, document.createElement("div"));
    expect(document.querySelectorAll(".iea-popover-mapa")).toHaveLength(1);
    expect(popoverAbertoEm(ancora)).toBe(false);
    expect(popoverAbertoEm(outra)).toBe(true);
  });

  it("abrir um popover com outro aberto roda só o aoFechar do ANTERIOR, uma vez (cada um limpa o que é seu)", () => {
    const outra = document.createElement("button");
    document.body.append(outra);
    const chamadas: string[] = [];
    abrirPopover(ancora, conteudo, () => chamadas.push("primeiro"));
    abrirPopover(outra, document.createElement("div"), () => chamadas.push("segundo")); // sem clique fora entre os dois
    expect(chamadas).toEqual(["primeiro"]);
    tecla("Escape");
    expect(chamadas).toEqual(["primeiro", "segundo"]);
  });

  // Posicionamento: o jsdom não calcula layout (todo retângulo é 0), então os retângulos são DADOS aqui. O que
  // se afirma é a regra, que é o que estava errado na tela: um botão no pé da trilha abria o painel para baixo,
  // por baixo da faixa inferior (outra linha da grade, que vence no empilhamento).
  const comRetangulo = (el: Element, r: Partial<DOMRect>): void => {
    const cheio = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, ...r } as DOMRect;
    el.getBoundingClientRect = () => cheio;
  };

  it("colocação ao-lado abre À DIREITA da âncora e dentro do limite, não para baixo dela", () => {
    comRetangulo(ancora, { left: 4, right: 44, top: 700, bottom: 740, width: 40, height: 40 });
    // Área do mapa: entre a barra superior e a faixa inferior.
    const limite = (): DOMRect => ({ left: 52, right: 1440, top: 56, bottom: 560, width: 1388, height: 504 }) as DOMRect;
    abrirPopover(ancora, conteudo, undefined, { colocacao: "ao-lado", limite });
    const p = popover()!;
    // O popover só existe depois de aberto; dado o tamanho dele, o reposicionamento por `resize` refaz a conta.
    comRetangulo(p, { width: 340, height: 300 });
    window.dispatchEvent(new Event("resize"));
    expect(parseFloat(p.style.left)).toBeGreaterThanOrEqual(44); // à direita da âncora, dentro do limite
    expect(parseFloat(p.style.top)).toBe(252); // 560 - 300 - 8: encostado no pé da área do mapa, nunca abaixo
    expect(parseFloat(p.style.top) + 300).toBeLessThanOrEqual(560);
    expect(parseFloat(p.style.maxHeight)).toBe(504 - 16);
  });

  it("sem colocação, segue abrindo ABAIXO da âncora (o comportamento de quem não pediu nada)", () => {
    comRetangulo(ancora, { left: 100, right: 140, top: 10, bottom: 50, width: 40, height: 40 });
    abrirPopover(ancora, conteudo);
    const p = popover()!;
    expect(p.style.left).toBe("100px");
    expect(p.style.top).toBe("58px");
  });

  it("mora no BODY, e não dentro do host de sobreposição do mapa (o ramo que fazia isso saiu na Task 6)", () => {
    const host = document.createElement("div");
    host.dataset["sobreposicao"] = "";
    host.append(ancora);
    document.body.append(host);
    abrirPopover(ancora, conteudo);
    expect(popover()!.parentElement).toBe(document.body);
    expect(host.contains(popover())).toBe(false);
  });
});
