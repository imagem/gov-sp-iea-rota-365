import type { Cenario, CenarioServido } from "../domain/types";

/** Caminho, relativo à base do site, do cenário da seed padrão pré-gerado no build. */
export const CAMINHO_ARTEFATO = "data/cenario-padrao.json";

/**
 * Versão do formato do artefato. Muda quando a forma de `CenarioServido` muda; um artefato de outra
 * versão é recusado e o cenário é gerado no navegador.
 */
export const VERSAO_ARTEFATO = 3;

/**
 * Formato do arquivo: uma linha de cabeçalho JSON (`versao`, `digest` SHA-256 do corpo, `contagens`), uma
 * quebra de linha e o corpo (`CenarioServido` em JSON). O digest detecta truncamento e mistura de arquivos;
 * a aplicação também o compara com o digest do build (ver `desserializarCenario`).
 */
interface Cabecalho {
  versao: number;
  digest: string;
  contagens: { municipios: number; upas: number; segmentos: number; nos: number };
}

/**
 * As UPAs viajam em COLUNAS (um array por campo), sem perda: com ~15 mil registros de 25 campos, repetir as chaves em cada
 * objeto custava ~4 MB do teto bruto de D-018. `tempoSedeMin` infinito (UPA inalcançável) vira `null` e volta em
 * `colunasParaUpas`; qualquer outro valor não finito lança, como no resto do artefato.
 */
interface UpasEmColunas {
  colunas: Record<string, unknown[]>;
}

function upasParaColunas(upas: CenarioServido["upas"]): UpasEmColunas {
  const chaves = Object.keys(upas[0] ?? {});
  const colunas: Record<string, unknown[]> = Object.fromEntries(chaves.map((k) => [k, []]));
  for (const u of upas) {
    const registro = u as unknown as Record<string, unknown>;
    if (Object.keys(registro).length !== chaves.length) throw new Error(`UPA ${u.id} com campos diferentes das demais: o artefato em colunas exige o mesmo conjunto`);
    for (const k of chaves) {
      const v = registro[k];
      if (typeof v === "number" && !Number.isFinite(v)) {
        if (v === Infinity && k === "tempoSedeMin") {
          colunas[k]!.push(null);
          continue;
        }
        throw new Error(`valor não finito (${String(v)}) em "${k}" da UPA ${u.id}: o artefato não o representaria`);
      }
      colunas[k]!.push(v);
    }
  }
  return { colunas };
}

function colunasParaUpas({ colunas }: UpasEmColunas): CenarioServido["upas"] {
  const chaves = Object.keys(colunas);
  const n = colunas[chaves[0] ?? ""]?.length ?? 0;
  const upas: Record<string, unknown>[] = [];
  for (let i = 0; i < n; i++) {
    const u: Record<string, unknown> = {};
    for (const k of chaves) u[k] = colunas[k]![i];
    upas.push(u);
  }
  return upas as unknown as CenarioServido["upas"];
}

/** `undefined` quando `crypto.subtle` não existe (só há em contexto seguro: HTTPS ou localhost). */
async function sha256Hex(texto: string): Promise<string | undefined> {
  const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (subtle === undefined) return undefined;
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Serializa o cenário para o artefato de build. `campoRelevo` é omitido: são funções, e a altitude e a
 * declividade que o resto do app lê já estão gravadas em cada UPA. JSON não representa `Infinity`: só
 * `tempoSedeMin` (UPA inalcançável) pode tê-lo, e vira `null`, restaurado em `desserializarCenario`.
 * Qualquer outro valor não finito (`NaN`, `-Infinity`, `Infinity` em outro campo) LANÇA: falhar no build é
 * melhor que um `null` silencioso chegando à tela. Os doubles fazem a ida e volta sem perda.
 */
export async function serializarCenario(c: Cenario | CenarioServido): Promise<string> {
  const { seed, municipios, upas, segmentos, nos, geradoEm } = c;
  const cenario = { seed, municipios, upas: upasParaColunas(upas), segmentos, nos, geradoEm };
  const corpo = JSON.stringify(cenario, function (this: unknown, chave: string, v: unknown) {
    if (typeof v === "number" && !Number.isFinite(v)) {
      if (v === Infinity && chave === "tempoSedeMin") return null;
      throw new Error(`valor não finito (${String(v)}) em "${chave}": o artefato não o representaria`);
    }
    return v;
  });
  const digest = await sha256Hex(corpo);
  if (digest === undefined) throw new Error("crypto.subtle indisponível: o artefato não pode ser gerado sem digest");
  const cab: Cabecalho = {
    versao: VERSAO_ARTEFATO,
    digest,
    contagens: { municipios: municipios.length, upas: upas.length, segmentos: segmentos.length, nos: nos.length },
  };
  return `${JSON.stringify(cab)}\n${corpo}`;
}

/** Digest (SHA-256 do corpo) de um artefato serializado; é o identificador de versão usado no build. */
export const digestDoArtefato = (texto: string): string => (JSON.parse(texto.slice(0, texto.indexOf("\n"))) as Cabecalho).digest;

/** Como o artefato foi verificado: `completa` inclui o hash do corpo; `sem-hash-de-corpo` quando não há `crypto.subtle`. */
export type ModoVerificacao = "completa" | "sem-hash-de-corpo";

/**
 * Inverso de `serializarCenario`. Lança se o formato ou as contagens não conferem, ou se `digestEsperado` (o
 * do build que gerou esta aplicação; vazio = não verificar) difere do digest do cabeçalho: um artefato de um
 * deploy anterior servido do cache HTTP contra código novo é recusado em vez de exibido.
 * O hash do corpo (defesa contra corrupção em trânsito) só roda com `crypto.subtle`, que exige contexto
 * seguro; sem ele NÃO se lança: digest do cabeçalho e contagens (as defesas contra artefato velho e truncado)
 * continuam valendo, e o modo fica registrado no retorno.
 */
export async function desserializarCenario(
  texto: string,
  digestEsperado = "",
): Promise<{ cenario: CenarioServido; verificacao: ModoVerificacao }> {
  const corte = texto.indexOf("\n");
  if (corte < 0) throw new Error("artefato do cenário sem cabeçalho");
  const cab = JSON.parse(texto.slice(0, corte)) as Partial<Cabecalho> | null;
  if (cab === null || cab.versao !== VERSAO_ARTEFATO || typeof cab.digest !== "string" || cab.contagens === undefined) {
    throw new Error("artefato do cenário em formato desconhecido");
  }
  if (digestEsperado !== "" && cab.digest !== digestEsperado) {
    throw new Error("artefato do cenário de outra versão do build (cache antigo?)");
  }
  const corpo = texto.slice(corte + 1);
  const hash = await sha256Hex(corpo);
  if (hash !== undefined && hash !== cab.digest) throw new Error("digest do artefato do cenário não confere (truncado?)");
  const bruto = JSON.parse(corpo) as Omit<CenarioServido, "upas"> & { upas: UpasEmColunas };
  const c: CenarioServido = { ...bruto, upas: colunasParaUpas(bruto.upas) };
  const k = cab.contagens;
  if (
    c.municipios?.length !== k.municipios ||
    c.upas?.length !== k.upas ||
    c.segmentos?.length !== k.segmentos ||
    c.nos?.length !== k.nos
  ) {
    throw new Error("contagens do artefato do cenário não conferem");
  }
  for (const u of c.upas) {
    if ((u.tempoSedeMin as number | null) === null) u.tempoSedeMin = Number.POSITIVE_INFINITY;
  }
  return { cenario: c, verificacao: hash === undefined ? "sem-hash-de-corpo" : "completa" };
}
