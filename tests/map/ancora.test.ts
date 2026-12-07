import { describe, expect, it } from "vitest";
import { MARGEM_CARTAO_PX, posicionarCartao, RESERVA_SELO_PX, reservasDoCromo, type BarraDeCromo, type RetanguloAlvo } from "../../src/map/ancora";

// Review Focus 5: a lógica de borda do cartão, sem navegador.
const VP = { w: 1280, h: 800 };
const C = { w: 320, h: 240 };

const retangulo = (left: number, top: number, w: number, h: number): RetanguloAlvo => ({ left, top, right: left + w, bottom: top + h });

/** Trecho de 90 x 50 px nos quatro cantos, nas quatro bordas (encostado) e no meio. */
function cantosEBordas(vp: { w: number; h: number }, w = 90, h = 50): Record<string, RetanguloAlvo> {
  const cx = (vp.w - w) / 2;
  const cy = (vp.h - h) / 2;
  return {
    "canto sup-esq": retangulo(0, 0, w, h),
    "canto sup-dir": retangulo(vp.w - w, 0, w, h),
    "canto inf-esq": retangulo(0, vp.h - h, w, h),
    "canto inf-dir": retangulo(vp.w - w, vp.h - h, w, h),
    "borda topo": retangulo(cx, 0, w, h),
    "borda base": retangulo(cx, vp.h - h, w, h),
    "borda esq": retangulo(0, cy, w, h),
    "borda dir": retangulo(vp.w - w, cy, w, h),
    meio: retangulo(cx, cy, w, h),
  };
}

const sobrepoe = (p: { x: number; y: number }, c: { w: number; h: number }, a: RetanguloAlvo): boolean =>
  p.x < a.right && p.x + c.w > a.left && p.y < a.bottom && p.y + c.h > a.top;

const dentro = (p: { x: number; y: number }, c: { w: number; h: number }, vp: { w: number; h: number }): boolean =>
  p.x >= 0 && p.y >= 0 && p.x + c.w <= vp.w && p.y + c.h <= vp.h;

describe("posicionarCartao: quatro cantos e quatro bordas", () => {
  it("mantém o cartão dentro da viewport junto a qualquer borda", () => {
    for (const [nome, alvo] of Object.entries(cantosEBordas(VP))) {
      const p = posicionarCartao(alvo, C, VP);
      expect(p.x, nome).toBeGreaterThanOrEqual(0);
      expect(p.y, nome).toBeGreaterThanOrEqual(0);
      expect(p.x + C.w, nome).toBeLessThanOrEqual(VP.w);
      expect(p.y + C.h, nome).toBeLessThanOrEqual(VP.h);
    }
  });

  it("não cobre o próprio trecho selecionado, em nenhum canto nem borda", () => {
    for (const [nome, alvo] of Object.entries(cantosEBordas(VP))) {
      expect(sobrepoe(posicionarCartao(alvo, C, VP), C, alvo), nome).toBe(false);
    }
  });

  it("vale também para uma viewport de notebook pequeno e um cartão alto", () => {
    const vp = { w: 1024, h: 640 };
    const c = { w: 340, h: 420 };
    for (const [nome, alvo] of Object.entries(cantosEBordas(vp, 120, 60))) {
      const p = posicionarCartao(alvo, c, vp);
      expect(dentro(p, c, vp), nome).toBe(true);
      expect(sobrepoe(p, c, alvo), nome).toBe(false);
    }
  });

  it("no miolo prefere a direita do trecho, com o vão inteiro; encostado à direita passa para a esquerda", () => {
    const meio = cantosEBordas(VP)["meio"]!;
    const p = posicionarCartao(meio, C, VP);
    expect(p.lado).toBe("dir");
    expect(p.x).toBe(meio.right + 12);
    expect(posicionarCartao(cantosEBordas(VP)["borda dir"]!, C, VP).lado).toBe("esq");
  });

  it("quando nem esquerda nem direita cabem, usa abaixo ou acima", () => {
    const vp = { w: 400, h: 900 };
    const alvo = retangulo(40, 300, 320, 40); // trecho largo: não sobra lado em x para o cartão de 320
    const p = posicionarCartao(alvo, C, vp);
    expect(["cima", "baixo"]).toContain(p.lado);
    expect(dentro(p, C, vp)).toBe(true);
    expect(sobrepoe(p, C, alvo)).toBe(false);
  });
});

