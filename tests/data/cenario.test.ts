import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MUNICIPIOS } from "../../src/config/municipios";
import { SEED_PADRAO } from "../../src/config/app.config";
import { UPA_INALCANCAVEL } from "../../src/domain/graph";
import type { Cenario } from "../../src/domain/types";
import { gerarCenario } from "../../src/data/scenario";
import { carregarCenario, cenarioAtual } from "../../src/data/repository";

/** Serializa o cenário inteiro, inclusive o campo de relevo (por amostragem, pois são funções). */
function serializar(c: Cenario): string {
  const amostras: number[] = [];
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const p: [number, number] = [-50 + i / 10, -21.4 + (j * 1.2) / 10];
      amostras.push(c.campoRelevo.altitudeM(p), c.campoRelevo.declividadePct(p));
    }
  }
  const { campoRelevo: _omitido, ...resto } = c;
  return JSON.stringify({ ...resto, amostras }, (_k, v) => (v === Infinity ? "Infinity" : v));
}

// Cada geração custa ~12 s sobre a rede real; testes que geram mais de um cenário passam folgadamente
// do limite padrão de 5 s.
const LIMITE_MS = 120_000;

describe("cenário completo", () => {
  let cenario: Cenario;
  let tempoMs: number;
  beforeAll(() => {
    const t0 = performance.now();
    cenario = gerarCenario(SEED_PADRAO);
    tempoMs = performance.now() - t0;
  });

  it("é integralmente determinístico", () => {
    expect(serializar(gerarCenario(SEED_PADRAO))).toEqual(serializar(cenario));
  }, LIMITE_MS);

  it("seeds diferentes produzem cenários diferentes", () => {
    const a = gerarCenario(1);
    const b = gerarCenario(2);
    // Sem comparar `seed` (que difere trivialmente): só muda se o gerador de fato consumir a seed.
    expect(serializar({ ...a, seed: 0 })).not.toEqual(serializar({ ...b, seed: 0 }));
    // D-062: as propriedades são os imóveis reais do CAR, então a geometria NÃO depende da seed. O que a seed sorteia é a
    // produção: cadeia, valor e equipamentos por propriedade.
    expect(a.upas.map((u) => u.centroide)).toEqual(b.upas.map((u) => u.centroide));
    expect(a.upas.map((u) => u.codCar)).toEqual(b.upas.map((u) => u.codCar));
    expect(a.upas.map((u) => u.cadeia)).not.toEqual(b.upas.map((u) => u.cadeia));
    // A rede viária NÃO pode mudar com a seed: é dado congelado do OpenStreetMap, não sorteio. O que
    // a seed move é a produção das propriedades — e, por consequência, o valor que os segmentos recebem
    // da atribuição (a contagem `nUpas` não muda: depende só de onde está a propriedade, que é real).
    // Comparar `coord` aqui seria vacuoso: `marcarSedes` compartilha as MESMAS tuplas da
    // base memorizada de `carregarViaria()` (contrato de geometria compartilhada em scenario.ts:100-111),
    // então a igualdade valeria por identidade e não por reprodução. Afirmam-se, então, os campos que
    // cada cenário de fato escreve na rede, e que poderiam divergir se algo ali dependesse da seed.
    expect(a.nos.map((n) => n.id)).toEqual(b.nos.map((n) => n.id));
    expect(a.nos.map((n) => n.sedeDe)).toEqual(b.nos.map((n) => n.sedeDe));
    expect(a.segmentos.map((s) => s.id)).toEqual(b.segmentos.map((s) => s.id));
    expect(a.segmentos.map((s) => s.declividadeMediaPct)).toEqual(
      b.segmentos.map((s) => s.declividadeMediaPct),
    );
    expect(a.segmentos.map((s) => s.municipios)).toEqual(b.segmentos.map((s) => s.municipios));
    expect(a.segmentos.map((s) => s.nUpas)).toEqual(b.segmentos.map((s) => s.nUpas));
    expect(a.segmentos.map((s) => s.producaoValorRS)).not.toEqual(b.segmentos.map((s) => s.producaoValorRS));
  }, LIMITE_MS);

  /*
   * Impressão digital da seed padrão, fixada NO NODE. Funções transcendentais (exp, log, sin, cos, pow...)
   * não são idênticas entre motores JavaScript (a especificação as trata como aproximadas). Por isso o
   * navegador não regenera a seed padrão; ele consome o artefato gerado no build pelo Node (plugin do Vite em
   * vite.config.ts, via build/gerarArtefato.mjs), e é isto que este teste valida.
   * Há UM sorteio no cenário inteiro — `gerarUpas` — e é ele que torna o cenário reproduzível (ver
   * `scenario.ts:146-155`): municípios, sedes, relevo e rede viária são dado congelado e não tocam no
   * RNG, então a ordem relativa entre eles NÃO é load-bearing. O teste de determinismo compara o
   * código consigo mesmo e não pega nenhuma das duas coisas.
   * Estes valores só se atualizam DELIBERADAMENTE, quando uma mudança na ordem ou nos geradores for
   * intencional e revisada. Atualizá-los só para a suíte passar é o erro que este teste existe para impedir.
   *
   * --- Rebase DELIBERADO: o cenário passou a correr sobre a rede viária REAL do OpenStreetMap
   * (`montarRedeViaria`), no lugar do traçado sintético de `gerarRotas`. Direção de cada número, conferida
   * antes de ser gravada; um que se movesse ao contrário seria defeito, não rebase:
   *   - `soma(areaTotalHa)` 294.812,91 -> 606.448,56 (SOBE). Não é efeito da rede: veio do número de UPAs
   *     passar a ser derivado da área real na densidade do LUPA (12.000 -> 10.199 UPAs, bem maiores).
   *     A rede viária não toca em área, e este valor é idêntico ao medido antes desta mudança.
   *   - `soma(distRotaM)` 5.047.852,09 -> 6.191.470,84 (SOBE, +22,7%). Esperado: a malha sintética era
   *     desenhada PARA alcançar as UPAs (nada ficava além de 2.273 m — D-016); a rede rural real é mais
   *     esparsa e sua cauda vai a 6.555 m, com 18,1% das UPAs a mais de 1 km de uma via.
   *   - os três `tempo(...)` SOBEM, pela mesma razão: perna de acesso mais longa e percurso por estrada
   *     real, em vez de por um grafo construído em cima das próprias propriedades. `UPA-12000` deixou de
   *     existir (são 10.199 UPAs) e foi trocada pela última, `UPA-10199`.
   *   - `nos` 2.512 -> 21.090 e `segmentos` 2.804 -> 28.467: é o tamanho do grafo nodificado da Task 6.
   *   - `segmentos[0].nUpas` 72 -> 0. Também esperado, e por isso vem acompanhado da soma: os segmentos
   *     da base real são ordenados pela chave geométrica do primeiro vértice, então `SEG-0001` é o trecho
   *     mais a oeste do recorte — fora da mancha de propriedades. A carga está no corpo da rede: 306.490
   *     atribuições sobre 8.185 trechos, com máximo de 1.143.
   */
  it("mantém a impressão digital da seed padrão (protege a ordem de sorteio)", () => {
    const soma = (f: (u: Cenario["upas"][number]) => number) => cenario.upas.reduce((t, u) => t + f(u), 0);
    const tempo = (id: string) => cenario.upas.find((u) => u.id === id)!.tempoSedeMin;
    // Segundo rebase DELIBERADO (D-062, 2026-11-27): as propriedades passaram a ser os 15.361 imóveis REAIS do CAR, no lugar
    // das 10.199 sorteadas. Direção de cada número, conferida antes de ser gravada:
    //   - `soma(areaTotalHa)` 606.448,56 -> 669.061,05 (SOBE, +10,3%): é a soma das áreas declaradas no CAR, 88,8% do
    //     território municipal contra os 80,5% da calibração pelo LUPA. Mais propriedades, menores (média 43,6 ha).
    //   - `soma(distRotaM)` 6.191.470,84 -> 5.975.778,39 (CAI -3,5%, com +51% de propriedades): a média por propriedade cai
    //     de ~607 m para ~389 m. Esperado: imóveis reais ficam junto das estradas; os retângulos sorteados não.
    //   - os `tempo(...)` mudam porque UPA-00001 etc. agora são outros imóveis; `UPA-10199` virou `UPA-15361`.
    //   - `nos` e `segmentos[0].nUpas` não mudam (rede congelada; o trecho mais a oeste segue fora das propriedades).
    //   - `soma(nUpas)` 306.490 -> 464.359 atribuições (+51,5%, o mesmo aumento do número de propriedades).
    expect(soma((u) => u.areaTotalHa)).toBeCloseTo(669061.0525999978, 6);
    expect(soma((u) => u.distRotaM)).toBeCloseTo(5975778.389361741, 6);
    expect(tempo("UPA-00001")).toBeCloseTo(29.74117911936391, 8);
    expect(tempo("UPA-07500")).toBeCloseTo(8.314760083159694, 8);
    expect(tempo("UPA-15361")).toBeCloseTo(8.179189524266222, 8);
    expect(cenario.nos).toHaveLength(21_090);
    expect(cenario.segmentos[0]!.nUpas).toBe(0);
    expect(cenario.segmentos.reduce((t, s) => t + s.nUpas, 0)).toBe(464_359);
    // Terceira atualização, DELIBERADA (Task 7): cada segmento passou a carregar `origemSuperficie` (observada/inferida, C-13), para o
    // cartão da rota declará-la sem a base viária, que o caminho do artefato não carrega. Conferido: removido o campo, o hash volta
    // a ser fcf63a02…4a52, o de antes. Nada mais do cenário mudou.
    // Atualizado DELIBERADAMENTE duas vezes antes: quando os codIbge passaram de sintéticos a oficiais (D-004) e
    // agora, com a rede viária real (ver o bloco acima).
    // Atualizar este valor para a suíte passar, sem uma mudança deliberada do cenário, é o erro que o teste impede.
    expect(createHash("sha256").update(serializar(cenario)).digest("hex")).toBe(
      "2d5fe6b34acb948d4302ec5a11f7b73e00c247b7d29379a0562902b9d94feba4",
    );
  });

  /*
   * Sem asserção de relógio aqui, de propósito. O orçamento de desempenho que importa (NFR-001) é medido no
   * navegador, no Checkpoint 3 da Task 36. Um limite de tempo numa suíte unitária que roda em paralelo com outros
   * processos não mede isso: já falhou com 5 s e com 15 s (a base é ~2,7 s; sob carga chegou a 16,7 s), ou seja,
   * o ruído da máquina passou do sinal que o limite deveria detectar. O tempo fica registrado abaixo para depuração.
   */
  it("registra o tempo de geração do cenário completo (sem limite)", () => {
    console.info(`[IEA] geração do cenário completo: ${Math.round(tempoMs)} ms`);
    expect(tempoMs).toBeGreaterThan(0);
  });

  it("tem o tamanho previsto e registra a seed", () => {
    expect(cenario.seed).toBe(SEED_PADRAO);
    expect(cenario.municipios).toHaveLength(24);
    // 15.361 UPAs: os imóveis ativos do CAR na regional, sem duplicatas quase totais (D-062). 28.467 segmentos: o grafo nodificado do OSM.
    expect(cenario.upas).toHaveLength(15_361);
    expect(cenario.segmentos).toHaveLength(28_467);
  });

  it("toda UPA e todo segmento pertencem ao recorte dos 24 municípios", () => {
    const nomes = new Set(MUNICIPIOS.map((m) => m.nome));
    expect(nomes.size).toBe(24);
    for (const u of cenario.upas) expect(nomes.has(u.municipio), u.id).toBe(true);
    for (const s of cenario.segmentos) {
      expect(s.municipios.length, s.id).toBeGreaterThan(0);
      for (const m of s.municipios) expect(nomes.has(m), s.id).toBe(true);
    }
  });

  it("nenhum campo numérico é NaN ou Infinity indevido", () => {
    const ruins: string[] = [];
    const verifica = (rotulo: string, obj: object, permiteInfinito: string[]) => {
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v !== "number") continue;
        if (Number.isNaN(v)) ruins.push(`${rotulo}.${k}=NaN`);
        else if (!Number.isFinite(v) && !(permiteInfinito.includes(k) && v === UPA_INALCANCAVEL)) {
          ruins.push(`${rotulo}.${k}=${v}`);
        }
      }
    };
    for (const u of cenario.upas) verifica(u.id, u, ["tempoSedeMin"]);
    for (const s of cenario.segmentos) verifica(s.id, s, []);
    expect(ruins.slice(0, 5)).toEqual([]);
  });

  it("toda UPA recebeu tempoSedeMin e os segmentos recebem atribuição", () => {
    for (const u of cenario.upas) expect(typeof u.tempoSedeMin, u.id).toBe("number");
    expect(cenario.segmentos.some((s) => s.nUpas > 0)).toBe(true);
  });

  it("geradoEm é fixo e não depende do relógio", () => {
    expect(cenario.geradoEm).toBe(gerarCenario(1).geradoEm);
    expect(Number.isNaN(Date.parse(cenario.geradoEm))).toBe(false);
  }, LIMITE_MS);
});

describe("repositório", () => {
  it("memoiza por seed: mesma seed devolve o mesmo objeto", () => {
    expect(carregarCenario(SEED_PADRAO)).toBe(carregarCenario(SEED_PADRAO));
  }, LIMITE_MS);

  it("seeds diferentes devolvem cenários diferentes, sem reaproveitar o primeiro", () => {
    const a = carregarCenario(1);
    const b = carregarCenario(2);
    expect(b).not.toBe(a);
    expect(a.seed).toBe(1);
    expect(b.seed).toBe(2);
  }, LIMITE_MS);

  it("cenarioAtual lança, em pt-BR, se nada foi carregado: nunca gera o cenário em silêncio", async () => {
    vi.resetModules();
    const fresco = await import("../../src/data/repository");
    expect(() => fresco.cenarioAtual()).toThrow(/cenário ainda não foi carregado.*boot/);
  });

  it("cenarioAtual devolve o último carregado", () => {
    const c = carregarCenario(3);
    expect(cenarioAtual()).toBe(c);
  }, LIMITE_MS);
});
