import { describe, expect, it } from "vitest";
import { TEXTO_SELO, criarSeloSimulado } from "../../src/ui/common/SeloSimulado";

describe("selo de dado simulado (C-1, FR-109)", () => {
  it("traz exatamente o texto da spec", () => {
    expect(TEXTO_SELO).toBe("Dados simulados");
    expect(criarSeloSimulado().textContent).toBe(TEXTO_SELO);
  });

  it("não é dispensável: nenhum botão, link, campo ou elemento focável dentro dele", () => {
    const selo = criarSeloSimulado();
    expect(selo.querySelector("button, a, input, calcite-button, calcite-action, [tabindex], [role='button']")).toBeNull();
  });

  it("é anunciado como status", () => {
    expect(criarSeloSimulado().getAttribute("role")).toBe("status");
  });
});
