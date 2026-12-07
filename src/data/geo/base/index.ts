import type { Ponto } from "../../../domain/types";
import type { BaseViaria } from "../nodificar";

import { decodificarViaria, type ViariaSerializada } from "./codec";

/*
 * Leitura da base viária congelada. O grafo REAL do OpenStreetMap, nodificado uma vez por
 * `scripts/base/construirViaria.mjs` e versionado em `viaria.json` — o app nunca nodifica nada em
 * tempo de execução, pelo mesmo motivo de `sedes.json`: o dado é estável, e prender o build a uma
 * varredura de meio milhão de arestas trocaria um artefato determinístico por um custo recorrente.
 *
 * O JSON está no formato compacto de `codec.ts`; a tradução para o domínio acontece aqui, uma vez.
 */

/** Suba junto com `VERSAO` em `scripts/base/construirViaria.mjs` quando o formato do JSON mudar. */
const VERSAO_ESPERADA = 2;

export interface CabecalhoViaria {
  versao: number;
  fonte: string;
  licenca: string;
  atribuicao: string;
  extraidoEm: string;
  crs: string;
  /** Quantos trechos tiveram `classeSuperficie` lida da tag `surface` e quantos foram inferidos (R-8). */
  superficie: { observada: number; inferida: number };
  observacao: string;
}

type ArquivoViaria = { cabecalho?: Partial<CabecalhoViaria> } & ViariaSerializada;
type ArquivoRelevo = { cabecalho?: Partial<CabecalhoRelevo> } & GradeRelevo;

/*
 * Carga sob demanda (R-14). Os dois JSONs somam ~11 MB e o caminho padrão do navegador nunca os lê:
 * a seed padrão vem do artefato pré-gerado e só `?seed=` gera no cliente. Com `import` estático o
 * Vite os embute no bundle inicial (o relevo custava 368 kB gzip do orçamento de 1,2 MB); com
 * `import()` dinâmico viram chunks próprios, baixados só por quem gera. `prepararBase()` é o ÚNICO
 * ponto assíncrono; depois dele os acessores seguem síncronos, e é isso que preserva `gerarCenario`
 * como função pura e síncrona (C-5, goldens). Quem gera cenário chama `prepararBase()` antes:
 * `repository.ts` no navegador, `gerarArtefato.mjs` no build e o `setupFiles` do Vitest.
 */
let viariaCarregada: ArquivoViaria | null = null;
let relevoCarregado: ArquivoRelevo | null = null;

/** Baixa e disponibiliza as bases congeladas. Idempotente. */
export async function prepararBase(): Promise<void> {
  if (viariaCarregada && relevoCarregado && imoveisCarregados) return;
  const [v, r] = await Promise.all([import("./viaria.json"), import("./relevo.json"), prepararImoveis()]);
  /*
   * O `as unknown as` da viária é inevitável, pelo mesmo motivo de `gerarMalha.ts`: `resolveJsonModule`
   * infere `number[]` para as coordenadas, e `Ponto` é uma tupla. A conformidade é garantida pela
   * validação dos acessores, que falha alto se o artefato estiver dessincronizado do código.
   */
  viariaCarregada = v.default as unknown as ArquivoViaria;
  relevoCarregado = r.default as ArquivoRelevo;
}

function viaria(): ArquivoViaria {
  if (!viariaCarregada) throw new Error("Base viária não carregada: chame `await prepararBase()` antes de gerar o cenário.");
  return viariaCarregada;
}

function relevo(): ArquivoRelevo {
  if (!relevoCarregado) throw new Error("Relevo não carregado: chame `await prepararBase()` antes de gerar o cenário.");
  return relevoCarregado;
}