describe("posicionarCartao: faixas reservadas", () => {
  it("nunca entra na faixa do selo na base (C-1)", () => {
    const reservas = { baixo: RESERVA_SELO_PX };
    for (const [nome, alvo] of Object.entries(cantosEBordas(VP))) {
      const p = posicionarCartao(alvo, C, VP, reservas);
      expect(p.y + C.h, nome).toBeLessThanOrEqual(VP.h - RESERVA_SELO_PX);
      expect(sobrepoe(p, C, alvo), nome).toBe(false);
    }
  });

  it("respeita o painel lateral aberto à esquerda", () => {
    const reservas = { esq: 412, baixo: RESERVA_SELO_PX };
    for (const [nome, alvo] of Object.entries(cantosEBordas(VP, 60, 40))) {
      const p = posicionarCartao(alvo, C, VP, reservas);
      expect(p.x, nome).toBeGreaterThanOrEqual(412 + MARGEM_CARTAO_PX);
    }
  });

  it("reserva que não deixa espaço é ignorada naquele eixo, e o cartão continua dentro da vista", () => {
    const vp = { w: 600, h: 500 };
    const p = posicionarCartao(retangulo(10, 10, 40, 40), C, vp, { esq: 400, baixo: RESERVA_SELO_PX });
    expect(dentro(p, C, vp)).toBe(true);
  });
});

describe("posicionarCartao: quando as duas exigências não cabem", () => {
  it("trecho do tamanho da tela: a regra de ficar dentro da vista vence, e a cobertura é inevitável", () => {
    const vp = { w: 800, h: 600 };
    const alvo = retangulo(0, 0, 800, 600);
    const p = posicionarCartao(alvo, C, vp);
    expect(dentro(p, C, vp)).toBe(true);
    expect(sobrepoe(p, C, alvo)).toBe(true);
  });

  it("trecho maior que a tela e saindo dela: só o pedaço visível conta, e o cartão fica no lado livre", () => {
    const alvo = retangulo(-2000, 300, 2200, 40); // entra pela esquerda e termina em x=200
    const p = posicionarCartao(alvo, C, VP);
    expect(dentro(p, C, VP)).toBe(true);
    expect(sobrepoe(p, C, alvo)).toBe(false);
  });

  it("escolhe a posição de menor cobertura, não a primeira", () => {
    const vp = { w: 500, h: 500 };
    const c = { w: 300, h: 300 };
    // Trecho de quase toda a largura, só uma fatia no topo: o melhor lugar é embaixo.
    const alvo = retangulo(20, 20, 460, 120);
    const p = posicionarCartao(alvo, c, vp);
    expect(dentro(p, c, vp)).toBe(true);
    expect(p.lado).toBe("baixo");
  });

  it("sem lado com o vão inteiro, usa o que ao menos não toca o trecho, mesmo encostado", () => {
    const vp = { w: 700, h: 400 };
    const alvo = retangulo(340, 100, 30, 200);
    const p = posicionarCartao(alvo, C, vp);
    // A direita tocaria o trecho por 2 px; a esquerda, encostada na margem, não toca.
    expect(p.lado).toBe("esq");
    expect(dentro(p, C, vp)).toBe(true);
    expect(sobrepoe(p, C, alvo)).toBe(false);
  });

  it("sem lugar que não cubra, escolhe o lado que cobre menos (não o primeiro da fila)", () => {
    const vp = { w: 500, h: 400 };
    const c = { w: 300, h: 300 };
    const alvo = retangulo(140, 150, 300, 100);
    const p = posicionarCartao(alvo, c, vp);
    expect(dentro(p, c, vp)).toBe(true);
    expect(p.lado).toBe("esq"); // cobre 172 px de largura contra 252 da direita
  });

  it("trecho totalmente fora da vista não quebra nem tira o cartão da vista", () => {
    const p = posicionarCartao(retangulo(5000, 5000, 50, 50), C, VP);
    expect(dentro(p, C, VP)).toBe(true);
  });
});

// --- Task 7: a área útil contra a grade da Task 4 -----------------------------------------------------------------
//
// Geometria MEDIDA no preview de produção (1440x900, faixa na altura padrão, `getBoundingClientRect` lido na página):
// topo [0,0,1440,97] · trilha [0,97,52,537] · mapa [52,97,1440,537] · faixa [0,537,1440,856] · rodapé [0,856,1440,900].
const AREA: RetanguloAlvo = { left: 52, top: 97, right: 1440, bottom: 537 };
const TOPO: RetanguloAlvo = { left: 0, top: 0, right: 1440, bottom: 97 };
const TRILHA: RetanguloAlvo = { left: 0, top: 97, right: 52, bottom: 537 };
const FAIXA: RetanguloAlvo = { left: 0, top: 537, right: 1440, bottom: 856 };
const RODAPE: RetanguloAlvo = { left: 0, top: 856, right: 1440, bottom: 900 };
const GRADE: BarraDeCromo[] = [
  { lado: "cima", rect: TOPO },
  { lado: "esq", rect: TRILHA },
  { lado: "baixo", rect: FAIXA },
  { lado: "baixo", rect: RODAPE },
];

