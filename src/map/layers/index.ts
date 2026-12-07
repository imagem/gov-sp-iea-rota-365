// Montagem das camadas do cenário no mapa, na ordem de z, com simbologia e título em pt-BR.
// Toda camada vem de `resolverCamada`: este módulo nunca constrói um FeatureLayer (origem plugável).

import { watch } from "@arcgis/core/core/reactiveUtils.js";
import type EsriMap from "@arcgis/core/Map.js";
import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type Renderer from "@arcgis/core/renderers/Renderer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { montarMunicipios } from "../../data/geo/gerarMalha";
import type { CenarioServido, Municipio } from "../../domain/types";
import { resolverCamada } from "../../providers/resolver";
import type { LayerKey, ResultadoCamada } from "../../providers/types";
import type { ScoreDetalhado, SegmentoComScore } from "../../domain/types";
import { CAMPO_BIN_CONTAGEM, CAMPO_BIN_VALOR, FAIXAS_VALOR_UPA } from "../../config/theme";
import { store } from "../../state/store";
import { temaEfetivo } from "../../ui/common/Tema";
import { rendererDasUpas } from "../estiloDasUpas";
import { rendererPrioridade } from "../renderers";
import { gravarScores } from "../sincronia";
import {
  MOTIVO_INDISPONIVEL,
  TITULO_INDISPONIVEL,
  TITULO_SUBSTITUTO,
  criarAltimetria,
  criarHillshadePublico,
  criarMarcadorIndisponivel,
  definirEstadoAltimetria,
  itemIdConfigurado,
  type DependenciasAltimetria,
  type EstadoAltimetria,
} from "./altimetriaLayer";
import { idsDeSegmentosSombra, mapaSombraParaPrincipal, type LinhaSegmento } from "../vias";

/** Ordem de z, de baixo para cima. `altimetria` (Task 14) fica na base; o relevo público de substituição também. */
export const ORDEM_Z = ["altimetria", "municipios", "rotas", "lupa", "upas", "sedes"] as const;
export type ChaveNaOrdem = (typeof ORDEM_Z)[number];

/** Camadas que o cenário fornece e que `montarCamadas` põe no mapa. */
export const CAMADAS_DO_CENARIO = ["municipios", "rotas", "lupa", "upas", "sedes"] as const satisfies readonly LayerKey[];

/**
 * UMA LINHA POR COISA NO MAPA (2026-11-10). A lista de Camadas mostrava sete entradas para quatro coisas, e
 * três delas pareciam quebradas:
 *
 *  - "Propriedades rurais · densidade" e "· talhões" são a MESMA informação em duas resoluções, trocadas em
 *    1:100.000 por `ESCALA_DE_TROCA` (D-035). Quem abria a lista na escala regional via uma entrada acesa e
 *    pintada e outra acesa e VAZIA — e concluía, com razão, que uma delas não funciona. Agora há uma linha
 *    só, "Propriedades rurais": `upas` sai da lista (`FORA_DA_LISTA`) e acompanha `lupa` no botão de ligar e
 *    desligar (ver `itemDeCamada`, em chrome.ts). A troca por escala não mudou em nada.
 *  - "Altimetria" sai da lista porque, sem item do Living Atlas configurado (o caso deste repositório), ela é
 *    um marcador que não desenha nada. Quem a liga é o botão "Relevo (hillshade) ao fundo" do painel de
 *    Aptidão, onde o relevo significa alguma coisa.
 *  - As sobreposições de análise (Cobertura de serviços, Aptidão, Clusters, Escoamento) nunca foram camadas
 *    do usuário: são a SAÍDA de um painel, acesa e apagada por ele. Cada uma recebe `listMode: "hide"` no seu
 *    próprio módulo (`map/*Overlay.ts`).
 */
export const TITULOS: Record<ChaveNaOrdem, string> = {
  altimetria: "Altimetria",
  municipios: "Municípios",
  rotas: "Rotas",
  lupa: "Propriedades rurais",
  upas: "Propriedades rurais · limites (CAR)",
  sedes: "Sedes urbanas",
};

