import { centroide } from "../../domain/geometry";
import { classeFundiaria } from "../../domain/fundiario";
import type { Rng } from "../../domain/rng";
import type { Cadeia, CampoRelevo, Municipio, Ponto, UpaBase } from "../../domain/types";
import { carregarImoveis } from "../geo/base";
import { ALTURA_KM, type Gaussiana, LARGURA_KM, paraKm, valorDaGaussiana } from "../geo/plano";
import { gerarAtributosLupa } from "./lupa";

export const CADEIAS: readonly Cadeia[] = ["leite", "ovos", "hortalicas", "cafe", "cana", "citros", "graos", "corte"];

const N_GAUSSIANAS_CADEIA = 2;

/**
 * Os atributos simulados são gravados com a precisão que o dado comporta (coordenada a 1e-6° ≈ 11 cm, altitude a 0,1 m,
 * valor a R$ 1): doubles de 17 dígitos custavam ~2 MB de gzip do orçamento de D-018 sem informação nenhuma.
 */
const arredondar = (v: number, casas: number): number => {
  const f = 10 ** casas;
  return Math.round(v * f) / f;
};

/** Preferência de cadeia pelo porte: expoente sobre a razão área/mediana. */
const PREFERENCIA_PORTE: Record<Cadeia, number> = {
  leite: 0,
  ovos: -0.3,
  hortalicas: -0.5,
  cafe: 0,
  cana: 0.5,
  citros: 0.2,
  graos: 0.4,
  corte: 0.3,
};

/** Peso-base de cada cadeia no cenário (antes do efeito espacial). */
const PESO_BASE: Record<Cadeia, number> = {
  leite: 1.4,
  ovos: 0.6,
  hortalicas: 0.7,
  cafe: 0.9,
  cana: 1.3,
  citros: 1.1,
  graos: 0.9,
  corte: 1.2,
};

/**
 * Teto de área por cadeia, em ha: peso ZERO acima dele, tanto no sorteio quanto no piso. Com a área sorteada (D-007) o
 * maior imóvel tinha 2.000 ha e o piso nunca chegava lá; os imóveis reais vão a 8.000 ha, e o piso de demonstrabilidade
 * (D-009) chegou a transferir 1.350 ha para hortaliças, o que não existe. Só hortaliças tem teto: é a cadeia que o piso
 * completa e a que a preferência de porte (expoente -0,5) não impede de pegar propriedade grande.
 */
const AREA_MAXIMA_HA: Partial<Record<Cadeia, number>> = { hortalicas: 250 };

type CampoPropensao = (p: Ponto) => number;

/** Um campo de propensão por cadeia: soma de gaussianas 2D semeadas sobre o envelope. */
function criarCamposDePropensao(rng: Rng): Record<Cadeia, CampoPropensao> {
  const campos = {} as Record<Cadeia, CampoPropensao>;
  for (const cadeia of CADEIAS) {
    const gaussianas: Gaussiana[] = [];
    for (let i = 0; i < N_GAUSSIANAS_CADEIA; i++) {
      gaussianas.push({
        x: rng.entre(0, LARGURA_KM),
        y: rng.entre(0, ALTURA_KM),
        amplitude: rng.entre(0.6, 1),
        raioKm: rng.entre(8, 18),
      });
    }
    campos[cadeia] = (p) => {
      const [x, y] = paraKm(p);
      let soma = 0;
      for (const g of gaussianas) soma += valorDaGaussiana(g, x, y);
      return soma;
    };
  }
  return campos;
}

/**
 * Peso de cada cadeia (na ordem de `CADEIAS`) num ponto: base × (0,03 + propensão)² × efeito do
 * porte. É o modelo único de atribuição de cadeia, usado no sorteio e no piso por cadeia.
 */
