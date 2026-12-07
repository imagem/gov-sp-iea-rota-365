import { describe, expect, it, vi } from "vitest";
import { montarTelaDeCredenciamento } from "../../src/ui/common/TelaDeCredenciamento";

/*
 * A tela de credenciamento: UMA janela sobre fundo escuro, na abertura. Dois caminhos de peso visual igual
 * (Y-004): entrar com o portal, ou seguir sem login sobre dados simulados — descrito pelo que É, nunca pelo que falta.
 */
const montar = (o: Partial<Parameters<typeof montarTelaDeCredenciamento>[0]> = {}) => {
  document.body.innerHTML = "";
  const aoEntrarPublico = vi.fn();
  const aoEntrarEnterprise = vi.fn();
  const tela = montarTelaDeCredenciamento({ aoEntrarPublico, aoEntrarEnterprise, portal: "portal.exemplo.gov.br", ...o });
  document.body.append(tela.elemento);
  return { tela, aoEntrarPublico, aoEntrarEnterprise };
};
const botao = (via: string): HTMLButtonElement | null => document.querySelector(`button[data-via="${via}"]`);

describe("a janela de credenciamento", () => {
  it("é um diálogo modal, nasce fechada e abre sobre o fundo escuro", () => {
    const { tela } = montar();
    expect(tela.elemento.getAttribute("role")).toBe("dialog");
    expect(tela.elemento.getAttribute("aria-modal")).toBe("true");
    expect(tela.elemento.hidden).toBe(true);
    tela.abrir();
    expect(tela.elemento.hidden).toBe(false);
    expect(tela.elemento.querySelector(".iea-credencial__fundo")).not.toBeNull();
  });

  it("se apresenta como Rota 365, com o logo e o subtítulo da regional", () => {
    montar();
    expect(document.querySelector("#iea-credencial-titulo")?.textContent).toBe("Entrar no Rota 365");
    const logo = document.querySelector<HTMLImageElement>(".iea-credencial__logo");
    expect(logo?.getAttribute("src")).toContain("rota-365-logo-horizontal-dark.svg");
    expect(logo?.alt).toBe("Rota 365");
    expect(document.querySelector(".iea-credencial__subtitulo")?.textContent).toContain("CATI-SJRP");
  });

  it("oferece os dois caminhos, com a mesma classe de botão", () => {
    montar();
    expect(botao("enterprise")?.textContent).toContain("Entrar com ArcGIS Enterprise");
    expect(botao("publico")?.textContent).toContain("sem login");
    expect(botao("enterprise")?.className).toBe(botao("publico")?.className);
  });

  it("diz de que portal é o login e que a senha só é digitada lá", () => {
    montar();
    expect(document.body.textContent).toContain("portal.exemplo.gov.br");
    expect(document.body.textContent).toMatch(/senha é digitada somente no portal/);
  });

  it("entrar sem login fecha a janela e avisa", () => {
    const { tela, aoEntrarPublico } = montar();
    tela.abrir();
    botao("publico")!.click();
    expect(aoEntrarPublico).toHaveBeenCalledOnce();
    expect(tela.elemento.hidden).toBe(true);
  });

  it("entrar com o portal avisa, e fecha a janela", () => {
    const { tela, aoEntrarEnterprise } = montar();
    tela.abrir();
    botao("enterprise")!.click();
    expect(aoEntrarEnterprise).toHaveBeenCalledOnce();
    expect(tela.elemento.hidden).toBe(true);
  });

  it("Escape é entrar sem login: o caminho seguro é o padrão", () => {
    const { tela, aoEntrarPublico } = montar();
    tela.abrir();
    tela.elemento.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(aoEntrarPublico).toHaveBeenCalledOnce();
  });

  it("com sessão detectada, o caminho do portal vira continuar, e ninguém loga duas vezes", () => {
    montar({ sessao: { usuario: "ana" } });
    expect(botao("enterprise")?.textContent).toContain("Continuar como ana");
  });

  it("explica o que cada caminho dá, sem descrever o público pelo que lhe falta", () => {
    montar();
    const publico = botao("publico")!.closest("[data-caminho]")?.textContent ?? document.body.textContent ?? "";
    expect(publico).not.toMatch(/limitad|bloquead|restri/i);
    expect(document.body.textContent).toContain("Acrescenta as camadas publicadas no portal e a página Relações, de análise por grafo.");
    expect(document.body.textContent).not.toMatch(/Knowledge|Network Analysis/);
  });
});