/**
 * Camadas que existem no mapa mas não têm linha própria na lista de Camadas. Não é o mesmo que estar
 * desligada: elas desenham normalmente — só não têm controle próprio, porque outra linha já as governa
 * (`upas`, pela de `lupa`) ou porque quem as governa é um painel (`altimetria`, pelo de Aptidão).
 */
export const FORA_DA_LISTA: readonly ChaveNaOrdem[] = ["upas", "altimetria"];

/**
 * Escala em que a mancha cede lugar aos talhões (Bloco U, D-035).
 *
 * As duas camadas mostram A MESMA COISA em resoluções diferentes, e por isso nunca aparecem juntas: até
 * 1:100.000 (visão regional e municipal) o mapa mostra a mancha de densidade, que é o que se lê de longe;
 * aproximando mais do que isso, a mancha sai e entram os talhões, que só então têm tamanho de tela
 * suficiente para significar alguma coisa. Era a sobreposição dos 10.199 retângulos VISTA DE LONGE que não
 * se entendia — a geometria nunca esteve errada, o nível de leitura é que estava (U-006).
 */
export const ESCALA_DE_TROCA = 100_000;

/**
 * Rótulos dos municípios que CRESCEM com o zoom (D-061, item 5 da revisão de interface): 9 px na regional inteira, 12 px
 * ao aproximar e 14 px de perto. Mesmo símbolo de antes; o corte de 1:900.000 continua (além dele, só o contorno).
 */
export function rotulosDosMunicipios(): { labelExpressionInfo: { expression: string }; symbol: { type: "text"; color: string; haloColor: number[]; haloSize: number; font: { size: number; weight: "bold" } }; minScale: number; maxScale: number }[] {
  const classe = (size: number, minScale: number, maxScale: number) => ({
    labelExpressionInfo: { expression: "$feature.nome" },
    symbol: { type: "text" as const, color: "#37474f", haloColor: [255, 255, 255, 0.85], haloSize: 1.5, font: { size, weight: "bold" as const } },
    minScale,
    maxScale,
  });
  return [classe(9, 900_000, 500_000), classe(12, 500_000, 150_000), classe(14, 150_000, 0)];
}

/**
 * Teto da última classe de valor. NÃO é o maior inteiro seguro do JavaScript: um valor daquela ordem
 * atravessa o renderer até o shader WebGL como float e é fonte de erro silencioso de desenho. R$ 1
 * bilhão por ano numa única propriedade é impossível no cenário (o máximo medido é R$ 37,4 milhões) e cabe
 * num float sem drama.
 */
export const TETO_VALOR_UPA = 1_000_000_000;

const posicaoNaOrdem = (id: string): number => (ORDEM_Z as readonly string[]).indexOf(id);

/** Posição de inserção de `chave` entre as camadas já presentes (ids em ordem de baixo para cima). */
export function indiceDeInsercao(idsPresentes: readonly string[], chave: ChaveNaOrdem): number {
  const minha = posicaoNaOrdem(chave);
  return idsPresentes.filter((id) => posicaoNaOrdem(id) !== -1 && posicaoNaOrdem(id) < minha).length;
}

/** Segmentos-sombra por camada de rotas (sombra -> principal), para `selecionarSegmento`. */
const sombrasPorCamada = new WeakMap<FeatureLayer, Map<string, string>>();

/** O segmento que representa a via de `id`: ele próprio, ou o principal quando `id` é uma cópia paralela. */
export function segmentoDaVia(camada: FeatureLayer, id: string): string {
  return sombrasPorCamada.get(camada)?.get(id) ?? id;
}

/**
 * O tipo de escrita de `FeatureLayer.renderer` (`...Properties`) não aceita instâncias sob
 * `exactOptionalPropertyTypes`, embora o SDK as aceite em tempo de execução. Único ponto de conversão.
 */
