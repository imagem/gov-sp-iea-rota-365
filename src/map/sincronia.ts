// Sincronia mapa <-> store (FR-024, FR-045).
//
//   pesos  -> `score` e `classe` regravados nas feições de rotas; o renderer de prioridade re-simboliza (FR-024).
//   filtros -> `featureEffect` no layerView: o que a lista exclui fica esmaecido no mapa, sem sumir (FR-045).
//   mapa   -> com "seguir mapa", a janela visível vira `store.janelaMapa` e restringe a lista (FR-045).
//
// A lista de ids do efeito vem de `filtrarSegmentos`, a mesma função que produz a lista: mapa e lista não
// podem divergir por dialetos diferentes de filtro (SQL do mapa x predicados da lista).

import { watch, whenOnce } from "@arcgis/core/core/reactiveUtils.js";
import Extent from "@arcgis/core/geometry/Extent.js";
import { webMercatorToGeographic } from "@arcgis/core/geometry/support/webMercatorUtils.js";
import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { ehCopiaParalela } from "../domain/scoring";
import type { ScoreDetalhado, SegmentoComScore } from "../domain/types";
import { filtrarSegmentos, segmentosPontuados } from "../state/selectors";
import { assinar, atualizar, store, type Estado, type Janela } from "../state/store";

/** O que sobra do que o filtro exclui: esmaecido e sem cor, mas ainda visível como contexto. */
export const EFEITO_EXCLUIDAS = "opacity(20%) grayscale(80%)";

