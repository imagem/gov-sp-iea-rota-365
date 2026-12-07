import { beforeAll, describe, expect, it } from "vitest";
import { SEED_PADRAO } from "../../src/config/app.config";
import { distanciaPontoSegmentoM } from "../../src/domain/geometry";
import { criarRng } from "../../src/domain/rng";
import type { CampoRelevo, Municipio, NoGrafo, SegmentoRotaBase, UpaBase } from "../../src/domain/types";
import { criarCampoRelevo } from "../../src/data/generators/relevo";
import { atribuirAcesso, type UpaComAcesso } from "../../src/data/generators/rotas";
import { gerarUpas } from "../../src/data/generators/upas";
import { montarMunicipios } from "../../src/data/geo/gerarMalha";
import { montarRedeViaria } from "../../src/data/scenario";

/*
 * Este arquivo cobria `gerarRotas` — o traçado sintético: células de demanda, troncais por árvore
 * geradora mínima, capilares, reconexões, planarização e uma hierarquia de superfície imposta por
 * proporção. Nada disso existe mais: a rede é o grafo real do OpenStreetMap congelado, e os testes
 * que interrogavam a FORMA da malha passaram para `base.test.ts`, reapontados a `montarRedeViaria`.
 *
 * O que fazia sentido aqui e continua fazendo é `atribuirAcesso`, que nunca dependeu de como a
 * malha nasceu. Os testes abaixo são os que sobreviveram, agora sobre a rede real.
 */

let municipios: Municipio[];
let campo: CampoRelevo;
let upasBase: UpaBase[];
let segmentos: SegmentoRotaBase[];
let nos: NoGrafo[];
let upas: UpaComAcesso[];

beforeAll(() => {
  const rng = criarRng(SEED_PADRAO);
  municipios = montarMunicipios();
  campo = criarCampoRelevo();
  upasBase = gerarUpas(municipios, campo, rng);
  const rede = montarRedeViaria(municipios, campo);
  segmentos = rede.segmentos;
  nos = rede.nos;
  upas = atribuirAcesso(upasBase, nos, segmentos);
});

describe("atribuirAcesso", () => {
  it("preenche noAcessoId e distRotaM para toda UPA", () => {
    const ids = new Set(nos.map((n) => n.id));
    expect(upas.length).toBeGreaterThan(10_000); // derivado da área real (nUpasAlvo), não fixo
    for (const u of upas) {
      expect(u.distRotaM).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(u.distRotaM)).toBe(true);
      expect(ids.has(u.noAcessoId)).toBe(true);
    }
  });

  it("noAcessoId é extremo do segmento que produziu distRotaM (mapa e escoamento falam da mesma estrada)", () => {
    const incidentes = new Map<string, SegmentoRotaBase[]>();
    for (const s of segmentos) {
      for (const id of [s.noA, s.noB]) {
        const l = incidentes.get(id);
        if (l) l.push(s);
        else incidentes.set(id, [s]);
      }
    }
    const distAoSegmento = (u: UpaComAcesso, s: SegmentoRotaBase) => {
      const t = s.paths[0]!;
      let m = Infinity;
      for (let k = 1; k < t.length; k++) m = Math.min(m, distanciaPontoSegmentoM(u.centroide, t[k - 1]!, t[k]!));
      return m;
    };
    for (const u of upas) {
      const menor = Math.min(...incidentes.get(u.noAcessoId)!.map((s) => distAoSegmento(u, s)));
      expect(menor).toBeCloseTo(u.distRotaM, 6);
    }
    // E distRotaM é de fato o mínimo global: a busca indexada em grade tem de dar exatamente o que a
    // varredura de todos os 28 mil segmentos daria (amostra determinística de 1 em cada 40 UPAs).
    for (let i = 0; i < upas.length; i += 40) {
      const u = upas[i]!;
      expect(Math.min(...segmentos.map((s) => distAoSegmento(u, s)))).toBeCloseTo(u.distRotaM, 6);
    }
  }, 300_000);

  it("sem rede nenhuma, falha alto em vez de inventar um acesso", () => {
    /*
     * A busca indexada para de crescer quando o bloco de células já contém TODAS as células
     * ocupadas da grade. Com a rede real isso sempre acontece com um trecho encontrado — mas a
     * saída silenciosa que essa garantia evita (`distRotaM = Infinity` e o `noAcessoId` de
     * `SEG-0001`, por acidente de ordenação) é justamente o que não pode voltar despercebido.
     * Aqui se prova o único caminho em que a garantia não existe: rede vazia.
     */
    expect(() => atribuirAcesso([upasBase[0]!], nos, [])).toThrow(/sem segmento nenhum/);
    expect(atribuirAcesso([], nos, [])).toEqual([]);
  });

  it("preserva os campos da UPA de origem", () => {
    expect(upas[0]!.id).toBe(upasBase[0]!.id);
    expect(upas[0]!.centroide).toEqual(upasBase[0]!.centroide);
  });

  it("a maioria das UPAs fica perto de uma rota, mas há cauda de isoladas", () => {
    // Com a rede REAL (rural, sem a malha urbana — R-11) a cauda engordou: 18,1% das UPAs ficam a
    // mais de 1 km de uma via, contra ~5% na malha sintética, que era desenhada para alcançá-las.
    const acima = upas.filter((u) => u.distRotaM > 1000).length / upas.length;
    expect(acima).toBeGreaterThan(0.03);
    expect(acima).toBeLessThan(0.25);
  });
});
