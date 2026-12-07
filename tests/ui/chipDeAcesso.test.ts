import { beforeEach, describe, expect, it } from "vitest";
import { criarChipDeAcesso, TEXTO_CHIP_VISITANTE, textoChipConectado } from "../../src/ui/common/ChipDeAcesso";

/*
 * O CHIP DE ACESSO na barra (D-045): diz, o tempo todo, em qual dos dois caminhos a pessoa está.
 * O visitante é descrito pelo que É (Y-004), e a forma do glifo também muda (C-9): não é só cor.
 */

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("o chip de acesso", () => {
  it("sem sessão: visitante, no mesmo vocabulário da porta de entrada", () => {
    const chip = criarChipDeAcesso(null);
    document.body.append(chip.elemento);
    expect(chip.elemento.getAttribute("role")).toBe("status");
    expect(chip.elemento.dataset["acesso"]).toBe("publico");
    expect(chip.elemento.textContent).toBe(TEXTO_CHIP_VISITANTE);
    expect(chip.elemento.textContent).not.toMatch(/limitad|bloquead|restri/i);
  });

  it("com sessão: conectado como o usuário", () => {
    const chip = criarChipDeAcesso({ usuario: "ana" });
    expect(chip.elemento.dataset["acesso"]).toBe("enterprise");
    expect(chip.elemento.textContent).toBe(textoChipConectado("ana"));
    expect(chip.elemento.textContent).toContain("ana");
  });

  it("atualizar troca o estado sem recriar o elemento", () => {
    const chip = criarChipDeAcesso(null);
    const antes = chip.elemento;
    chip.atualizar({ usuario: "ana" });
    expect(chip.elemento).toBe(antes);
    expect(chip.elemento.dataset["acesso"]).toBe("enterprise");
    chip.atualizar(null);
    expect(chip.elemento.dataset["acesso"]).toBe("publico");
    expect(chip.elemento.textContent).toBe(TEXTO_CHIP_VISITANTE);
  });

  it("a forma do glifo difere entre os dois estados (C-9) e o glifo é decorativo", () => {
    const chip = criarChipDeAcesso(null);
    const forma = () => chip.elemento.querySelector("svg")!.innerHTML;
    const glifo = chip.elemento.querySelector("svg")!;
    expect(glifo.getAttribute("aria-hidden")).toBe("true");
    const publico = forma();
    chip.atualizar({ usuario: "ana" });
    expect(forma()).not.toBe(publico);
  });

  it("não reusa a classe `iea-acesso`, que é a raiz da página Acesso e tem regras próprias", () => {
    const chip = criarChipDeAcesso(null);
    expect(chip.elemento.classList.contains("iea-acesso")).toBe(false);
    expect(chip.elemento.className).toBe("iea-chip-acesso");
  });

  it("não é interativo: sem botão, sem foco", () => {
    const chip = criarChipDeAcesso(null);
    expect(chip.elemento.querySelector("button, a, [tabindex]")).toBeNull();
  });
});