function pesosDeCadeia(p: Ponto, areaHaUpa: number, campos: Record<Cadeia, CampoPropensao>): number[] {
  return CADEIAS.map((c) => {
    if (areaHaUpa > (AREA_MAXIMA_HA[c] ?? Number.POSITIVE_INFINITY)) return 0;
    const propensao = 0.03 + campos[c](p);
    return PESO_BASE[c] * propensao * propensao * Math.exp(PREFERENCIA_PORTE[c] * Math.log(Math.max(areaHaUpa, 0.01) / 12));
  });
}

/** Sorteia a cadeia pelos pesos de `pesosDeCadeia`. Um sorteio por chamada. */
function sortearCadeia(p: Ponto, areaHaUpa: number, campos: Record<Cadeia, CampoPropensao>, rng: Rng): Cadeia {
  const pesos = pesosDeCadeia(p, areaHaUpa, campos);
  const total = pesos.reduce((s, w) => s + w, 0);
  let alvo = rng.proximo() * total;
  for (let i = 0; i < CADEIAS.length; i++) {
    alvo -= pesos[i]!;
    if (alvo < 0) return CADEIAS[i]!;
  }
  return CADEIAS[CADEIAS.length - 1]!;
}

/**
 * PISO DE DEMONSTRABILIDADE, não afirmação de fidelidade: a distribuição real das cadeias é
 * desigual, mas toda opção de filtro por cadeia (Task 29) precisa mostrar algo ao usuário. Cada
 * cadeia abaixo do piso recebe UPAs de cadeias acima dele. As UPAs transferidas são sorteadas,
 * sem reposição, com probabilidade proporcional à que o próprio modelo de atribuição daria à
 * cadeia deficitária naquele ponto e com aquele tamanho (`pesosDeCadeia`): a cadeia recebe UPAs
 * nas suas manchas, espalhadas como o sorteio original as espalharia, e respeita a preferência
 * por porte (hortaliças não recebe propriedades de centenas de hectares). Como a probabilidade
 * é relativa aos pesos das demais cadeias, o ponto pouco ligado à doadora é o preferido.
 * O resto da distribuição fica desigual.
 */
export const FRACAO_PISO_POR_CADEIA = 0.033;

/** Piso proporcional (3,3% do total, D-009). */
export function pisoUpasPorCadeia(nTotal: number): number {
  return Math.round(FRACAO_PISO_POR_CADEIA * nTotal);
}

function garantirPisoPorCadeia(
  rascunhos: { centroide: Ponto; areaTotalHa: number; cadeia: Cadeia }[],
  campos: Record<Cadeia, CampoPropensao>,
  rng: Rng,
  piso: number,
): void {
  const contagem = new Map<Cadeia, number>(CADEIAS.map((c) => [c, 0]));
  for (const r of rascunhos) contagem.set(r.cadeia, contagem.get(r.cadeia)! + 1);
  for (const alvo of CADEIAS) {
    let faltam = piso - contagem.get(alvo)!;
    if (faltam <= 0) continue;
    const iAlvo = CADEIAS.indexOf(alvo);
    // Amostragem ponderada sem reposição (Efraimidis–Spirakis), em forma logarítmica (ln u / p, sem
    // underflow para p pequeno): maiores chaves primeiro.
    const candidatos = rascunhos
      .map((r, i) => {
        const pesos = pesosDeCadeia(r.centroide, r.areaTotalHa, campos);
        const p = pesos[iAlvo]! / pesos.reduce((s, w) => s + w, 0);
        return { r, i, chave: Math.log(1 - rng.proximo()) / p };
      })
      .filter(({ r, chave }) => r.cadeia !== alvo && Number.isFinite(chave))
      .sort((a, b) => b.chave - a.chave || a.i - b.i);
    for (const { r } of candidatos) {
      if (faltam <= 0) break;
      if (contagem.get(r.cadeia)! <= piso) continue;
      contagem.set(r.cadeia, contagem.get(r.cadeia)! - 1);
      contagem.set(alvo, contagem.get(alvo)! + 1);
      r.cadeia = alvo;
      faltam--;
    }
  }
}

