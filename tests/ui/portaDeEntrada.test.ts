import { describe, expect, it } from "vitest";
import {
  DETALHE_PUBLICO,
  ROTULO_ENTERPRISE,
  ROTULO_PUBLICO,
  consumirEntradaEscolhida,
  marcarEntradaEscolhida,
  montarPortaDeEntrada,
  rotuloContinuar,
} from "../../src/ui/common/PortaDeEntrada";

/*
 * A PORTA DE ENTRADA (Bloco Y, D-045).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "Há dois botões" passa com um deles em destaque primário e o
 * outro descrito pelo que lhe falta ("versão limitada, sem dados reais") — que é exatamente a tela que
 * D-045 proibiu, porque a lei offline diz que o caminho público É a demonstração. Passa também com um
 * botão Enterprise DESABILITADO quando não há credencial, que O-002 proíbe ao pé da letra.
 */

const montar = (o: Parameters<typeof montarPortaDeEntrada>[0]) => {
  document.body.innerHTML = "";
  const porta = montarPortaDeEntrada(o);
  document.body.append(porta);
  return porta;
};
const vias = (p: HTMLElement) => [...p.querySelectorAll<HTMLButtonElement>("button[data-via]")];
const via = (p: HTMLElement, chave: string) => p.querySelector<HTMLButtonElement>(`button[data-via="${chave}"]`);
const nada = (): void => undefined;

describe("Y-003: sem credencial, NÃO HÁ segundo botão", () => {
  it("nenhum botão Enterprise, nem desabilitado, nem com cadeado", () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: false });
    expect(vias(p).length).toBe(1);
    expect(via(p, "enterprise")).toBeNull();
    expect(p.querySelectorAll("button[disabled]").length, "botão morto é promessa que a tela não cumpre").toBe(0);
    expect(p.textContent).not.toMatch(/Enterprise/);
  });

  it("com credencial, aparecem os dois", () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true });
    expect(vias(p).length).toBe(2);
    expect(via(p, "enterprise")?.textContent).toContain(ROTULO_ENTERPRISE);
  });
});

describe("Y-004: peso visual igual, e o público dito pelo que É", () => {
  it("os dois botões têm EXATAMENTE a mesma lista de classe", () => {
    // É isto que torna "peso igual" verificável em vez de opinável. Um `botao--primario` em qualquer
    // um dos dois reprova aqui, e é para reprovar.
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true });
    const [a, b] = vias(p);
    expect([...a!.classList].sort()).toEqual([...b!.classList].sort());
    expect(a!.className).not.toMatch(/primario|destaque/);
  });

  it("o rótulo público é o texto exigido, literal", () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true });
    expect(via(p, "publico")?.textContent).toContain(ROTULO_PUBLICO);
    expect(ROTULO_PUBLICO).toBe("Demonstração completa · dados simulados");
  });

  it("o público NÃO é descrito pelo que lhe falta", () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true });
    const texto = `${via(p, "publico")?.textContent ?? ""} ${DETALHE_PUBLICO}`.toLowerCase();
    for (const palavra of ["limitad", "sem acesso", "apenas", "restrit", "versão reduzida", "não inclui"])
      expect(texto, `o caminho público foi descrito pela falta: "${palavra}"`).not.toContain(palavra);
    expect(texto).toContain("completa");
  });
});

describe("Y-005: havendo sessão, o rótulo muda", () => {
  it('oferece "Continuar como ‹usuário›" em vez de pedir login de novo', () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true, sessao: { usuario: "rlotte" } });
    expect(via(p, "enterprise")?.textContent).toContain(rotuloContinuar("rlotte"));
    expect(via(p, "enterprise")?.textContent).not.toContain(ROTULO_ENTERPRISE);
  });

  it("sem sessão, pede o login", () => {
    const p = montar({ aoEntrarPublico: nada, aoEntrarEnterprise: nada, authDisponivel: true, sessao: null });
    expect(via(p, "enterprise")?.textContent).toContain(ROTULO_ENTERPRISE);
  });
});

describe("os dois caminhos chamam quem deve", () => {
  it("cada botão dispara só o seu", () => {
    let publico = 0;
    let enterprise = 0;
    const p = montar({ aoEntrarPublico: () => (publico += 1), aoEntrarEnterprise: () => (enterprise += 1), authDisponivel: true });
    via(p, "publico")!.click();
    expect([publico, enterprise]).toEqual([1, 0]);
    via(p, "enterprise")!.click();
    expect([publico, enterprise]).toEqual([1, 1]);
  });
});

describe("Y-010: a escolha de entrada não volta depois do login", () => {
  it("a marca é CONSUMIDA na leitura: vale para a recarga seguinte e só para ela", () => {
    sessionStorage.clear();
    expect(consumirEntradaEscolhida(), "sem marca, o splash abre — comportamento de sempre").toBe(false);
    marcarEntradaEscolhida();
    expect(consumirEntradaEscolhida(), "a recarga do login não reabre a escolha").toBe(true);
    expect(consumirEntradaEscolhida(), "a visita SEGUINTE vê o splash inteiro").toBe(false);
  });

  it("sem armazenamento disponível, cai no comportamento de hoje em vez de quebrar", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("armazenamento bloqueado");
      },
    });
    try {
      expect(() => marcarEntradaEscolhida()).not.toThrow();
      expect(consumirEntradaEscolhida()).toBe(false);
    } finally {
      if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    }
  });
});
