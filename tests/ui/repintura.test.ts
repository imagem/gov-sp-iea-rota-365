import { beforeEach, describe, expect, it } from "vitest";
import { abrirProveniencia, atualizarProveniencia, vincularProveniencia } from "../../src/ui/panels/ProvenienciaPanel";

let conteudo: HTMLElement;
let aberto: boolean;
beforeEach(() => {
  document.body.innerHTML = "";
  conteudo = document.createElement("div");
  document.body.append(conteudo);
  aberto = false;
  vincularProveniencia({ conteudo, expandir: () => (aberto = true), aberto: () => aberto });
});

describe("repintura da ficha", () => {
  it("com o painel fechado não pinta nada (o boot não paga repinturas)", () => {
    atualizarProveniencia({ seed: 11 });
    atualizarProveniencia({ camadas: { municipios: { origem: "simulado" } } });
    expect(conteudo.childElementCount).toBe(0);
  });

  it("ao abrir, pinta com o estado acumulado", () => {
    atualizarProveniencia({ seed: 12, cenario: { origem: "gerado-no-navegador" } });
    abrirProveniencia();
    expect(aberto).toBe(true);
    expect(conteudo.textContent).toContain("seed 12");
  });

  it("atualização sem mudança de conteúdo não toca o DOM", () => {
    abrirProveniencia();
    const antes = conteudo.firstElementChild;
    atualizarProveniencia({});
    expect(conteudo.firstElementChild).toBe(antes);
  });

  it("atualização com mudança, painel aberto, devolve o foco ao mesmo elemento focável e a rolagem da tabela", () => {
    abrirProveniencia();
    const regioes = conteudo.querySelectorAll<HTMLElement>(".iea-tabela-rolagem");
    regioes[1]!.scrollLeft = 37;
    regioes[1]!.focus();
    expect(document.activeElement).toBe(regioes[1]);

    atualizarProveniencia({ altimetria: { fonte: "hillshade-publico", motivo: "MOTIVO-NOVO" } });

    expect(conteudo.textContent).toContain("MOTIVO-NOVO");
    const depois = conteudo.querySelectorAll<HTMLElement>(".iea-tabela-rolagem");
    expect(depois[1]).not.toBe(regioes[1]); // foi repintado de fato
    expect(document.activeElement).toBe(depois[1]);
  });
});
