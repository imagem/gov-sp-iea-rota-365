// Tipos de domínio do IEA (§5.1 da spec). Camada pura: sem SDK, sem DOM.

/** Sempre `[lon, lat]`, EPSG:4326. */
export type Ponto = [number, number];

export type Cadeia = "leite" | "ovos" | "hortalicas" | "cafe" | "cana" | "citros" | "graos" | "corte";

/**
 * Cultura com faixa de aptidão altimétrica (§3.9). Não é `Cadeia`: `uva` é cultura sem
 * cadeia própria no cenário, e `leite`/`ovos`/`corte` são cadeias sem faixa de aptidão.
 * A Task 28 mapeia `Cadeia → Cultura | null`.
 */
export type Cultura = "cafe" | "uva" | "hortalicas" | "citros" | "cana" | "graos";

export type ClasseSuperficie = "Pavimentada" | "Cascalho" | "Terra";

/** De onde veio `classeSuperficie`: da tag `surface` do OSM (observada), ou da recaída pela classe da via (inferida). */
export type OrigemSuperficie = "observada" | "inferida";
export type ClassePrioridade = "Crítica" | "Alta" | "Média" | "Baixa";
export type ClassePorte = "Grande" | "Média" | "Pequena";

/** Classe fundiária pelo módulo fiscal do imóvel (Lei 8.629/1993). Dado REAL do CAR, ao contrário de `ClassePorte`, que é índice derivado. */
export type ClasseFundiaria = "Minifúndio" | "Pequena propriedade" | "Média propriedade" | "Grande propriedade";

/** Faixas de acessibilidade em minutos até a sede (§3.7). */
export type Faixa = "0–15" | "15–30" | "30–45" | "45–60" | ">60" | "Inalcançável";

/*
 * Construção em fases. Upa e SegmentoRota nascem incompletas e são completadas por tarefas
 * posteriores; com `strict` + `exactOptionalPropertyTypes` isso exige tipos separados, e não
 * campos opcionais. Cada gerador devolve o tipo *Base; quem completa devolve o tipo cheio.
 *   UpaBase           -> Task 7 (gerarUpas)
 *   UpaDerivada       -> Task 8 (noAcessoId, distRotaM) e Task 9 (tempoSedeMin)
 *   Upa               -> completa após a Task 9; é o tipo de trabalho da Task 10 em diante
 *   UpaComPorte       -> Task 26 (indicePorte, classePorte): valor calculado, não campo pré-preenchido
 *   UpaComRisco       -> Task 28 (riscoAmbiental): valor calculado, não campo pré-preenchido
 *   SegmentoRotaBase  -> base viária congelada do OSM, completada por `montarRedeViaria`
 *   SegmentoDerivado  -> Task 9 (fatores F1, F2, F3, F5, F6 bruto, upasAtendidas)
 *   SegmentoRota      -> completa após a Task 9; é o tipo de trabalho da Task 10 em diante
 *   SegmentoComScore  -> Task 16 (computeScore): SegmentoRota & ScoreDetalhado, com score,
 *                        classe e contribuicoes; valor calculado, não campo pré-preenchido
 */

/**
 * Propriedade rural. DESDE D-062 a geometria, a área, o módulo fiscal e a situação são REAIS (imóvel do CAR/SICAR, autodeclarado);
 * cadeia, produção, valor, equipamentos e distância ao curso d'água continuam SIMULADOS sobre ela. A geometria NÃO viaja
 * no cenário (orçamento de D-018): vive em `imoveis-car.json` e se liga à UPA por `codCar` (`aneisDoImovel`).
 */
export interface UpaBase {
  id: string; // "UPA-00001", sequencial na ordem da base congelada
  /** Código do imóvel no CAR (`SP-<IBGE>-<hash>`): a procedência e a chave da geometria. */
  codCar: string;
  centroide: Ponto;
  municipio: string;
  /** Módulo fiscal do município aplicado ao imóvel (campo `mod_fiscal` do CAR), em módulos. */
  moduloFiscal: number;
  classeFundiaria: ClasseFundiaria;
  /** Condição de análise do imóvel no CAR, como o SICAR a publica (sem acento). */
  situacaoCar: string;
  /** % da área do imóvel coberta por OUTRO imóvel mantido. O CAR é autodeclarado e sobrepõe; a sobreposição parcial não é corrigida. */
  sobreposicaoPct: number;
  areaTotalHa: number;
  areaProducaoHa: number;
  cadeia: Cadeia;
  producaoTAno: number;
  /** Valor anual da produção em R$ (produção × preço médio da cadeia): unidade comparável entre cadeias. */
  valorProducaoRS: number;
  nEquipamentos: number;
  altitudeMediaM: number;
  altitudeMinM: number;
  altitudeMaxM: number;
  declividadeMediaPct: number;
  distCursoDaguaM: number;
  /** Constante exibida na interface (C-2). */
  vintageProducao: "LUPA 2016/17";
}

/** Campos de rede da UPA: Task 8 preenche `noAcessoId` e `distRotaM`; Task 9 preenche `tempoSedeMin`. */
export interface UpaDerivada {
  /** Camada L5: distância à rota reconhecida mais próxima. */
  distRotaM: number;
  noAcessoId: string;
  /** `Number.POSITIVE_INFINITY` quando a UPA não alcança a sede (exibida como `Inalcançável`). */
  tempoSedeMin: number;
}