const aspas = (s: string): string => s.replace(/'/g, "''");
const listaSql = (ids: readonly string[]): string => ids.map((i) => `'${aspas(i)}'`).join(", ");

// --- Escrita dos scores na camada ----------------------------------------------------------------------

const oidPorId = new WeakMap<FeatureLayer, Promise<Map<string, number>>>();
const ultimoGravado = new WeakMap<FeatureLayer, Map<string, string>>();

/** `id` do segmento -> OBJECTID da feição, lido uma vez da própria camada (serve a origens externas também). */
function lerObjectIds(camada: FeatureLayer): Promise<Map<string, number>> {
  let p = oidPorId.get(camada);
  if (p === undefined) {
    p = (async () => {
      await camada.load();
      const campo = camada.objectIdField;
      const r = await camada.queryFeatures({ where: "1=1", outFields: [campo, "id"], returnGeometry: false });
      return new Map(r.features.map((f) => [String(f.attributes.id), Number(f.attributes[campo])] as const));
    })();
    oidPorId.set(camada, p);
    p.catch(() => oidPorId.delete(camada)); // falha de leitura não fica em cache
  }
  return p;
}

/**
 * Grava `score` e `classe` nas feições de `camada`. Só envia o que mudou desde a última gravação: mexer um peso
 * de 1 ponto move poucos segmentos de faixa, e a edição custa por feição enviada. Devolve quantas feições editou.
 */
export async function gravarScores(camada: FeatureLayer, scores: readonly (Pick<SegmentoComScore, "id"> & ScoreDetalhado)[]): Promise<number> {
  const oids = await lerObjectIds(camada);
  const campo = camada.objectIdField;
  let anterior = ultimoGravado.get(camada);
  if (anterior === undefined) {
    anterior = new Map();
    ultimoGravado.set(camada, anterior);
  }
  const edicoes: { attributes: Record<string, unknown> }[] = [];
  const chaves: [string, string][] = [];
  for (const s of scores) {
    const oid = oids.get(s.id);
    if (oid === undefined) continue;
    const chave = `${s.score}|${s.classe}`;
    if (anterior.get(s.id) === chave) continue;
    edicoes.push({ attributes: { [campo]: oid, score: s.score, classe: s.classe } });
    chaves.push([s.id, chave]);
  }
  if (edicoes.length === 0) return 0;
  const r = await camada.applyEdits({ updateFeatures: edicoes as never });
  const falhas = r.updateFeatureResults.filter((x) => x.error != null);
  if (falhas.length > 0) console.warn(`[IEA] ${falhas.length} feições recusaram a gravação do score`, falhas[0]?.error);
  const recusadas = new Set(r.updateFeatureResults.flatMap((x, i) => (x.error != null ? [i] : [])));
  chaves.forEach(([id, chave], i) => {
    if (!recusadas.has(i)) anterior.set(id, chave);
  });
  return edicoes.length - falhas.length;
}

// --- Filtros -> featureEffect --------------------------------------------------------------------------

/**
 * Cláusula `where` do efeito de filtro, ou `null` se o filtro não exclui nada. Lista os ids do menor dos dois
 * lados (visíveis ou excluídos). Só vias físicas contam: as cópias paralelas nem são desenhadas.
 */
export function whereDosFiltros(estado: Pick<Estado, "filtros" | "contexto">, pontuados: readonly SegmentoComScore[]): string | null {
  const { filtros, contexto } = estado;
  if (Object.keys(filtros).length === 0) return null;
  const vias = contexto === null ? pontuados : pontuados.filter((s) => !ehCopiaParalela(s, contexto));
  const passam = new Set(filtrarSegmentos(pontuados, filtros, contexto, null).map((s) => s.id));
  if (passam.size === vias.length) return null;
  if (passam.size === 0) return "1=0";
  if (passam.size <= vias.length - passam.size) return `id IN (${listaSql([...passam])})`;
  return `id NOT IN (${listaSql(vias.filter((s) => !passam.has(s.id)).map((s) => s.id))})`;
}

/** Janela geográfica [xmin, ymin, xmax, ymax] de uma extent (converte Web Mercator). */
export function janelaDaExtent(extent: Extent): Janela | null {
  const g = extent.spatialReference?.isWebMercator ? (webMercatorToGeographic(extent) as Extent) : extent;
  const { xmin, ymin, xmax, ymax } = g;
  return [xmin, ymin, xmax, ymax].every(Number.isFinite) ? [xmin, ymin, xmax, ymax] : null;
}

/** Resolve depois da próxima pintura; com a aba em segundo plano (sem quadros) cede após 250 ms. */
const proximoQuadro = (): Promise<void> =>
  new Promise((ok) => {
    const teto = setTimeout(ok, 250);
    requestAnimationFrame(() => {
      clearTimeout(teto);
      ok();
    });
  });

// --- Movimentos da própria aplicação ------------------------------------------------------------------

/** Depois do fim de um `goTo` da aplicação, o watch de `stationary` ainda dispara; esta folga o cobre. */
export const GRACA_MOVIMENTO_MS = 300;
let movimentosDaAplicacao = 0;

/** Cada ligação da sincronia se registra: `aoFim` guarda a janela em que o movimento terminou; `aoLiberar` confere se o usuário mexeu na folga. */
interface OuvinteDeMovimento {
  aoFim(): void;
  aoLiberar(): void;
}
const ouvintes = new Set<OuvinteDeMovimento>();

/**
 * Executa um movimento de câmera pedido pela aplicação (centralizar uma linha, destacar uma UPA). Com "seguir mapa"
 * ligado, a janela resultante NÃO refiltra a lista: senão clicar numa linha moveria o mapa, mudaria a janela e a linha
 * clicada sairia do lugar sob o dedo. Só o que o usuário arrasta ou amplia restringe a lista.
 *
 * A folga suprime a sincronização, e nada a reexecuta sozinho: por isso, ao terminar a folga, cada ligação compara a
 * janela atual com a do fim do movimento. Se o usuário arrastou dentro da folga (ou interrompeu o `goTo` arrastando),
 * a janela difere e a lista é sincronizada: ela não pode ficar descrevendo uma área que já não é a da tela.
 */
export async function comMovimentoProgramatico<T>(mover: () => Promise<T>): Promise<T> {
  movimentosDaAplicacao++;
  try {
    return await mover();
  } finally {
    for (const o of ouvintes) o.aoFim();
    setTimeout(() => {
      movimentosDaAplicacao--;
      if (movimentosDaAplicacao === 0) for (const o of [...ouvintes]) o.aoLiberar();
    }, GRACA_MOVIMENTO_MS);
  }
}

// --- Ligação -------------------------------------------------------------------------------------------

export interface Sincronia {
  /** Resolve quando a última mudança de pesos já foi gravada na camada E a vista terminou de redesenhar. */
  aguardarAtualizacao(): Promise<void>;
  /** Lê a janela da vista para a store se "seguir mapa" está ligado e o movimento não foi da aplicação (exposto para teste). */
  sincronizarJanela(): void;
  remove(): void;
}

/** Liga a store à camada de rotas de `view`. Devolve `remove()` e `aguardarAtualizacao()` (para medir FR-024). */
export function ligarSincronia(view: MapView, camada: FeatureLayer): Sincronia {
  let gravando: Promise<void> = Promise.resolve();
  let pendente = false;
  let rodando = false;

  const gravar = async (): Promise<void> => {
    // Coalesce: se o usuário arrasta mais depressa que a gravação, só o último conjunto de pesos importa.
    if (rodando) {
      pendente = true;
      return gravando;
    }
    rodando = true;
    gravando = (async () => {
      try {
        do {
          pendente = false;
          await gravarScores(camada, segmentosPontuados());
        } while (pendente);
      } catch (e) {
        console.warn("[IEA] falha ao gravar os scores na camada de rotas", e);
      } finally {
        rodando = false;
      }
    })();
    return gravando;
  };

  const aguardarAtualizacao = async (): Promise<void> => {
    await gravando;
    const lv = await view.whenLayerView(camada);
    // `updating` sobe depois da edição e desce quando os quadros novos estão prontos.
    await new Promise<void>((ok) => setTimeout(ok, 0));
    if (lv.updating) await whenOnce(() => !lv.updating);
  };

  let whereAplicado: string | null | undefined; // `undefined` = nunca aplicado
  const aplicarEfeito = async (): Promise<void> => {
    const lv = await view.whenLayerView(camada);
    const where = whereDosFiltros(store, segmentosPontuados());
    if (where === whereAplicado) return; // mesmo where: reatribuir só repintaria a camada à toa
    whereAplicado = where;
    lv.featureEffect = where === null ? null : { filter: { where }, excludedEffect: EFEITO_EXCLUIDAS };
  };

  const sincronizarJanela = (): void => {
    if (!store.seguirMapa || !view.stationary || movimentosDaAplicacao > 0) return;
    const j = janelaDaExtent(view.extent);
    if (j !== null) atualizar({ janelaMapa: j });
  };

  let janelaNoFimDoMovimento: Janela | null = null;
  const ouvinte: OuvinteDeMovimento = {
    aoFim: () => {
      janelaNoFimDoMovimento = janelaDaExtent(view.extent);
    },
    aoLiberar: () => {
      const agora = janelaDaExtent(view.extent);
      const mesma = agora !== null && janelaNoFimDoMovimento !== null && agora.every((v, i) => v === janelaNoFimDoMovimento![i]);
      // Igual à do fim do movimento: foi só a aplicação, a lista fica como está. Diferente: o usuário mexeu na folga.
      if (!mesma) sincronizarJanela();
    },
  };
  ouvintes.add(ouvinte);

  let pesosAnt = store.pesos;
  let segmentosAnt = store.segmentos;
  let filtrosAnt = store.filtros;
  let seguirAnt = store.seguirMapa;
  const cancelarStore = assinar((e) => {
    const pontuacaoMudou = e.pesos !== pesosAnt || e.segmentos !== segmentosAnt;
    // O `where` só depende do score quando há filtro de classe: sem refazer o efeito, o mapa esmaeceria as Críticas
    // antigas enquanto a lista mostra as novas.
    const filtroMudou = e.filtros !== filtrosAnt || e.segmentos !== segmentosAnt || (pontuacaoMudou && e.filtros.classes !== undefined);
    const seguirMudou = e.seguirMapa !== seguirAnt;
    pesosAnt = e.pesos;
    segmentosAnt = e.segmentos;
    filtrosAnt = e.filtros;
    seguirAnt = e.seguirMapa;
    if (pontuacaoMudou) {
      // FR-024: do estado novo até a vista redesenhada. Lido no console como `performance.getEntriesByName("iea:recalculo-mapa")`.
      const inicio = performance.now();
      void gravar()
        .then(aguardarAtualizacao)
        .then(proximoQuadro)
        .then(() => performance.measure("iea:recalculo-mapa", { start: inicio, end: performance.now() }))
        .catch((err: unknown) => console.warn("[IEA] não foi possível medir o recálculo do mapa", err));
    }
    if (filtroMudou) void aplicarEfeito().catch((err: unknown) => console.warn("[IEA] falha ao aplicar o filtro no mapa", err));
    if (seguirMudou) sincronizarJanela();
  });
  const cancelarExtent = watch(
    () => view.stationary,
    (parado) => {
      if (parado) sincronizarJanela();
    },
  );

  if (store.contexto !== null) void gravar();

  return {
    aguardarAtualizacao,
    sincronizarJanela,
    remove: () => {
      ouvintes.delete(ouvinte);
      cancelarStore();
      cancelarExtent.remove();
    },
  };
}
