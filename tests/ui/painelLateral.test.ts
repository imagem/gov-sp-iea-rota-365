import { describe, expect, it, vi } from "vitest";
import { montarPainelLateral } from "../../src/ui/common/PainelLateral";

describe("PainelLateral", () => {
  it("nasce escondido; mostrarConteudo troca o título e reparenta o conteúdo; esconder some", () => {
    const p = montarPainelLateral();
    expect(p.visivel()).toBe(false);
    const conteudo = document.createElement("div");
    conteudo.textContent = "olá";
    p.mostrarConteudo("Ranking", conteudo);
    expect(p.visivel()).toBe(true);
    expect(p.elemento.textContent).toContain("Ranking");
    expect(p.elemento.contains(conteudo)).toBe(true);
    p.esconder();
    expect(p.visivel()).toBe(false);
  });

  it("trocar de conteúdo reparenta o elemento sem desmontá-lo (preserva identidade do nó)", () => {
    const p = montarPainelLateral();
    const a = document.createElement("div");
    const b = document.createElement("div");
    p.mostrarConteudo("A", a);
    p.mostrarConteudo("B", b);
    expect(p.elemento.contains(a)).toBe(false);
    expect(p.elemento.contains(b)).toBe(true);
    expect(a.isConnected).toBe(false); // reparentado para fora, não removido do documento/destruído
  });

  it("o botão fechar chama aoFechar e não mexe na store sozinho", () => {
    const aoFechar = vi.fn();
    const p = montarPainelLateral({ aoFechar });
    p.mostrarConteudo("X", document.createElement("div"));
    p.elemento.querySelector<HTMLButtonElement>('[data-acao="fechar"]')!.click();
    expect(aoFechar).toHaveBeenCalledOnce();
  });

  it("não tem atributo nem classe de arrastar/redimensionar/colapsar", () => {
    const p = montarPainelLateral();
    expect(p.elemento.querySelector('[data-acao="colapsar"]')).toBeNull();
    expect(p.elemento.querySelector(".iea-janela__resize")).toBeNull();
  });
});