const definirRenderer = (layer: FeatureLayer, renderer: Renderer): void => {
  layer.renderer = renderer as unknown as NonNullable<ConstructorParameters<typeof FeatureLayer>[0]>["renderer"];
};

/**
 * A mancha de densidade (Bloco U). Agrega as propriedades em bins hexagonais e colore cada bin pela MÉDIA
 * do valor de produção das propriedades que ele contém — ver a justificativa de escala em `FAIXAS_VALOR_UPA`.
 *
 * O NÚMERO NO BIN NÃO É ENFEITE: é o canal que impede a leitura por cor sozinha (C-9). A cor diz quanto
 * vale, em média, a produção ali; o número diz quantas propriedades sustentam aquela média. Um bin azul
 * claro com 3 propriedades e outro com 300 contam histórias diferentes, e só o número separa os dois.
 *
 * O nível do bin NÃO é fixado: ele acompanha o zoom, que é a "mancha dinâmica" que o parceiro pediu. É
 * justamente por isso que a cor não pode ser uma soma (bins maiores somariam mais sem significar mais).
 */
function aplicarBinning(layer: FeatureLayer): void {
  const faixas = [...FAIXAS_VALOR_UPA].sort((a, b) => a.min - b.min);
  layer.featureReduction = {
    type: "binning",
    binType: "geohash",
    // NÍVEL FIXO, e isto foi medido na tela: com o nível automático o SDK escolhe, na escala de abertura
    // da demonstração, células tão grandes que os 24 municípios inteiros caem em UMA — o resultado é um
    // banho de cor uniforme, não uma mancha de densidade. O nível 5 dá células de cerca de 5 km, e a
    // região (perto de 100 km de lado) cabe em algumas centenas delas, que é o que se lê como mancha.
    // A mancha continua dinâmica no sentido que importa: ela se recompõe conforme a janela se move.
    fixedBinLevel: 5,
    fields: [
      {
        name: CAMPO_BIN_VALOR,
        alias: "Valor médio por propriedade (R$/ano)",
        onStatisticField: "valorProducaoRS",
        statisticType: "avg",
      },
    ],
    renderer: {
      type: "class-breaks",
      field: CAMPO_BIN_VALOR,
      classBreakInfos: faixas.map((f, i) => {
        const seguinte = faixas[i + 1];
        return {
          minValue: f.min,
          maxValue: seguinte === undefined ? TETO_VALOR_UPA : seguinte.min - 1,
          label: f.nome,
          symbol: { type: "simple-fill" as const, color: f.cor, outline: { color: [255, 255, 255, 0.25], width: 0.5 } },
        };
      }),
      defaultLabel: "Sem produção declarada",
      defaultSymbol: { type: "simple-fill", color: [120, 144, 156, 0.25], outline: { color: [255, 255, 255, 0.2], width: 0.5 } },
    },
    labelsVisible: true,
    labelingInfo: [
      {
        // `aggregateCount` é do SDK: quantas feições o bin agrega. Nenhum campo novo é agregado por isto.
        labelExpressionInfo: { expression: `Text($feature.${CAMPO_BIN_CONTAGEM}, "#,###")` },
        symbol: {
          type: "text",
          color: "#ffffff",
          haloColor: [0, 0, 0, 0.65],
          haloSize: 1.2,
          font: { size: 9, weight: "bold" },
        },
        deconflictionStrategy: "none",
      },
    ],
    popupEnabled: false,
  } as unknown as NonNullable<ConstructorParameters<typeof FeatureLayer>[0]>["featureReduction"];
}