/**
 * Monta as UPAs sobre os imóveis REAIS do CAR (D-062): geometria, área, módulo fiscal e situação vêm da base congelada
 * `imoveis-car.json`; só cadeia, produção, valor, equipamentos e distância ao curso d'água são sorteados. Não há mais
 * posicionamento: o número de UPAs é o de imóveis publicados, na ordem da base (município, depois código).
 *
 * Ordem fixa de sorteios (C-5): campos de propensão; depois, por imóvel na ordem da base: cadeia e distância ao curso
 * d'água; depois o piso por cadeia (uma chave por UPA e por cadeia deficitária); por fim os atributos LUPA, por UPA.
 */
export function gerarUpas(municipios: Municipio[], campo: CampoRelevo, rng: Rng): UpaBase[] {
  const nomePorIbge = new Map(municipios.map((m) => [m.codIbge, m.nome]));
  const imoveis = carregarImoveis();
  const campos = criarCamposDePropensao(rng);

  interface Rascunho {
    codCar: string;
    centroide: Ponto;
    municipio: string;
    areaTotalHa: number;
    moduloFiscal: number;
    situacaoCar: string;
    sobreposicaoPct: number;
    cadeia: Cadeia;
    relevo: ReturnType<CampoRelevo["estatisticasDe"]>;
    distCursoDaguaM: number;
  }

  const rascunhos: Rascunho[] = imoveis.map((im) => {
    const municipio = nomePorIbge.get(im.ibge);
    if (municipio === undefined) throw new Error(`Imóvel ${im.codCar} é de um município fora da regional (${im.ibge}); rode novamente scripts/base/extrairImoveisCar.mjs.`);
    const externo = im.rings[0]!;
    const c = centroide(externo);
    return {
      codCar: im.codCar,
      centroide: c,
      municipio,
      areaTotalHa: im.areaHa,
      moduloFiscal: im.moduloFiscal,
      situacaoCar: im.situacao,
      sobreposicaoPct: im.sobreposicaoPct,
      cadeia: sortearCadeia(c, im.areaHa, campos, rng),
      relevo: campo.estatisticasDe(externo),
      distCursoDaguaM: Math.min(5000, Math.max(20, rng.logNormal(Math.log(400), 0.7))),
    };
  });

  garantirPisoPorCadeia(rascunhos, campos, rng, pisoUpasPorCadeia(rascunhos.length));

  // Atributos LUPA só depois da cadeia final, em ordem de UPA (C-5).
  return rascunhos.map((r, k): UpaBase => {
    const lupa = gerarAtributosLupa(r.areaTotalHa, r.cadeia, rng);
    return {
      id: `UPA-${String(k + 1).padStart(5, "0")}`,
      codCar: r.codCar,
      centroide: [arredondar(r.centroide[0], 6), arredondar(r.centroide[1], 6)],
      municipio: r.municipio,
      moduloFiscal: r.moduloFiscal,
      classeFundiaria: classeFundiaria(r.moduloFiscal),
      situacaoCar: r.situacaoCar,
      sobreposicaoPct: r.sobreposicaoPct,
      areaTotalHa: r.areaTotalHa,
      areaProducaoHa: arredondar(lupa.areaProducaoHa, 3),
      cadeia: r.cadeia,
      producaoTAno: arredondar(lupa.producaoTAno, 2),
      valorProducaoRS: Math.round(lupa.valorProducaoRS),
      nEquipamentos: lupa.nEquipamentos,
      altitudeMediaM: arredondar(r.relevo.media, 1),
      altitudeMinM: arredondar(r.relevo.min, 1),
      altitudeMaxM: arredondar(r.relevo.max, 1),
      declividadeMediaPct: arredondar(r.relevo.declividade, 2),
      distCursoDaguaM: Math.round(r.distCursoDaguaM),
      vintageProducao: "LUPA 2016/17",
    };
  });
}
