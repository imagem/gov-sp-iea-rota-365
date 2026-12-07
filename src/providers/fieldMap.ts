// Contrato de campos das camadas e mapeamento declarativo externo -> domínio (FR-131 a FR-133).
//
// Os nomes aqui são os do DOMÍNIO (`src/domain/types.ts`). Uma camada externa é aceita se, depois de
// traduzidos os nomes pelo `MAPEAMENTO_CAMPOS`, contiver todos os campos `obrigatorio`.
//
// R-NOME: toneladas e reais são grandezas distintas e assim permanecem.
//   - `upas.producaoTAno`        = toneladas por ano (t/ano)
//   - `upas.valorProducaoRS`     = valor anual em reais (R$/ano)
//   - `rotas.producaoValorRS`    = soma de `valorProducaoRS` das UPAs atendidas (R$/ano)
// Não existe `producaoTAno` em rotas: um campo com nome de tonelada guardando reais esconderia erro de unidade.

import type { LayerKey } from "./types";

export interface CampoEsquema {
  nome: string;
  alias: string;
  tipo: "string" | "double" | "integer";
  /** Obrigatório na origem externa. Os opcionais são derivados no cliente ou meramente informativos. */
  obrigatorio: boolean;
}

const c = (nome: string, alias: string, tipo: CampoEsquema["tipo"], obrigatorio: boolean): CampoEsquema => ({
  nome,
  alias,
  tipo,
  obrigatorio,
});

export const ESQUEMA_CAMPOS: Record<LayerKey, CampoEsquema[]> = {
  municipios: [
    c("codIbge", "Código do município", "string", true),
    c("nome", "Município", "string", true),
    c("areaKm2", "Área (km²)", "double", true),
  ],
  sedes: [c("codIbge", "Código do município", "string", true), c("nome", "Sede urbana", "string", true)],
  upas: [
    c("id", "UPA", "string", true),
    c("municipio", "Município", "string", true),
    c("areaTotalHa", "Área total (ha)", "double", true),
    c("areaProducaoHa", "Área de produção (ha)", "double", true),
    c("cadeia", "Cadeia produtiva", "string", true),
    c("producaoTAno", "Produção (t/ano)", "double", true),
    c("valorProducaoRS", "Valor da produção (R$/ano)", "double", true),
    c("nEquipamentos", "Equipamentos", "integer", true),
    c("altitudeMediaM", "Altitude média (m)", "double", false),
    c("altitudeMinM", "Altitude mínima (m)", "double", false),
    c("altitudeMaxM", "Altitude máxima (m)", "double", false),
    c("declividadeMediaPct", "Declividade média (%)", "double", false),
    c("distCursoDaguaM", "Distância ao curso d'água (m)", "double", false),
    c("distRotaM", "Distância à rota (m)", "double", false),
    c("noAcessoId", "Nó de acesso", "string", false),
    c("tempoSedeMin", "Tempo até a sede (min)", "double", false),
    c("vintageProducao", "Base de produção", "string", false),
    // Dado REAL do CAR (D-062): procedência do imóvel, não valor simulado.
    c("codCar", "Código do imóvel (CAR)", "string", false),
    c("moduloFiscal", "Módulos fiscais", "double", false),
    c("classeFundiaria", "Classe fundiária", "string", false),
    // Índice derivado (§3.8), não dado do CAR: Pequena, Média ou Grande. Opcional: a camada publicada antes dele só perde a coloração por porte.
    c("classePorte", "Porte", "string", false),
    c("situacaoCar", "Situação no CAR", "string", false),
    c("sobreposicaoPct", "Sobreposição com outro imóvel (%)", "double", false),
  ],
  rotas: [
    c("id", "Segmento", "string", true),
    c("noA", "Nó A", "string", true),
    c("noB", "Nó B", "string", true),
    c("extensaoKm", "Extensão (km)", "double", true),
    c("classeSuperficie", "Superfície", "string", true),
    c("declividadeMediaPct", "Declividade média (%)", "double", true),
    c("municipios", "Municípios", "string", false),
    // Identidade da via física: segmentos entre o mesmo par de nós (arestas paralelas) compartilham o valor.
    c("viaId", "Via física", "string", false),
    c("nUpas", "UPAs atendidas", "integer", false),
    c("producaoValorRS", "Valor escoado (R$/ano)", "double", false),
    c("fracSemAlternativa", "Fração sem alternativa", "double", false),
    // double: o domínio reparte empates de caminho mínimo em frações; "integer" descartaria a feição em silêncio.
    c("nUpasServico", "UPAs com o trecho no caminho mínimo", "double", false),
    // Derivados no cliente por `computeScore` e regravados a cada mudança de pesos (Task 17): o renderer lê `score`.
    c("score", "Score de prioridade (0–100)", "double", false),
    c("classe", "Classe de prioridade", "string", false),
  ],
  lupa: [
    c("id", "UPA", "string", true),
    c("cadeia", "Cadeia produtiva", "string", true),
    c("areaTotalHa", "Área total (ha)", "double", true),
    c("areaProducaoHa", "Área de produção (ha)", "double", true),
    c("producaoTAno", "Produção (t/ano)", "double", true),
    c("valorProducaoRS", "Valor da produção (R$/ano)", "double", true),
    c("nEquipamentos", "Equipamentos", "integer", true),
    c("municipio", "Município", "string", false),
    c("vintageProducao", "Base de produção", "string", false),
  ],
};

