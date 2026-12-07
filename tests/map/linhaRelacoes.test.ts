// A linha "Grafo de relações" no popover Camadas (D-061): é uma atualização do botão Camadas, não uma janela nova.
// Sem sessão, para quem pode entrar: cadeado + "indisponível para sua conta" (forma e texto, C-9). Com sessão: "Abrir".
import { describe, expect, it } from "vitest";
import { linhaDeRelacoes } from "../../src/map/chrome";

describe("linhaDeRelacoes", () => {
  it("oculta: não há linha", () => {
    expect(linhaDeRelacoes("oculta", () => undefined)).toBeNull();
  });

  it("indisponível: cadeado e o texto do portal, sem botão", () => {
    const li = linhaDeRelacoes("indisponivel", () => undefined)!;
    expect(li.dataset["estado"]).toBe("indisponivel");
    expect(li.textContent).toBe("Grafo de relações — indisponível para sua conta");
    expect(li.querySelector("svg[aria-hidden='true']"), "cadeado como forma").not.toBeNull();
    expect(li.querySelector("button")).toBeNull();
  });

  it("disponível: botão Abrir que abre a página", () => {
    let abriu = 0;
    const li = linhaDeRelacoes("disponivel", () => abriu++)!;
    expect(li.dataset["estado"]).toBe("disponivel");
    expect(li.textContent).toContain("Grafo de relações");
    const b = li.querySelector<HTMLButtonElement>("button[data-acao='abrir-relacoes']")!;
    expect(b.textContent).toBe("Abrir");
    b.click();
    expect(abriu).toBe(1);
  });
});
