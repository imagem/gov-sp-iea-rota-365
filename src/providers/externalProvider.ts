// Origem externa: portal item (32 hex) ou URL http(s) de feature service (FR-127).
// Qualquer falha de carga ou de contrato devolve um motivo, nunca lança: quem decide degradar é o resolver.

import FeatureLayer from "@arcgis/core/layers/FeatureLayer.js";
import { MAPEAMENTO_CAMPOS, tiposIncompativeis, traduzirCampos, validarCampos, validarMapeamento } from "./fieldMap";
import { GEOMETRIA_POR_CAMADA, type LayerKey } from "./types";

export type OrigemExterna = { tipo: "item"; itemId: string } | { tipo: "url"; url: string };

export interface DependenciasExterna {
  /** Construtor da camada externa; o padrão usa o SDK. Injetável para testar sem rede. */
  criar?: (origem: OrigemExterna) => FeatureLayer;
  tempoLimiteMs?: number;
  /** Mapa de campos; o padrão é `MAPEAMENTO_CAMPOS`. Injetável para testar a recusa de mapa não vazio. */
  mapeamento?: Record<LayerKey, Record<string, string>>;
}

const TEMPO_LIMITE_PADRAO_MS = 15000;
const ITEM_ID = /^[0-9a-f]{32}$/i;

export function classificarOrigem(valor: string): OrigemExterna | null {
  const v = valor.trim();
  if (ITEM_ID.test(v)) return { tipo: "item", itemId: v };
  try {
    const u = new URL(v);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.hostname !== "") return { tipo: "url", url: v };
  } catch {
    // não é URL
  }
  return null;
}

function criarPadrao(origem: OrigemExterna): FeatureLayer {
  if (origem.tipo === "url") return new FeatureLayer({ url: origem.url });
  const portalUrl = (import.meta.env.VITE_PORTAL_URL as string | undefined)?.trim();
  return new FeatureLayer({
    portalItem: portalUrl ? { id: origem.itemId, portal: { url: portalUrl } } : { id: origem.itemId },
  });
}

const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function carregarCamadaExterna(
  key: LayerKey,
  valor: string,
  deps: DependenciasExterna = {},
): Promise<{ layer: FeatureLayer } | { motivo: string }> {
  const origem = classificarOrigem(valor);
  if (origem === null) return { motivo: "valor não é um itemId (32 hexadecimais) nem uma URL http(s)" };

  const mapa = (deps.mapeamento ?? MAPEAMENTO_CAMPOS)[key];
  const problemaMapa = validarMapeamento(mapa);
  if (problemaMapa !== null) return { motivo: problemaMapa };
  // Falha fechada: sem o adaptador FR-131 os atributos externos não chegam com nomes de domínio.
  if (Object.keys(mapa).length > 0) {
    return { motivo: "mapeamento de campos configurado, mas o adaptador de campos externos ainda não está implementado" };
  }

  const limite = deps.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const layer = (deps.criar ?? criarPadrao)(origem);
    const expirou = new Promise<never>((_, rejeitar) => {
      timer = setTimeout(() => rejeitar(new Error(`tempo limite de ${limite} ms excedido ao carregar`)), limite);
    });
    await Promise.race([layer.load(), expirou]);

    const esperada = GEOMETRIA_POR_CAMADA[key];
    if (layer.geometryType !== esperada) {
      return { motivo: `geometria ${String(layer.geometryType)} em vez de ${esperada}` };
    }
    const nomes = traduzirCampos(
      layer.fields.map((f) => f.name),
      mapa,
    );
    const { ok, faltando } = validarCampos(key, nomes);
    if (!ok) return { motivo: `campos obrigatórios ausentes: ${faltando.join(", ")}` };
    const ruins = tiposIncompativeis(
      key,
      layer.fields.map((f, i) => ({ nome: nomes[i]!, tipo: f.type })),
    );
    if (ruins.length > 0) return { motivo: `campos com tipo incompatível: ${ruins.join(", ")}` };
    // Mesma identificação do mock, para buscas por id a jusante.
    layer.id = key;
    layer.title = key;
    return { layer };
  } catch (e) {
    return { motivo: mensagem(e) };
  } finally {
    clearTimeout(timer);
  }
}
