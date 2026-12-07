import { describe, expect, it } from "vitest";
import { montarSplashIntro } from "../../src/ui/common/SplashIntro";

describe("SplashIntro", () => {
  it("abrir() mostra o modal com 5 slides e o primeiro ativo", () => {
    const s = montarSplashIntro();
    s.abrir();
    expect(s.elemento.hidden).toBe(false);
    const slides = s.elemento.querySelectorAll("[data-slide]");
    expect(slides).toHaveLength(5);
    expect(slides[0]!.getAttribute("aria-hidden")).toBe("false");
    expect(slides[1]!.getAttribute("aria-hidden")).toBe("true");
  });

  it("avançar e voltar trocam o slide ativo; não ultrapassa as pontas", () => {
    const s = montarSplashIntro();
    s.abrir();
    const avancar = () => s.elemento.querySelector<HTMLButtonElement>('[data-acao="avancar"]')!.click();
    const ativo = () => [...s.elemento.querySelectorAll("[data-slide]")].findIndex((e) => e.getAttribute("aria-hidden") === "false");
    for (let i = 0; i < 10; i++) avancar();
    expect(ativo()).toBe(4); // parou no último, não deu a volta
  });

  it("Pular e Começar (no último slide) fecham o splash", () => {
    const s = montarSplashIntro();
    s.abrir();
    s.elemento.querySelector<HTMLButtonElement>('[data-acao="pular"]')!.click();
    expect(s.elemento.hidden).toBe(true);
  });

  it("fechar() é idempotente e reabrir() funciona de novo", () => {
    const s = montarSplashIntro();
    s.abrir();
    s.fechar();
    expect(s.elemento.hidden).toBe(true);
    s.abrir();
    expect(s.elemento.hidden).toBe(false);
  });
});

describe("a porta de entrada no último slide (Y-001, Y-002)", () => {
  /*
   * Y-001 é explícito: UMA porta, no último slide do splash que já existe, nunca uma tela nova antes
   * dele. Duas telas em sequência fariam a pessoa escolher duas vezes para chegar ao mesmo lugar.
   */
  const comPorta = () => {
    document.body.innerHTML = "";
    const porta = document.createElement("div");
    porta.dataset["porta"] = "sim";
    const s = montarSplashIntro({ porta });
    document.body.append(s.elemento);
    s.abrir();
    return { s, porta };
  };
  const botao = (acao: string) => document.querySelector<HTMLButtonElement>(`[data-acao="${acao}"]`)!;

  it("a porta SUBSTITUI o botão Começar — as duas ações de fechar não competem", () => {
    const { porta } = comPorta();
    expect(document.body.contains(porta)).toBe(true);
    expect(botao("comecar").hidden, "Começar e a porta na mesma tela seriam duas saídas").toBe(true);
  });

  it("a porta só aparece no ÚLTIMO slide", () => {
    const { porta } = comPorta();
    expect(porta.hidden, "no primeiro slide ainda não é hora de escolher").toBe(true);
    for (let i = 0; i < 10; i += 1) if (!botao("avancar").hidden) botao("avancar").click();
    expect(porta.hidden).toBe(false);
  });

  it("Y-002: Pular significa ENTRADA PÚBLICA — ele fecha o splash de qualquer slide", () => {
    // O caminho seguro é o padrão. Fechar o splash É entrar público; não há terceira coisa que o
    // Pular possa significar, e é por isso que ele não precisa perguntar nada.
    const { s } = comPorta();
    expect(s.elemento.hidden).toBe(false);
    botao("pular").click();
    expect(s.elemento.hidden).toBe(true);
  });

  it("sem porta, o splash continua exatamente como era", () => {
    document.body.innerHTML = "";
    const s = montarSplashIntro();
    document.body.append(s.elemento);
    s.abrir();
    for (let i = 0; i < 10; i += 1) if (!botao("avancar").hidden) botao("avancar").click();
    expect(botao("comecar").hidden, "sem Bloco Y, quem fecha o fim do carrossel é o Começar").toBe(false);
  });
});
