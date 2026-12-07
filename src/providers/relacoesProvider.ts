// A fonte da página Relações (D-061): a vizinhança de UM nó, a cada clique. É a analogia da expansão de vizinhos de um
// grafo de conhecimento — aqui, duas consultas a tabelas publicadas no Enterprise (arestas do nó, depois os nós delas).
//
// NUNCA LANÇA (C-21): toda falha — id inválido, nó inexistente, token expirado, servidor fora — volta como
// `{ ok: false, motivo }`, e a página a anuncia sem virar tela de erro. Um id só chega a um `where` depois de passar por
// `ID_VALIDO`: nada de aspas vindas da URL dentro de uma consulta.

import { ID_VALIDO, type ConfigRelacoes } from "../config/relacoes";
import { COLUNAS_NOS, type ArestaRelacao, type NoRelacao, type TipoAresta, type TipoNo } from "../domain/grafoRelacoes";
import type { Vizinhanca } from "../domain/vizinhanca";

export type Resultado<T> = { ok: true; valor: T } | { ok: false; motivo: string };

export interface FonteDeRelacoes {
  readonly origem: "enterprise" | "local";
  vizinhanca(id: string): Promise<Resultado<Vizinhanca>>;
}

/**
 * Teto de arestas por nó. O maior grau medido no cenário é 12.136 (Porte pequeno, com as propriedades reais do CAR, D-062;
 * era 7.584 com as sorteadas); acima do teto a vizinhança volta `truncada` e a tela diz "N de M". As arestas vêm ordenadas
 * por (origem, tipo, destino), então um teto baixo cortaria grupos inteiros.
 */
export const LIMITE_ARESTAS_POR_CONSULTA = 15_000;
const PAGINA = 2000;
const LOTE_DE_NOS = 500;
const ORDEM_DAS_ARESTAS = ["origem", "tipo", "destino"] as const;
const ORDEM_DOS_NOS = ["id"] as const;

/** `ordem`: campos de ordenação estável — sem ela, `start`/`num` podem repetir ou pular linhas entre páginas. */
export type Consultar = (url: string, where: string, inicio: number, quantos: number, ordem: readonly string[]) => Promise<{ linhas: Record<string, unknown>[]; excedeu: boolean }>;

const NUMERICOS = new Set<keyof NoRelacao>(["nPropriedades", "valorRS", "lon", "lat", "altitudeM", "nEquipamentos", "areaTotalHa", "areaProducaoHa", "extensaoKm"]);

const numero = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const texto = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

/** Campos de tabela hospedada podem voltar com outra caixa; a busca é sem diferenciar maiúsculas. */
function semCaixa(linha: Record<string, unknown>): (campo: string) => unknown {
  const m = new Map(Object.entries(linha).map(([k, v]) => [k.toLowerCase(), v]));
  return (campo) => m.get(campo.toLowerCase());
}

export function noDeLinha(linha: Record<string, unknown>): NoRelacao | null {
  const campo = semCaixa(linha);
  const id = texto(campo("id"));
  const tipo = texto(campo("tipo"));
  if (id === null || tipo === null) return null;
  const n: Record<string, unknown> = {};
  for (const c of COLUNAS_NOS) n[c] = NUMERICOS.has(c) ? numero(campo(c)) : texto(campo(c));
  n["id"] = id;
  n["tipo"] = tipo as TipoNo;
  n["rotulo"] = texto(campo("rotulo")) ?? id;
  // A tabela publicada traz as coordenadas como "leste"/"norte" (o analyze do portal descartava lon/lat).
  n["lon"] = numero(campo("lon")) ?? numero(campo("leste"));
  n["lat"] = numero(campo("lat")) ?? numero(campo("norte"));
  n["nPropriedades"] = numero(campo("nPropriedades")) ?? 0;
  n["valorRS"] = numero(campo("valorRS")) ?? 0;
  return n as unknown as NoRelacao;
}

export function arestaDeLinha(linha: Record<string, unknown>): ArestaRelacao | null {
  const campo = semCaixa(linha);
  const origem = texto(campo("origem"));
  const destino = texto(campo("destino"));
  const tipo = texto(campo("tipo"));
  if (origem === null || destino === null || tipo === null) return null;
  return { origem, destino, tipo: tipo as TipoAresta, peso: numero(campo("peso")) ?? 0 };
}

const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function consultarPadrao(url: string, where: string, inicio: number, quantos: number, ordem: readonly string[]): Promise<{ linhas: Record<string, unknown>[]; excedeu: boolean }> {
  const { executeQueryJSON } = await import("@arcgis/core/rest/query.js");
  const fs = await executeQueryJSON(url, { where, outFields: ["*"], returnGeometry: false, start: inicio, num: quantos, orderByFields: [...ordem] });
  return { linhas: fs.features.map((f) => f.attributes as Record<string, unknown>), excedeu: fs.exceededTransferLimit === true };
}