const obrigatorios = (key: LayerKey): string[] => ESQUEMA_CAMPOS[key].filter((f) => f.obrigatorio).map((f) => f.nome);

export const CAMPOS_OBRIGATORIOS: Record<LayerKey, string[]> = {
  municipios: obrigatorios("municipios"),
  upas: obrigatorios("upas"),
  rotas: obrigatorios("rotas"),
  sedes: obrigatorios("sedes"),
  lupa: obrigatorios("lupa"),
};

/**
 * Mapeamento declarativo: nome do campo na camada EXTERNA -> nome do campo de DOMÍNIO (FR-132).
 *
 * DEVE permanecer vazio até o adaptador FR-131 existir. Hoje o mapa só serve à validação: a camada externa
 * mantém os nomes originais e todo consumidor lê nomes de domínio. Por isso, um mapa NÃO vazio faz
 * `carregarCamadaExterna` REJEITAR a camada (cai no simulado): preencher o mapa sem o adaptador não
 * habilita a camada, recusa-a. Formato futuro, por exemplo:
 *   upas: { COD_UPA: "id", AREA_HA: "areaTotalHa", MUN: "municipio" },
 * `producaoTAno` (toneladas) e `valorProducaoRS` (reais) nunca podem apontar para o mesmo campo externo
 * (ver `validarMapeamento`).
 */
export const MAPEAMENTO_CAMPOS: Record<LayerKey, Record<string, string>> = {
  municipios: {},
  sedes: {},
  upas: {},
  rotas: {},
  lupa: {},
};

/** Motivo de recusa de um mapa malformado (dois campos externos para o mesmo campo de domínio), ou `null`. */
export function validarMapeamento(mapa: Record<string, string>): string | null {
  const donos = new Map<string, string>();
  for (const [externo, dominio] of Object.entries(mapa)) {
    const outro = donos.get(dominio);
    if (outro !== undefined) return `mapeamento ambíguo: "${outro}" e "${externo}" apontam para "${dominio}"`;
    donos.set(dominio, externo);
  }
  return null;
}

const TIPOS_NUMERICOS = new Set(["double", "single", "integer", "small-integer", "long"]);

/** Campos presentes cujo tipo não é o do esquema (a família numérica é aceita como equivalente). */
export function tiposIncompativeis(key: LayerKey, campos: { nome: string; tipo: string }[]): string[] {
  const esperado = new Map(ESQUEMA_CAMPOS[key].map((f) => [f.nome, f.tipo]));
  const ruins: string[] = [];
  for (const { nome, tipo } of campos) {
    const alvo = esperado.get(nome);
    if (alvo === undefined) continue;
    const compativel = alvo === "string" ? tipo === "string" : TIPOS_NUMERICOS.has(tipo);
    if (!compativel) ruins.push(`${nome} (${tipo}, esperado ${alvo})`);
  }
  return ruins;
}

/** Traduz nomes de campos externos para nomes de domínio; o que não consta no mapa passa inalterado. */
export function traduzirCampos(externos: string[], mapa: Record<string, string>): string[] {
  return externos.map((nome) => mapa[nome] ?? nome);
}

export function validarCampos(key: LayerKey, campos: string[]): { ok: boolean; faltando: string[] } {
  const presentes = new Set(campos);
  const faltando = CAMPOS_OBRIGATORIOS[key].filter((nome) => !presentes.has(nome));
  return { ok: faltando.length === 0, faltando };
}