function aplicarSimbologia(chave: LayerKey, layer: FeatureLayer): void {
  layer.title = TITULOS[chave];
  if ((FORA_DA_LISTA as readonly string[]).includes(chave)) layer.listMode = "hide";
  switch (chave) {
    case "municipios":
      layer.renderer = {
        type: "simple",
        label: "Limite municipal",
        symbol: {
          type: "simple-fill",
          color: [52, 225, 235, 0.06],
          outline: { color: [52, 225, 235, 1], width: 1.5 },
        },
      };
      layer.labelingInfo = rotulosDosMunicipios() as never; // objetos simples: o SDK faz o autocast para LabelClass
      break;
    case "rotas":
      definirRenderer(layer, rendererPrioridade());
      break;
    case "upas":
      // Limites REAIS do CAR (D-062). Por padrão, coloridos pela classe fundiária (módulo fiscal): rampa ordinal de uma
      // matiz só, fora da paleta de prioridade das rotas. A pessoa pode trocar o atributo (valor, área, porte) e a rampa
      // segue o tema: `ligarEstiloDasUpas` (estiloDasUpas.ts) mantém isso depois da montagem.
      layer.renderer = rendererDasUpas(store.upasColorirPor, temaEfetivo(store.tema)) as never;
      // Só desenha ao APROXIMAR de 1:100.000: de longe, quem responde é a mancha. É a mesma informação em
      // duas resoluções, e as duas juntas na tela seriam ruído sobre ruído.
      layer.minScale = ESCALA_DE_TROCA;
      break;
    case "sedes":
      layer.renderer = {
        type: "simple",
        label: "Sede urbana",
        symbol: {
          type: "simple-marker",
          style: "square",
          size: 8,
          color: "#ffffff",
          outline: { color: "#212121", width: 1.6 },
        },
      };
      break;
    case "lupa":
      // Símbolo base minúsculo: ele quase nunca é visto, porque o binning substitui os pontos. Existe para
      // o caso de o SDK desenhar a camada sem agregação (bin desligado), em vez de cair no padrão berrante.
      layer.renderer = {
        type: "simple",
        label: "Propriedade rural (UPA)",
        symbol: { type: "simple-marker", size: 3, color: [46, 159, 208, 0.7], outline: { color: [255, 255, 255, 0.3], width: 0.3 } },
      };
      aplicarBinning(layer);
      // Espelho do `minScale` das UPAs: a mancha para onde os talhões começam, nunca as duas ao mesmo tempo.
      layer.maxScale = ESCALA_DE_TROCA;
      break;
  }
}

/** Linhas (id, viaId, valor) da camada de rotas, lidas da própria camada. `null` se ela não traz `viaId`. */
async function lerLinhasDeSegmentos(layer: FeatureLayer): Promise<LinhaSegmento[] | null> {
  await layer.load();
  if (!layer.fields.some((f) => f.name === "viaId")) return null;
  const r = await layer.queryFeatures({
    where: "1=1",
    outFields: ["id", "viaId", "producaoValorRS"],
    returnGeometry: false,
  });
  return r.features.map((f) => ({
    id: String(f.attributes.id),
    viaId: String(f.attributes.viaId),
    producaoValorRS: Number(f.attributes.producaoValorRS ?? 0),
  }));
}

/**
 * Desenha por via física, não por segmento bruto: as cópias paralelas perdedoras (fatores zerados) saem da
 * camada por `definitionExpression`. Sem isso, cada uma apareceria como uma estrada de valor zero sobre uma
 * estrada de valor alto do mesmo trajeto.
 */
async function ocultarSegmentosSombra(layer: FeatureLayer): Promise<void> {
  const linhas = await lerLinhasDeSegmentos(layer);
  if (linhas === null) return;
  sombrasPorCamada.set(layer, mapaSombraParaPrincipal(linhas));
  const ids = idsDeSegmentosSombra(linhas);
  if (ids.length > 0) {
    layer.definitionExpression = `id NOT IN (${ids.map((i) => `'${i.replace(/'/g, "''")}'`).join(", ")})`;
  }
}

function inserir(view: MapView, chave: ChaveNaOrdem, layer: FeatureLayer): void {
  const mapa = view.map;
  if (mapa === null || mapa === undefined) throw new Error("MapView sem mapa");
  const presentes = mapa.layers.toArray().map((l) => l.id);
  mapa.add(layer, indiceDeInsercao(presentes, chave));
}

/** Municípios com que cada camada de malha foi construída (para conferir contra o cenário final). */
const malhaDaCamada = new WeakMap<FeatureLayer, readonly Municipio[]>();

