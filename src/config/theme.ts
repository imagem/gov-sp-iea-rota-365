/**
 * Classes de prioridade de rota (FR-009), da mais alta para a mais baixa.
 * `min` é o limite inferior inclusivo do score. A cor nunca é o único canal (C-9): o
 * rótulo `nome` sempre a acompanha.
 */
export const CLASSES_PRIORIDADE: { nome: string; min: number; cor: string }[] = [
  { nome: "Crítica", min: 80, cor: "#b71c1c" },
  { nome: "Alta", min: 60, cor: "#e65100" },
  { nome: "Média", min: 40, cor: "#f9a825" },
  { nome: "Baixa", min: 0, cor: "#2e7d32" },
];

/**
 * Faixas de valor de produção da mancha de densidade das UPAs (Bloco U, D-035), da mais alta para a mais
 * baixa — mesma convenção de `CLASSES_PRIORIDADE`.
 *
 * O BIN É COLORIDO PELA MÉDIA por propriedade, e não pela soma, por uma razão de escala: o tamanho do bin
 * muda com o zoom, então a soma significa coisas diferentes em cada nível e quebras fixas passariam a
 * mentir conforme a pessoa navega. A média por propriedade é invariante ao tamanho do bin e continua
 * respondendo à pergunta de negócio ("onde a produção vale mais"), que era o motivo de recusar a contagem
 * bruta. A densidade — o que a contagem diria — vai no RÓTULO do bin, nunca na cor.
 *
 * As quebras foram MEDIDAS no cenário da seed padrão, não arbitradas. O valor por UPA é fortemente
 * assimétrico (mediana R$ 148 mil, média R$ 401 mil, máximo R$ 37,4 milhões), mas a média por MUNICÍPIO —
 * o agrupamento mais próximo do que um bin agrega — vai de R$ 101 mil a R$ 878 mil, com mediana de R$ 431
 * mil. É essa faixa que as cinco classes cobrem.
 *
 * A FAMÍLIA DE COR É AZUL de propósito: `CLASSES_PRIORIDADE` já ocupa vermelho, laranja, amarelo e verde
 * nas linhas de rota, e um bin amarelo sobre uma rota amarela no mesmo mapa seria lido como a mesma coisa.
 * A opacidade cresce junto com a clareza, para a ordem sobreviver tanto no mapa base escuro quanto no claro.
 *
 * C-9: a cor nunca vai sozinha. Cada classe leva nome na legenda e o bin mostra quantas propriedades agrega.
 */
export const FAIXAS_VALOR_UPA: { nome: string; min: number; cor: [number, number, number, number] }[] = [
  { nome: "Muito alto", min: 750_000, cor: [127, 227, 240, 0.95] },
  { nome: "Alto", min: 500_000, cor: [46, 159, 208, 0.85] },
  { nome: "Médio", min: 300_000, cor: [30, 110, 168, 0.72] },
  { nome: "Baixo", min: 150_000, cor: [21, 73, 127, 0.6] },
  { nome: "Muito baixo", min: 0, cor: [13, 43, 94, 0.45] },
];

/**
 * A MESMA rampa de valor para o mapa base CLARO (Mapa claro de ruas). Sobre fundo escuro, mais claro é mais; sobre
 * fundo claro a ordem inverte: o "Muito alto" de `FAIXAS_VALOR_UPA` (ciano claro) sumiria no OSM. Aqui o valor alto é o
 * azul mais escuro e saturado, o baixo é quase o papel — mesmos nomes e quebras, só a luminância troca de sentido.
 */
export const FAIXAS_VALOR_UPA_CLARO: { nome: string; min: number; cor: [number, number, number, number] }[] = [
  { nome: "Muito alto", min: 750_000, cor: [8, 48, 107, 0.88] },
  { nome: "Alto", min: 500_000, cor: [33, 113, 181, 0.8] },
  { nome: "Médio", min: 300_000, cor: [66, 146, 198, 0.72] },
  { nome: "Baixo", min: 150_000, cor: [158, 202, 225, 0.68] },
  { nome: "Muito baixo", min: 0, cor: [215, 232, 245, 0.62] },
];

/** A faixa de `valor` (R$/ano) na rampa do tema; as rampas já vêm da mais alta para a mais baixa. */
export function faixaDoValor(valor: number, tema: "claro" | "escuro"): { nome: string; min: number; cor: [number, number, number, number] } {
  const rampa = tema === "claro" ? FAIXAS_VALOR_UPA_CLARO : FAIXAS_VALOR_UPA;
  return rampa.find((f) => valor >= f.min) ?? rampa[rampa.length - 1]!;
}

