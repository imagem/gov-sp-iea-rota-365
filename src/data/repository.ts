import { SEED_PADRAO } from "../config/app.config";
import type { Cenario, CenarioServido } from "../domain/types";
import { CAMINHO_ARTEFATO, desserializarCenario, type ModoVerificacao } from "./artefato";
import { prepararBase } from "./geo/base";
import { gerarCenario } from "./scenario";

const geradosNoNavegador = new Map<number, Cenario>();
/** Digest do artefato gerado neste build; o plugin do Vite substitui o marcador. Vazio fora do build (testes). */
const ID_BRUTO: string = "__IEA_ARTEFATO_ID__";
const ID_DO_BUILD: string = ID_BRUTO.startsWith("__") ? "" : ID_BRUTO;

/**
 * Este build injetou o digest do artefato? Sem ele a conferência contra a versão do build é PULADA, mas o modo de
 * verificação continua `completa` (o hash do corpo não depende do digest do build). A proveniência precisa dos dois.
 */
export const BUILD_COM_DIGEST: boolean = ID_DO_BUILD !== "";

const cache = new Map<number, CenarioServido>();
const origens = new Map<number, OrigemCenario>();
const verificacoes = new Map<number, ModoVerificacao>();
let atual: CenarioServido | undefined;

/**
 * Gera o cenário da seed uma única vez; chamadas seguintes com a mesma seed devolvem o mesmo objeto.
 *
 * SÍNCRONA, e por isso exige `await prepararBase()` ANTES: o cenário corre sobre as bases congeladas
 * (viária do OSM e relevo do Copernicus), que chegam por `import()` dinâmico. Sem elas os acessores
 * lançam, em vez de recair em dado vazio. Os dois caminhos de produção já o fazem:
 * `carregarCenarioParaTela` abaixo, no navegador, e `build/gerarArtefato.mjs` no build do Vite.
 */
export function carregarCenario(seed: number): Cenario {
  let c = geradosNoNavegador.get(seed);
  if (c === undefined) {
    c = gerarCenario(seed);
    geradosNoNavegador.set(seed, c);
    if (!cache.has(seed)) cache.set(seed, c);
  }
  atual = c;
  return c;
}

/** Origem do cenário entregue ao app; alimenta a ficha de proveniência. */
export type OrigemCenario = "artefato-de-build" | "gerado-no-navegador";

export interface CenarioCarregado {
  cenario: CenarioServido;
  origem: OrigemCenario;
  /** Só para o artefato: modo em que foi verificado (o painel de proveniência pode declará-lo). */
  verificacao?: ModoVerificacao;
}

/**
 * Carrega o cenário para a tela. A seed padrão vem do artefato gerado no build (mesmos números que a suíte
 * valida no Node, e sem os segundos de CPU da geração no laço principal); qualquer outra seed, ou falha ao
 * buscar o artefato, cai para a geração no navegador, que depende do motor JavaScript e pode diferir em
 * ~0,2% (funções transcendentais não são idênticas entre motores). Requisição same-origin e estática (C-3).
 */
export async function carregarCenarioParaTela(
  seed: number,
  buscar: typeof fetch = (...a) => fetch(...a),
  base: string = import.meta.env.BASE_URL,
  idDoBuild: string = ID_DO_BUILD,
): Promise<CenarioCarregado> {
  const memo = cache.get(seed);
  if (memo !== undefined) {
    atual = memo;
    const verificacao = verificacoes.get(seed);
    return { cenario: memo, origem: origens.get(seed) ?? "gerado-no-navegador", ...(verificacao === undefined ? {} : { verificacao }) };
  }
  if (seed === SEED_PADRAO) {
    try {
      if (idDoBuild === "") {
        console.warn("[IEA] artefato do cenário SEM verificação de build (digest não injetado); artefato velho não seria detectado");
      }
      const sufixo = idDoBuild === "" ? "" : `?v=${idDoBuild}`;
      const resp = await buscar(`${base}${CAMINHO_ARTEFATO}${sufixo}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const { cenario: c, verificacao } = await desserializarCenario(await resp.text(), idDoBuild);
      if (c.seed !== seed) throw new Error(`artefato da seed ${c.seed}, esperada ${seed}`);
      cache.set(seed, c);
      origens.set(seed, "artefato-de-build");
      atual = c;
      verificacoes.set(seed, verificacao);
      return { cenario: c, origem: "artefato-de-build", verificacao };
    } catch (e) {
      console.warn("[IEA] artefato do cenário indisponível; gerando no navegador", e);
    }
  }
  // Só aqui, fora do caminho do artefato, as bases congeladas (~11 MB) são baixadas (R-14).
  await prepararBase();
  return { cenario: carregarCenario(seed), origem: "gerado-no-navegador" };
}

/**
 * Último cenário carregado, SÓ LEITURA. Antes de o boot carregar o cenário (`carregarCenarioParaTela`) isto LANÇA, em
 * vez de gerá-lo em silêncio: gerar no navegador leva segundos, congela a tela e, pior, produz um cenário que pode
 * diferir do artefato validado (R-PREGEN). Um painel que precise das UPAs antes disso tem um defeito de ordem de boot.
 * Quem de fato precisa gerar sob demanda chama `carregarCenario(seed)`, cujo nome diz o que faz.
 */
export function cenarioAtual(): CenarioServido {
  if (atual === undefined) {
    throw new Error("O cenário ainda não foi carregado: ele precisa ser carregado no boot (carregarCenarioParaTela) antes de qualquer painel lê-lo.");
  }
  return atual;
}