/** Tolerância da conferência das malhas: 1e-9° (~0,1 mm), muito abaixo de qualquer diferença visível. */
export const TOLERANCIA_MALHA_GRAUS = 1e-9;

/** Verdadeiro quando as duas malhas têm os mesmos municípios e vértices, dentro de `tol` graus. */
export function malhasEquivalentes(
  a: readonly Municipio[],
  b: readonly Municipio[],
  tol: number = TOLERANCIA_MALHA_GRAUS,
): boolean {
  if (a.length !== b.length) return false;
  return a.every((m, i) => {
    const n = b[i]!;
    if (m.codIbge !== n.codIbge || m.rings.length !== n.rings.length) return false;
    return m.rings.every((anel, j) => {
      const outro = n.rings[j]!;
      return anel.length === outro.length && anel.every((p, k) => Math.abs(p[0] - outro[k]![0]) <= tol && Math.abs(p[1] - outro[k]![1]) <= tol);
    });
  });
}

/**
 * Malha municipal imediata, lida do dado congelado SÓ para a primeira pintura (mapa interativo cedo).
 * Com os limites oficiais do IBGE ela não é mais sorteada e não depende do motor JavaScript, então a
 * conciliação adiante (`montarCamadas` contra `cenario.municipios`) virou rede de segurança barata em
 * vez de caso provável. A `seed` permanece no parâmetro porque é ela que identifica o cenário parcial.
 */
export async function montarMalhaInicial(view: MapView, seed: number): Promise<ResultadoCamada> {
  // O provedor simulado só lê `municipios` desta chave; o cenário parcial não vaza além desta função.
  const municipios = montarMunicipios();
  const parcial = { seed, municipios } as unknown as CenarioServido;
  const r = await resolverCamada("municipios", parcial);
  aplicarSimbologia("municipios", r.layer);
  malhaDaCamada.set(r.layer, municipios);
  inserir(view, "municipios", r.layer);
  return r;
}

/**
 * Garante que a malha no mapa é a de `cenario.municipios`. Se a malha de primeira pintura coincide (dentro
 * da tolerância), a camada é mantida, sem piscar; se diverge (motores diferentes), é reconstruída a partir do
 * cenário, com `console.warn`.
 */
async function conciliarMalha(view: MapView, cenario: CenarioServido, previa: ResultadoCamada): Promise<ResultadoCamada> {
  const usada = malhaDaCamada.get(previa.layer);
  if (usada === undefined || malhasEquivalentes(usada, cenario.municipios)) return previa;
  console.warn("[IEA] malha de primeira pintura difere do cenário validado; substituindo a camada de municípios");
  const nova = await resolverCamada("municipios", cenario);
  aplicarSimbologia("municipios", nova.layer);
  malhaDaCamada.set(nova.layer, cenario.municipios);
  const mapa = view.map;
  if (mapa !== null && mapa !== undefined) {
    const indice = mapa.layers.indexOf(previa.layer);
    mapa.remove(previa.layer);
    mapa.add(nova.layer, indice < 0 ? undefined : indice);
  }
  return nova;
}

/**
 * Põe as camadas do cenário no mapa, na ordem de z. `previas` traz camadas já montadas (a malha inicial),
 * que são conferidas (`conciliarMalha`) mas só recriadas se divergirem.
 */
export async function montarCamadas(
  view: MapView,
  cenario: CenarioServido,
  previas?: ReadonlyMap<LayerKey, ResultadoCamada>,
  scores?: readonly (Pick<SegmentoComScore, "id"> & ScoreDetalhado)[],
): Promise<Map<LayerKey, ResultadoCamada>> {
  const resultado = new Map<LayerKey, ResultadoCamada>(previas ?? []);
  const malha = resultado.get("municipios");
  if (malha !== undefined) resultado.set("municipios", await conciliarMalha(view, cenario, malha));
  for (const chave of CAMADAS_DO_CENARIO) {
    if (resultado.has(chave)) continue;
    const r = await resolverCamada(chave, cenario);
    aplicarSimbologia(chave, r.layer);
    if (chave === "rotas") {
      await ocultarSegmentosSombra(r.layer);
      // Com o score já gravado a camada nasce simbolizada; sem ele, piscaria no cinza de "sem score" antes de a store pintá-la.
      if (scores !== undefined) await gravarScores(r.layer, scores);
    }
    inserir(view, chave, r.layer);
    resultado.set(chave, r);
  }
  return resultado;
}