export function criarFonteEnterprise(cfg: { nosUrl: string; arestasUrl: string }, consultar: Consultar = consultarPadrao): FonteDeRelacoes {
  async function vizinhanca(id: string): Promise<Resultado<Vizinhanca>> {
    if (!ID_VALIDO.test(id)) return { ok: false, motivo: "id inválido" };
    try {
      const arestas: ArestaRelacao[] = [];
      let truncada = false;
      for (let inicio = 0; ; ) {
        const r = await consultar(cfg.arestasUrl, `origem = '${id}' OR destino = '${id}'`, inicio, PAGINA, ORDEM_DAS_ARESTAS);
        for (const l of r.linhas) {
          const a = arestaDeLinha(l);
          if (a !== null) arestas.push(a);
        }
        if (arestas.length >= LIMITE_ARESTAS_POR_CONSULTA) {
          truncada = arestas.length > LIMITE_ARESTAS_POR_CONSULTA || r.excedeu;
          arestas.length = Math.min(arestas.length, LIMITE_ARESTAS_POR_CONSULTA);
          break;
        }
        if (!r.excedeu || r.linhas.length === 0) break;
        inicio += r.linhas.length;
      }
      const ids = new Set<string>([id]);
      for (const a of arestas) ids.add(a.origem).add(a.destino);
      const validos = [...ids].filter((x) => ID_VALIDO.test(x));
      const nos = new Map<string, NoRelacao>();
      for (let i = 0; i < validos.length; i += LOTE_DE_NOS) {
        const lote = validos.slice(i, i + LOTE_DE_NOS);
        const r = await consultar(cfg.nosUrl, `id IN (${lote.map((x) => `'${x}'`).join(",")})`, 0, LOTE_DE_NOS, ORDEM_DOS_NOS);
        for (const l of r.linhas) {
          const n = noDeLinha(l);
          if (n !== null) nos.set(n.id, n);
        }
      }
      const centro = nos.get(id);
      if (centro === undefined) return { ok: false, motivo: "nó não encontrado" };
      return { ok: true, valor: { centro, arestas, nos, truncada } };
    } catch (e) {
      return { ok: false, motivo: mensagem(e) };
    }
  }
  return { origem: "enterprise", vizinhanca };
}

async function baixarPadrao(arquivo: string): Promise<string> {
  const r = await fetch(`/__relacoes/${arquivo}`);
  if (!r.ok) throw new Error(`/__relacoes/${arquivo}: HTTP ${r.status} (rode npm run gerar:relacoes)`);
  return r.text();
}

export function criarFonteLocal(baixar: (arquivo: string) => Promise<string> = baixarPadrao): FonteDeRelacoes {
  let indice: Promise<{ nos: Map<string, NoRelacao>; porNo: Map<string, ArestaRelacao[]> }> | null = null;
  const carregar = () => {
    indice ??= (async () => {
      const { csvParse } = await import("d3-dsv");
      const [textoNos, textoArestas] = await Promise.all([baixar("nos.csv"), baixar("arestas.csv")]);
      const nos = new Map<string, NoRelacao>();
      for (const l of csvParse(textoNos)) {
        const n = noDeLinha(l as Record<string, unknown>);
        if (n !== null) nos.set(n.id, n);
      }
      const porNo = new Map<string, ArestaRelacao[]>();
      const anotar = (id: string, a: ArestaRelacao) => {
        const lista = porNo.get(id);
        if (lista) lista.push(a);
        else porNo.set(id, [a]);
      };
      for (const l of csvParse(textoArestas)) {
        const a = arestaDeLinha(l as Record<string, unknown>);
        if (a === null) continue;
        anotar(a.origem, a);
        if (a.destino !== a.origem) anotar(a.destino, a);
      }
      return { nos, porNo };
    })();
    // Uma falha não fica presa no cache: o próximo clique tenta baixar de novo.
    indice.catch(() => (indice = null));
    return indice;
  };

  async function vizinhanca(id: string): Promise<Resultado<Vizinhanca>> {
    if (!ID_VALIDO.test(id)) return { ok: false, motivo: "id inválido" };
    try {
      const { nos, porNo } = await carregar();
      const centro = nos.get(id);
      if (centro === undefined) return { ok: false, motivo: "nó não encontrado" };
      const todas = porNo.get(id) ?? [];
      const arestas = todas.slice(0, LIMITE_ARESTAS_POR_CONSULTA);
      const vizinhos = new Map<string, NoRelacao>([[id, centro]]);
      for (const a of arestas) {
        for (const x of [a.origem, a.destino]) {
          const n = nos.get(x);
          if (n !== undefined) vizinhos.set(x, n);
        }
      }
      return { ok: true, valor: { centro, arestas, nos: vizinhos, truncada: todas.length > arestas.length } };
    } catch (e) {
      return { ok: false, motivo: mensagem(e) };
    }
  }
  return { origem: "local", vizinhanca };
}

export function criarFonte(cfg: ConfigRelacoes): FonteDeRelacoes | null {
  if (cfg.modo === "enterprise") return criarFonteEnterprise(cfg);
  if (cfg.modo === "local") return criarFonteLocal();
  return null;
}
