/*
 * A sobreposição de uma página só vive enquanto a página está aberta. Sem isto, Cadeias, Acesso e Clusters — que agora
 * abrem com a resposta — deixavam os três desenhos empilhados no mapa, por baixo de qualquer outra página.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { atualizar, reiniciarStore } from "../../src/state/store";
import { mapaDaPagina } from "../../src/ui/common/mapaDaPagina";

let recebidos: (string | null)[];
beforeEach(() => {
  reiniciarStore();
  recebidos = [];
});

describe("mapaDaPagina", () => {
  it("com a página aberta, entrega o desenho; com outra página, entrega null", () => {
    atualizar({ pagina: "cadeias" });
    const m = mapaDaPagina<string>("cadeias", (d) => recebidos.push(d));
    m.enviar("A");
    expect(recebidos.at(-1)).toBe("A");
    atualizar({ pagina: "acesso" });
    expect(recebidos.at(-1)).toBeNull();
    m.desligar();
  });

  it("guarda o último desenho enquanto fechada e o repõe quando a página reabre", () => {
    const m = mapaDaPagina<string>("cadeias", (d) => recebidos.push(d));
    m.enviar("B");
    expect(recebidos.at(-1)).toBeNull();
    atualizar({ pagina: "cadeias" });
    expect(recebidos.at(-1)).toBe("B");
    m.desligar();
  });

  it("não repete o envio quando a store muda sem trocar de página", () => {
    atualizar({ pagina: "cadeias" });
    const m = mapaDaPagina<string>("cadeias", (d) => recebidos.push(d));
    m.enviar("C");
    const n = recebidos.length;
    atualizar({ limiarDistM: 1500 });
    expect(recebidos.length).toBe(n);
    m.desligar();
  });

  it("desligar limpa o mapa e para de ouvir a store", () => {
    atualizar({ pagina: "cadeias" });
    const m = mapaDaPagina<string>("cadeias", (d) => recebidos.push(d));
    m.enviar("D");
    m.desligar();
    expect(recebidos.at(-1)).toBeNull();
    const n = recebidos.length;
    atualizar({ pagina: "acesso" });
    atualizar({ pagina: "cadeias" });
    expect(recebidos.length).toBe(n);
  });

  it("sem destino (painel montado sem mapa) não lança", () => {
    const m = mapaDaPagina<string>("cadeias", undefined);
    expect(() => m.enviar("E")).not.toThrow();
    m.desligar();
  });
});