/**
 * Classes fundiárias dos limites das propriedades (D-062), da menor para a maior. É uma ordem (quanto maior o imóvel em
 * módulos fiscais, mais escura a cor), então a rampa é SEQUENCIAL de uma matiz só, e não categórica: índigo, a matiz que
 * a camada já tinha. Fica fora do vermelho/laranja/amarelo/verde das rotas e do azul-ciano da mancha de valor, que
 * nunca aparecem juntos com estes limites (a mancha cede lugar a eles em `ESCALA_DE_TROCA`).
 *
 * O dado é REAL (módulo fiscal do CAR), ao contrário da mancha, que colore produção simulada. C-9: a cor nunca vai
 * sozinha; a legenda diz o nome e a faixa de módulos de cada classe. O contorno é índigo escuro e fino, para a divisa de
 * dois vizinhos continuar legível mesmo quando as cores são parecidas ou o mapa base é escuro.
 */
export const CLASSES_FUNDIARIAS_VISUAIS: { classe: string; rotulo: string; cor: [number, number, number, number] }[] = [
  { classe: "Minifúndio", rotulo: "Minifúndio (menos de 1 módulo fiscal)", cor: [197, 202, 233, 0.6] },
  { classe: "Pequena propriedade", rotulo: "Pequena propriedade (1 a 4 módulos)", cor: [121, 134, 203, 0.62] },
  { classe: "Média propriedade", rotulo: "Média propriedade (4 a 15 módulos)", cor: [63, 81, 181, 0.66] },
  { classe: "Grande propriedade", rotulo: "Grande propriedade (mais de 15 módulos)", cor: [26, 35, 126, 0.78] },
];

/**
 * Por qual atributo os limites das propriedades são coloridos. `classe` é o dado REAL do CAR (D-062); os outros três são
 * produção e porte SIMULADOS sobre a mesma geometria. A escolha mora na store (`upasColorirPor`) e o seletor, nas páginas
 * em que as propriedades são o assunto.
 */
export type AtributoDasUpas = "classe" | "valor" | "area" | "porte";

export const ATRIBUTOS_DAS_UPAS: readonly { id: AtributoDasUpas; rotulo: string; campo: string }[] = [
  { id: "classe", rotulo: "Classe fundiária", campo: "classeFundiaria" },
  { id: "valor", rotulo: "Valor da produção (R$/ano)", campo: "valorProducaoRS" },
  { id: "area", rotulo: "Área de produção (ha)", campo: "areaProducaoHa" },
  { id: "porte", rotulo: "Porte", campo: "classePorte" },
];

export interface FaixaDaUpa {
  readonly rotulo: string;
  readonly cor: [number, number, number, number];
  readonly contorno: [number, number, number, number];
  /** Limite inferior inclusivo, nos atributos numéricos. */
  readonly min?: number;
  /** O valor do campo, nos atributos categóricos. */
  readonly valor?: string;
}

type Rgb = readonly [number, number, number];

/**
 * Cinco passos de cada matiz, do ESCURO para o CLARO. Fora do vermelho/laranja/amarelo/verde das rotas: azul para valor, roxo
 * para área, índigo para porte. A direção da rampa depende do mapa base, e é aqui que ela vira de lado: sobre o mapa escuro,
 * mais claro é mais (o brilho chama o olho); sobre o Mapa claro de ruas é o contrário, e o claro some no papel. Por isso a
 * mesma ordem de faixas recebe cores diferentes por tema, e a legenda e o mapa leem a mesma função.
 */
const MATIZES: Record<Exclude<AtributoDasUpas, "classe">, readonly Rgb[]> = {
  valor: [[13, 43, 94], [21, 73, 127], [30, 110, 168], [46, 159, 208], [127, 227, 240]],
  area: [[60, 20, 110], [96, 50, 160], [132, 92, 196], [176, 140, 226], [224, 200, 250]],
  porte: [[26, 35, 126], [63, 81, 181], [92, 107, 192], [121, 134, 203], [197, 202, 233]],
};