describe("reservasDoCromo: a trilha e a faixa entram na conta da área útil", () => {
  it("as quatro barras da grade são medidas, e as medidas não são degeneradas", () => {
    // Sem isto a suíte compararia zeros com zeros: o caso abaixo só tem sentido se a área e as barras TÊM tamanho.
    expect(AREA.right - AREA.left).toBe(1388);
    expect(AREA.bottom - AREA.top).toBe(440);
    expect(TRILHA.right - TRILHA.left).toBe(52);
    expect(FAIXA.bottom - FAIXA.top).toBe(319);
  });

  it("na grade da Task 4 a trilha e a faixa NÃO invadem o mapa: a reserva é zero porque foi medida, não por omissão", () => {
    expect(reservasDoCromo(AREA, GRADE)).toEqual({ esq: 0, dir: 0, cima: 0, baixo: 0 });
  });

  it("faixa FLUTUANTE (a alternativa recusada em D-024) é reservada pela profundidade com que invade", () => {
    const flutuante: RetanguloAlvo = { left: 0, top: 400, right: 1440, bottom: 856 };
    expect(reservasDoCromo(AREA, [{ lado: "baixo", rect: flutuante }]).baixo).toBe(137);
  });

  it("trilha mais larga que a coluna da grade come largura do mapa", () => {
    const larga: RetanguloAlvo = { left: 0, top: 97, right: 120, bottom: 537 };
    expect(reservasDoCromo(AREA, [{ lado: "esq", rect: larga }]).esq).toBe(68);
  });

  it("o painel de detalhe, que FLUTUA sobre o mapa com folga nas três bordas, continua reservado à direita", () => {
    // 12 px de folga em cima, embaixo e à direita: nenhuma heurística de "borda mais próxima" acerta o lado aqui.
    const detalhe: RetanguloAlvo = { left: 1008, top: 109, right: 1428, bottom: 525 };
    expect(reservasDoCromo(AREA, [{ lado: "dir", rect: detalhe }]).dir).toBe(432);
  });

  it("barra que não cruza a área no outro eixo não reserva nada", () => {
    // O rodapé é largo e está à esquerda da tela; isso não o faz comer largura do mapa.
    const foraNaVertical: RetanguloAlvo = { left: 0, top: 600, right: 300, bottom: 800 };
    expect(reservasDoCromo(AREA, [{ lado: "esq", rect: foraNaVertical }]).esq).toBe(0);
  });

  it("duas barras do mesmo lado: vence a que invade mais, e nenhuma passa do tamanho da área", () => {
    const rasa: RetanguloAlvo = { left: 0, top: 500, right: 1440, bottom: 856 };
    const funda: RetanguloAlvo = { left: 0, top: 300, right: 1440, bottom: 856 };
    expect(reservasDoCromo(AREA, [{ lado: "baixo", rect: rasa }, { lado: "baixo", rect: funda }]).baixo).toBe(237);
    const engolindo: RetanguloAlvo = { left: 0, top: -500, right: 1440, bottom: 856 };
    expect(reservasDoCromo(AREA, [{ lado: "baixo", rect: engolindo }]).baixo).toBe(440);
  });

  it("a reserva medida é a que o posicionamento consome: com a faixa flutuante o cartão fica ACIMA dela", () => {
    const flutuante: RetanguloAlvo = { left: 0, top: 400, right: 1440, bottom: 856 };
    const vp = { w: AREA.right - AREA.left, h: AREA.bottom - AREA.top };
    const reservas = reservasDoCromo(AREA, [{ lado: "baixo", rect: flutuante }]);
    const c = { w: 340, h: 200 };
    const alvo = retangulo(600, 250, 90, 50); // trecho embaixo, onde o cartão seria empurrado contra a faixa
    const p = posicionarCartao(alvo, c, vp, reservas);
    expect(p.y + c.h).toBeLessThanOrEqual(vp.h - reservas.baixo - MARGEM_CARTAO_PX);
    expect(reservas.baixo).toBeGreaterThan(100);
  });
});