/** Cabeçalho de procedência do artefato, para a ficha de proveniência da interface. */
export function cabecalhoViaria(): CabecalhoViaria {
  const c = viaria().cabecalho;
  /*
   * Falhar alto, e não recair num cabeçalho vazio: a atribuição ao OpenStreetMap é exigência da
   * ODbL, e um artefato sem cabeçalho é um artefato cuja origem ninguém consegue mais afirmar.
   */
  if (!c || typeof c.versao !== "number") {
    throw new Error(
      "src/data/geo/base/viaria.json está sem o cabeçalho de procedência; rode novamente scripts/base/construirViaria.mjs.",
    );
  }
  if (c.versao !== VERSAO_ESPERADA) {
    throw new Error(
      `viaria.json está na versão ${c.versao} e este código espera a ${VERSAO_ESPERADA}; rode novamente scripts/base/construirViaria.mjs.`,
    );
  }
  return c as CabecalhoViaria;
}

/** Decodificar 120 mil trechos não é de graça; o artefato é imutável, então basta uma vez. */
let memoria: BaseViaria | null = null;

/** Grafo viário congelado: nós e trechos já nodificados. É o que a Task 7 consome. */
export function carregarViaria(): BaseViaria {
  cabecalhoViaria();
  if (memoria) return memoria;
  const ARQUIVO = viaria();
  if (ARQUIVO.nos.length === 0 || ARQUIVO.segmentos.length === 0) {
    throw new Error("src/data/geo/base/viaria.json tem o cabeçalho mas nenhum nó ou trecho; o artefato está truncado.");
  }
  memoria = decodificarViaria(ARQUIVO);
  return memoria;
}

/*
 * Imóveis rurais REAIS do CAR/SICAR (D-062), extraídos por `scripts/base/extrairImoveisCar.mjs`. Carga PRÓPRIA e sob
 * demanda (3,8 MB): a geometria não viaja no artefato do cenário (orçamento de D-018), então quem desenha a camada de
 * propriedades chama `prepararImoveis()` sem precisar dos 11 MB de viária e relevo.
 */
interface ImovelSerializado {
  ibge: string;
  cod: string;
  ha: number;
  mf: number;
  sit: number;
  tipo: number;
  sob: number;
  /** Anéis em inteiros de 1/`escala` grau: [x0, y0, dx1, dy1, ...] (primeiro ponto absoluto, depois deltas). */
  aneis: number[][];
}

export interface CabecalhoImoveis {
  fonte: string;
  licenca: string;
  datum: string;
  escala: number;
  tratamento: { somenteStatus: string; limiarDuplicata: number; simplificacaoM: number };
  situacoes: string[];
  tipos: string[];
  contagens: { estado: number; regional: number; ativos: number; duplicatas: number; publicados: number };
}

type ArquivoImoveis = CabecalhoImoveis & { imoveis: ImovelSerializado[] };

export interface ImovelCar {
  /** `SP-<IBGE>-<hash>`: o código do imóvel no CAR. */
  codCar: string;
  ibge: string;
  areaHa: number;
  moduloFiscal: number;
  situacao: string;
  tipo: string;
  sobreposicaoPct: number;
  /** Anéis fechados, `[lon, lat]`, na ordem do shapefile (externo horário, buraco anti-horário). */
  rings: Ponto[][];
}

let imoveisCarregados: ArquivoImoveis | null = null;
let imoveisDecodificados: ImovelCar[] | null = null;
let imoveisPorCod: Map<string, ImovelCar> | null = null;

/** Baixa a base de imóveis do CAR. Idempotente. */
export async function prepararImoveis(): Promise<void> {
  if (imoveisCarregados) return;
  const m = await import("./imoveis-car.json");
  imoveisCarregados = m.default as unknown as ArquivoImoveis;
}

/** Cabeçalho de procedência dos imóveis, para a ficha de proveniência. */
export function cabecalhoImoveis(): CabecalhoImoveis {
  if (!imoveisCarregados) throw new Error("Imóveis do CAR não carregados: chame `await prepararImoveis()` (ou `prepararBase()`) antes.");
  const { imoveis: _omitido, ...cabecalho } = imoveisCarregados;
  return cabecalho;
}

function decodificarAnel(delta: number[], escala: number): Ponto[] {
  const anel: Ponto[] = [];
  let x = delta[0]!, y = delta[1]!;
  anel.push([x / escala, y / escala]);
  for (let i = 2; i < delta.length; i += 2) {
    x += delta[i]!;
    y += delta[i + 1]!;
    anel.push([x / escala, y / escala]);
  }
  return anel;
}

