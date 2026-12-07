// As duas zonas novas do layout (orientação do Raul, 2026-11): resultados à direita, tabelas embaixo. O painel da
// esquerda continua sendo dos filtros, e não recolhe; estas recolhem, porque ocupam mapa e nem sempre estão em uso.
import { beforeEach, describe, expect, it } from "vitest";
import { montarZona, type Zona } from "../../src/ui/common/Zona";

const botao = (z: Zona): HTMLButtonElement => z.elemento.querySelector<HTMLButtonElement>('[data-acao="recolher"]')!;
const corpo = (z: Zona): HTMLElement => z.elemento.querySelector<HTMLElement>(".iea-zona__corpo")!;

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("zona de resultados e de tabelas", () => {
  it("nasce escondida e só aparece quando recebe conteúdo", () => {
    const z = montarZona("dir");
    expect(z.elemento.hidden).toBe(true);
    expect(z.visivel()).toBe(false);
    const c = document.createElement("div");
    z.mostrar("Resultados", c);
    expect(z.visivel()).toBe(true);
    expect(z.elemento.querySelector(".iea-zona__titulo")!.textContent).toBe("Resultados");
    expect(z.elemento.getAttribute("aria-label")).toBe("Resultados");
  });

  it("reparenta o nó vivo, sem clonar: os ouvintes da página sobrevivem à troca", () => {
    const z = montarZona("baixo");
    const c = document.createElement("button");
    let cliques = 0;
    c.addEventListener("click", () => cliques++);
    z.mostrar("Tabela", c);
    expect(corpo(z).firstElementChild).toBe(c);
    c.click();
    expect(cliques).toBe(1);
  });

  it("recolhe e expande pelo botão do cabeçalho, com aria-expanded acompanhando", () => {
    const z = montarZona("dir");
    z.mostrar("Resultados", document.createElement("div"));
    expect(botao(z).getAttribute("aria-expanded")).toBe("true");
    expect(botao(z).getAttribute("aria-controls")).toBe(corpo(z).id);
    botao(z).click();
    expect(z.recolhida()).toBe(true);
    expect(z.elemento.dataset["recolhida"]).toBe("true");
    expect(corpo(z).hidden).toBe(true);
    expect(botao(z).getAttribute("aria-expanded")).toBe("false");
    expect(botao(z).getAttribute("aria-label")).toBe("Expandir resultados");
    botao(z).click();
    expect(z.recolhida()).toBe(false);
    expect(corpo(z).hidden).toBe(false);
    expect(botao(z).getAttribute("aria-label")).toBe("Recolher resultados");
  });

  it("a zona de baixo fala de tabela, não de resultados", () => {
    const z = montarZona("baixo");
    z.mostrar("Propriedades", document.createElement("div"));
    expect(z.elemento.classList.contains("iea-zona--baixo")).toBe(true);
    expect(botao(z).getAttribute("aria-label")).toBe("Recolher tabela");
  });

  it("recolhida continua recolhida quando outra página entra: quem recolheu foi o gestor, não a página", () => {
    const z = montarZona("dir");
    z.mostrar("A", document.createElement("div"));
    botao(z).click();
    z.esconder();
    expect(z.visivel()).toBe(false);
    z.mostrar("B", document.createElement("div"));
    expect(z.recolhida()).toBe(true);
    expect(corpo(z).hidden).toBe(true);
  });

  it("avisa quem montou a cada recolher e expandir (o shell move os controles do mapa)", () => {
    const vistos: boolean[] = [];
    const z = montarZona("dir", { aoAlternar: (r) => vistos.push(r) });
    z.mostrar("A", document.createElement("div"));
    botao(z).click();
    botao(z).click();
    expect(vistos).toEqual([true, false]);
  });
});