/**
 * Põe a altimetria no mapa, sem nunca lançar. Com o item do Living Atlas carregado, ele entra na base (FR-014).
 * Sem ele (o caso comum, por ser conteúdo de assinatura), entra um marcador "indisponível" com o motivo, e ligá-lo
 * liga o relevo público gratuito (FR-016). O relevo em uso fica em `estadoAltimetria()` para a proveniência.
 *
 * O substituto só é adicionado ao mapa quando o usuário o liga, então a aplicação sem configuração não faz
 * nenhuma requisição por causa da altimetria.
 */
export async function montarAltimetria(mapa: EsriMap, deps?: DependenciasAltimetria): Promise<EstadoAltimetria> {
  const configurada = itemIdConfigurado(deps?.itemId) !== "";
  const r = await criarAltimetria(deps);
  let motivo = r.motivo ?? MOTIVO_INDISPONIVEL;
  let detalhe = r.detalhe ?? "";

  if (r.layer !== null) {
    const camada = r.layer;
    mapa.add(camada, indiceDeInsercao(mapa.layers.toArray().map((l) => l.id), "altimetria"));
    if (deps?.verificar === undefined) {
      // Carregar o item não prova que a vista o desenha: sem confirmação, o estado não afirma `living-atlas`.
      const estado: EstadoAltimetria = { fonte: "carregada-sem-verificar" };
      definirEstadoAltimetria(estado);
      return estado;
    }
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const expirou = new Promise<never>((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(new Error("tempo limite ao desenhar a camada")), deps.tempoLimiteMs ?? 10000);
      });
      try {
        await Promise.race([deps.verificar(camada), expirou]);
      } finally {
        clearTimeout(timer);
      }
      const estado: EstadoAltimetria = { fonte: "living-atlas" };
      definirEstadoAltimetria(estado);
      return estado;
    } catch (e) {
      // A camada carregou mas a vista não a desenha: sai do mapa e segue o caminho degradado.
      mapa.remove(camada);
      motivo = MOTIVO_INDISPONIVEL;
      detalhe = e instanceof Error ? e.message : String(e);
    }
  }

  // Sem item configurado é o caminho normal da demo: só informa. Configurado e recusado é o que merece aviso.
  const linha = `[IEA] ${motivo} (${detalhe})`;
  if (configurada) console.warn(linha);
  else console.info(linha);

  const marcador = criarMarcadorIndisponivel(motivo);
  mapa.add(marcador, 0);
  const inicial: EstadoAltimetria = { fonte: "nenhuma", motivo };
  definirEstadoAltimetria(inicial);

  let publico: ReturnType<typeof criarHillshadePublico> | undefined;
  watch(
    () => marcador.visible,
    (ligado) => {
      if (ligado) {
        publico ??= criarHillshadePublico();
        publico.opacity = marcador.opacity;
        mapa.add(publico, 0);
        marcador.title = TITULO_SUBSTITUTO;
        definirEstadoAltimetria({ fonte: "hillshade-publico", motivo });
      } else {
        if (publico !== undefined) mapa.remove(publico);
        marcador.title = TITULO_INDISPONIVEL;
        definirEstadoAltimetria(inicial);
      }
    },
    { sync: true },
  );
  // O controle de opacidade do marcador vale para o relevo público que ele liga.
  watch(
    () => marcador.opacity,
    (o) => {
      if (publico !== undefined) publico.opacity = o;
    },
    { sync: true },
  );
  return inicial;
}