/** Imóveis do CAR já decodificados, em ordem de município e código. Decodifica uma vez. */
export function carregarImoveis(): readonly ImovelCar[] {
  if (!imoveisCarregados) throw new Error("Imóveis do CAR não carregados: chame `await prepararImoveis()` (ou `prepararBase()`) antes.");
  if (imoveisDecodificados) return imoveisDecodificados;
  const a = imoveisCarregados;
  if (a.imoveis.length === 0 || a.imoveis.length !== a.contagens.publicados) {
    throw new Error("src/data/geo/base/imoveis-car.json está truncado ou dessincronizado; rode novamente scripts/base/extrairImoveisCar.mjs.");
  }
  imoveisDecodificados = a.imoveis.map(
    (i): ImovelCar => ({
      codCar: `SP-${i.ibge}-${i.cod}`,
      ibge: i.ibge,
      areaHa: i.ha,
      moduloFiscal: i.mf,
      situacao: a.situacoes[i.sit]!,
      tipo: a.tipos[i.tipo]!,
      sobreposicaoPct: i.sob,
      rings: i.aneis.map((d) => decodificarAnel(d, a.escala)),
    }),
  );
  imoveisPorCod = new Map(imoveisDecodificados.map((i) => [i.codCar, i]));
  return imoveisDecodificados;
}

/** Anéis do imóvel de código `codCar` no CAR; `undefined` se a base não o tem. */
export function aneisDoImovel(codCar: string): Ponto[][] | undefined {
  carregarImoveis();
  return imoveisPorCod!.get(codCar)?.rings;
}

/** Suba junto com `VERSAO` em `scripts/base/amostrarDem.mjs` quando o formato do JSON mudar. */
const VERSAO_RELEVO_ESPERADA = 1;

export interface CabecalhoRelevo {
  versao: number;
  fonte: string;
  licenca: string;
  atribuicao: string;
  extraidoEm: string;
  crs: string;
  tiles: string[];
  observacao: string;
  altitudeMinM: number;
  altitudeMaxM: number;
}

/** Grade regular de altitudes (m): índice = `j * nCols + i`, `j` de sul a norte, `i` de oeste a leste. */
export interface GradeRelevo {
  lonMin: number;
  latMin: number;
  passo: number;
  nCols: number;
  nLinhas: number;
  altitudes: number[];
}

/*
 * A grade é densa (~190 mil floats, 349 KB gzip) e não pede o codec de `codec.ts`: o ganho seria
 * centenas de KB num orçamento de 6 MB em que a viária já ocupa 2,69. Aqui o JSON só tem números,
 * strings e `number[]`, que `resolveJsonModule` infere exatamente como a interface.
 */
/** Cabeçalho de procedência do relevo, para a ficha de proveniência da interface. */
export function cabecalhoRelevo(): CabecalhoRelevo {
  const c = relevo().cabecalho;
  if (!c || typeof c.versao !== "number") {
    throw new Error(
      "src/data/geo/base/relevo.json está sem o cabeçalho de procedência; rode novamente scripts/base/amostrarDem.mjs.",
    );
  }
  if (c.versao !== VERSAO_RELEVO_ESPERADA) {
    throw new Error(
      `relevo.json está na versão ${c.versao} e este código espera a ${VERSAO_RELEVO_ESPERADA}; rode novamente scripts/base/amostrarDem.mjs.`,
    );
  }
  return c as CabecalhoRelevo;
}

/** Grade de altitudes congelada, validada contra a própria geometria declarada. */
export function carregarRelevo(): GradeRelevo {
  cabecalhoRelevo();
  const arquivo = relevo();
  const { nCols, nLinhas, altitudes } = arquivo;
  // Grade truncada daria `undefined` na interpolação e NaN em tudo o que dependesse de altitude.
  if (nCols < 2 || nLinhas < 2 || altitudes.length !== nCols * nLinhas) {
    throw new Error(
      `relevo.json inconsistente: ${altitudes.length} altitudes para ${nCols}x${nLinhas} células; rode novamente scripts/base/amostrarDem.mjs.`,
    );
  }
  return arquivo;
}