const corDoPasso = (matiz: Exclude<AtributoDasUpas, "classe">, i: number, n: number, tema: "claro" | "escuro"): { cor: [number, number, number, number]; contorno: [number, number, number, number] } => {
  const passos = MATIZES[matiz];
  // n faixas espalhadas pelos cinco passos (3 faixas pegam o 1º, o 3º e o 5º).
  const posicao = n === 1 ? 0 : Math.round((i / (n - 1)) * (passos.length - 1));
  const rgb = passos[tema === "claro" ? passos.length - 1 - posicao : posicao]!;
  const fundo = passos[0]!;
  return tema === "claro"
    ? { cor: [rgb[0], rgb[1], rgb[2], 0.72], contorno: [fundo[0], fundo[1], fundo[2], 0.85] }
    : { cor: [rgb[0], rgb[1], rgb[2], 0.78], contorno: [rgb[0], rgb[1], rgb[2], 1] };
};

const FAIXAS_NUMERICAS: Record<"valor" | "area", readonly { min: number; rotulo: string }[]> = {
  valor: [
    { min: 0, rotulo: "Até R$ 50 mil" },
    { min: 50_000, rotulo: "R$ 50 a 150 mil" },
    { min: 150_000, rotulo: "R$ 150 a 400 mil" },
    { min: 400_000, rotulo: "R$ 400 mil a 1 milhão" },
    { min: 1_000_000, rotulo: "Acima de R$ 1 milhão" },
  ],
  area: [
    { min: 0, rotulo: "Até 5 ha" },
    { min: 5, rotulo: "5 a 20 ha" },
    { min: 20, rotulo: "20 a 60 ha" },
    { min: 60, rotulo: "60 a 200 ha" },
    { min: 200, rotulo: "Acima de 200 ha" },
  ],
};

const FAIXAS_DE_PORTE: readonly { valor: string; rotulo: string }[] = [
  { valor: "Pequena", rotulo: "Pequena (índice de porte abaixo de 0,35)" },
  { valor: "Média", rotulo: "Média (índice de 0,35 a 0,69)" },
  { valor: "Grande", rotulo: "Grande (índice de 0,70 ou mais)" },
];

/** As faixas de cada atributo, da menor para a maior, já com a cor do tema. C-9: todo rótulo diz a faixa, a cor nunca vai sozinha. */
export function faixasDasUpas(atributo: AtributoDasUpas, tema: "claro" | "escuro"): FaixaDaUpa[] {
  if (atributo === "classe")
    return CLASSES_FUNDIARIAS_VISUAIS.map((c) => ({ rotulo: c.rotulo, valor: c.classe, cor: c.cor, contorno: [40, 53, 147, 0.7] }));
  if (atributo === "porte")
    return FAIXAS_DE_PORTE.map((f, i) => ({ rotulo: f.rotulo, valor: f.valor, ...corDoPasso("porte", i, FAIXAS_DE_PORTE.length, tema) }));
  const faixas = FAIXAS_NUMERICAS[atributo];
  return faixas.map((f, i) => ({ rotulo: f.rotulo, min: f.min, ...corDoPasso(atributo, i, faixas.length, tema) }));
}

/** Campo agregado que o bin colore: média do valor anual de produção das propriedades que ele contém. */
export const CAMPO_BIN_VALOR = "valorMedioUpa";
/** Campo que o bin ROTULA: a contagem embutida do SDK — a densidade, em número, sem agregar campo novo. */
export const CAMPO_BIN_CONTAGEM = "aggregateCount";

/**
 * As QUATRO faixas categóricas do padrão de amostragem (V-003/V-004, D-037), em RGB, para o renderer
 * do SDK desenhar as rotas alternativas comparadas no mapa.
 *
 * POR QUE ELAS ESTÃO DUPLICADAS AQUI. A fonte de verdade é `--cor-serie-1..4` de `tokens.css` (C-16),
 * mas o SDK não lê CSS: ele recebe RGB e o manda ao shader. A duplicação é declarada, como a de
 * `FAIXAS_VALOR_UPA`, e `tests/ui/padraoAmostragem.test.ts` trava as duas listas uma contra a outra —
 * mudar um hex no CSS sem mudar aqui reprova.
 *
 * MEDIDAS, não escolhidas: pior par CVD ΔE 12,4 (protanopia) e 14,8 (tritanopia); visão normal
 * ΔE 21,3. Ordem FIXA, nunca ciclada: a quinta rota não ganha cor nova.
 */
export const CORES_ROTAS: readonly (readonly [number, number, number])[] = [
  [4, 101, 175], // --cor-serie-1  #0465af  azul
  [19, 166, 146], // --cor-serie-2  #13a692  teal
  [189, 80, 253], // --cor-serie-3  #bd50fd  violeta
  [175, 8, 115], // --cor-serie-4  #af0873  magenta
];
