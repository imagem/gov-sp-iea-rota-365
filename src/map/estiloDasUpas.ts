// O estilo da camada de limites das propriedades (`upas`): por qual atributo ela é colorida e a partir de que escala aparece.
//
// COR: a escolha da pessoa mora em `store.upasColorirPor` e a rampa segue o tema do mapa base (ver `faixasDasUpas`).
// ESCALA: a camada só desenhava ao aproximar de 1:100.000 (`ESCALA_DE_TROCA`), porque de longe cada imóvel é um ponto
// e a mancha respondia melhor. Nas páginas em que as propriedades SÃO o assunto (Relações e Interdição) ela aparece
// desde a visão regional: o contorno fino mantém visível mesmo o imóvel que, nessa escala, tem menos de um pixel.

import type FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import type MapView from "@arcgis/core/views/MapView.js";
import { ATRIBUTOS_DAS_UPAS, faixasDasUpas, type AtributoDasUpas } from "../config/theme";
import { assinar, store, type PaginaId } from "../state/store";
import { aoSincronizarTema, temaEfetivo, type TemaEfetivo } from "../ui/common/Tema";

/** Quase a regional inteira: com o mapa aberto na regional, os imóveis já aparecem. */
export const ESCALA_AMPLA_DAS_UPAS = 1_500_000;
export const PAGINAS_DAS_PROPRIEDADES: readonly PaginaId[] = ["relacoes", "interdicao"];

/** Teto da última faixa numérica, pelo mesmo motivo de `TETO_VALOR_UPA`: um float seguro para o shader. */
const TETO = 1_000_000_000;
const SEM_DADO = { type: "simple-fill", color: [158, 158, 158, 0.3], outline: { color: [97, 97, 97, 0.6], width: 0.5 } } as const;

/** O renderer dos limites para o atributo e o tema. Puro: o teste confere as faixas sem subir o SDK. */
export function rendererDasUpas(atributo: AtributoDasUpas, tema: TemaEfetivo): Record<string, unknown> {
  const campo = ATRIBUTOS_DAS_UPAS.find((a) => a.id === atributo)?.campo ?? "classeFundiaria";
  const faixas = faixasDasUpas(atributo, tema);
  const simbolo = (f: (typeof faixas)[number]) => ({ type: "simple-fill" as const, color: f.cor, outline: { color: f.contorno, width: 0.75 } });
  if (atributo === "classe" || atributo === "porte") {
    return {
      type: "unique-value",
      field: campo,
      uniqueValueInfos: faixas.map((f) => ({ value: f.valor ?? "", label: f.rotulo, symbol: simbolo(f) })),
      defaultLabel: atributo === "classe" ? "Sem classe fundiária informada" : "Sem porte calculado",
      defaultSymbol: SEM_DADO,
    };
  }
  return {
    type: "class-breaks",
    field: campo,
    classBreakInfos: faixas.map((f, i) => {
      const seguinte = faixas[i + 1]?.min;
      return { minValue: f.min ?? 0, maxValue: seguinte === undefined ? TETO : seguinte - 1e-6, label: f.rotulo, symbol: simbolo(f) };
    }),
    defaultLabel: "Sem valor informado",
    defaultSymbol: SEM_DADO,
  };
}

/** A escala mínima da camada na página `pagina`: ampla onde as propriedades são o assunto, a de troca nas demais. */
export const escalaDasUpas = (pagina: PaginaId | null, escalaBase: number): number =>
  pagina !== null && PAGINAS_DAS_PROPRIEDADES.includes(pagina) ? ESCALA_AMPLA_DAS_UPAS : escalaBase;

type RendererEscrita = NonNullable<ConstructorParameters<typeof FeatureLayer>[0]>["renderer"];

/**
 * Mantém o renderer e a escala dos limites iguais à escolha da pessoa, à página aberta e ao tema.
 * `escalaBase` é `ESCALA_DE_TROCA`, passada por quem a conhece (este módulo é importado por `layers/index.ts`).
 */
export function ligarEstiloDasUpas(view: MapView, escalaBase: number): () => void {
  let visto = "";
  const aplicar = (): void => {
    const layer = view.map?.findLayerById("upas") as FeatureLayer | undefined | null;
    if (layer === undefined || layer === null) return;
    const tema = temaEfetivo(store.tema);
    const chave = `${store.upasColorirPor}|${tema}|${store.pagina ?? ""}`;
    if (chave === visto) return;
    visto = chave;
    layer.renderer = rendererDasUpas(store.upasColorirPor, tema) as unknown as RendererEscrita;
    const escala = escalaDasUpas(store.pagina, escalaBase);
    layer.minScale = escala;
    // A mancha em geohash espelha a escala: onde os limites já aparecem, ela não pode estar por cima.
    const mancha = view.map?.findLayerById("lupa") as FeatureLayer | undefined | null;
    if (mancha !== undefined && mancha !== null) mancha.maxScale = escala;
  };
  aplicar();
  const cancelarStore = assinar(aplicar);
  const cancelarTema = aoSincronizarTema(aplicar);
  return () => {
    cancelarStore();
    cancelarTema();
  };
}

/** `campo IN ('a', 'b')`; vazio vira uma cláusula que nada seleciona. Aspas simples escapadas. */
export function clausulaPorIds(campo: string, ids: readonly string[]): string {
  if (ids.length === 0) return "1=0";
  return `${campo} IN (${ids.map((id) => `'${id.replaceAll("'", "''")}'`).join(",")})`;
}

const EFEITO_DE_DENTRO = "brightness(1.3) saturate(1.4)";
const EFEITO_DE_FORA = "grayscale(90%) opacity(22%)";

/** Realça `ids` na camada `idCamada` e esmaece o resto; `null` desfaz. Nunca lança: sem a camada, não há o que realçar. */
export async function realcarNaCamada(view: MapView, idCamada: string, ids: readonly string[] | null): Promise<void> {
  const layer = view.map?.findLayerById(idCamada) as FeatureLayer | undefined | null;
  if (layer === undefined || layer === null) return;
  try {
    const lv = await view.whenLayerView(layer);
    lv.featureEffect = ids === null ? null : { filter: { where: clausulaPorIds("id", ids) }, includedEffect: EFEITO_DE_DENTRO, excludedEffect: EFEITO_DE_FORA };
  } catch {
    // camada sem LayerView (ainda carregando ou recusada): o realce é só ênfase, a leitura segue pelo painel
  }
}