export type Upa = UpaBase & UpaDerivada;

/** Upa enriquecida com o porte de §3.8 (índice [0,1] e faixa). Produzida na Task 26. */
export type UpaComPorte = Upa & { porte: number; classePorte: ClassePorte };

/** Upa enriquecida com o risco ambiental 0–100 de §3.9. Produzida na Task 28. */
export type UpaComRisco = Upa & { riscoAmbiental: number };

/** Segmento de rota, como sai da malha viária real (OpenStreetMap congelado) via `montarRedeViaria`. */
export interface SegmentoRotaBase {
  id: string; // "SEG-0001"
  paths: Ponto[][];
  noA: string;
  noB: string;
  municipios: string[];
  /**
   * Comprimento do trecho entre dois nós, em km. A faixa "0,5 a 8 km" que aqui se lia era
   * propriedade do gerador sintético, nunca lei do domínio: na rede REAL do OpenStreetMap o teto de
   * 8 km é imposto pela nodificação (cadeia mais longa é repartida), mas o piso não existe — um
   * toco de 200 m entre dois entroncamentos reais é 200 m de estrada. Distribuição observada nos
   * 28.467 trechos da base congelada: mediana 0,27 km, p90 1,34 km, máximo 7,96 km; 67,7% dos
   * trechos ficam abaixo de 0,5 km, o que corresponde a 21,1% da quilometragem.
   */
  extensaoKm: number;
  classeSuperficie: ClasseSuperficie;
  /**
   * Procedência da superfície (C-13). Opcional porque a malha sintética não tem procedência a declarar; na rede real vem
   * da base e viaja no artefato (22,6% inferida), para o cartão da rota declará-la sem baixar a base viária (R-14).
   */
  origemSuperficie?: OrigemSuperficie;
  declividadeMediaPct: number;
}

/** Campos derivados: Task 9 preenche os fatores brutos e `upasAtendidas`. */
export interface SegmentoDerivado {
  /** F1 — UPAs atendidas. */
  nUpas: number;
  /**
   * F2 — produção escoada: valor anual agregado, em R$, das UPAs atendidas (soma de `valorProducaoRS`).
   * É valor e não tonelagem de propósito: tonelada de cana e tonelada de boi não são a mesma grandeza
   * (razão de ~267× entre rendimentos por hectare); em reais a razão cai para ~25×, que é economia real.
   * Toneladas por cadeia, quando necessárias, somam-se das UPAs (`Upa.producaoTAno`).
   */
  producaoValorRS: number;
  /**
   * F3 — fração [0,1] das UPAs atendidas sem segundo caminho. Sem UPA atendida vale 0 (e não 1):
   * "nenhuma propriedade depende exclusivamente deste trecho" é a leitura correta quando não há propriedade.
   */
  fracSemAlternativa: number;
  /** F5 — UPAs com este segmento no caminho mínimo até a sede. */
  nUpasServico: number;
  // F6 não é campo: `computeScore` (Task 16) o calcula normalizando `nUpas` e `producaoValorRS` contra o p95
  // antes de somar e dividir por `extensaoKm`. Somar contagem a reais crus seria erro de categoria.
  /** Ids das UPAs atendidas (FR-035). */
  upasAtendidas: string[];
}

export type SegmentoRota = SegmentoRotaBase & SegmentoDerivado;

export interface Contribuicao {
  id: string;
  bruto: number;
  norm: number;
  peso: number;
  pontos: number;
}

export interface ScoreDetalhado {
  score: number;
  classe: ClassePrioridade;
  contribuicoes: Contribuicao[];
}

export type SegmentoComScore = SegmentoRota & ScoreDetalhado;

export interface NoGrafo {
  id: string;
  coord: Ponto;
  /** Nome do município, quando o nó é a sede urbana. */
  sedeDe?: string;
}

export interface Municipio {
  /** Código oficial do IBGE (7 dígitos, UF 35). */
  codIbge: string;
  nome: string;
  rings: Ponto[][];
  sedeCoord: Ponto;
  areaKm2: number;
}

export interface Cluster {
  id: string;
  tipo: "grande" | "pequena";
  upaIds: string[];
  centroide: Ponto;
  nUpas: number;
  areaTotalHa: number;
  areaProducaoHa: number;
  nEquipamentos: number;
  cadeiasPredominantes: Cadeia[];
}

/** Campo de relevo sintético (implementado na Task 6, em `src/data/generators/relevo.ts`). */
export interface CampoRelevo {
  altitudeM(p: Ponto): number;
  declividadePct(p: Ponto): number;
  estatisticasDe(anel: Ponto[]): { media: number; min: number; max: number; declividade: number };
}

export interface Cenario {
  seed: number;
  municipios: Municipio[];
  upas: Upa[];
  segmentos: SegmentoRota[];
  nos: NoGrafo[];
  campoRelevo: CampoRelevo;
  /** Instante de geração em ISO 8601. */
  geradoEm: string;
}

/**
 * O que o app consome do cenário: tudo, exceto `campoRelevo` (funções, não serializáveis). Altitude e
 * declividade já estão gravadas em cada `Upa`. Um `Cenario` gerado no navegador ou um artefato de build
 * entram igualmente aqui.
 */
export type CenarioServido = Omit<Cenario, "campoRelevo">;
