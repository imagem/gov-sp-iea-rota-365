// A série histórica REAL do IBGE, congelada (V-007). Este módulo existe para que o resto da aplicação
// nunca precise saber o formato do SIDRA, e para que o dado chegue à tela com a PROCEDÊNCIA grudada
// nele: fonte, consulta, data do congelamento, unidade e ano-base do deflator viajam juntos.
//
// POR QUE HÁ DUAS SÉRIES, E POR QUE A QUE VAI AO GRÁFICO É A CONSTANTE. O SIDRA publica valor em reais
// CORRENTES. Em vinte anos de reais correntes, boa parte do que a linha sobe é inflação — uma sala de
// situação leria "a produção multiplicou por 7,4" quando, em reais de 2025, ela multiplicou por 2,6.
// As duas estão no arquivo porque a corrente é o número oficial, citável; mas quem desenha a linha do
// tempo recebe a constante, e `rotuloDaSerie()` obriga a figura a dizer qual das duas está mostrando.
//
// Nada aqui é dado de cliente nem de parceiro: é estatística pública do IBGE, com licença declarada.
// O arquivo é gerado à mão por `scripts/base/baixarSidra.mjs`; a aplicação nunca vai à rede (C-3).

import bruto from "./serie-valor-producao.json";

export interface PontoDaSerie {
  readonly ano: number;
  /** Em MIL reais — a unidade do SIDRA, declarada em `SERIE_SIDRA.unidade`. Não a converta em silêncio. */
  readonly valorMilRS: number;
}

export interface MunicipioNaSerie {
  readonly codIbge: string;
  readonly nome: string;
  readonly corrente: readonly PontoDaSerie[];
}

export interface SerieSidra {
  readonly fonte: string;
  readonly fonteDeflator: string;
  readonly licenca: string;
  readonly consultaPam: string;
  readonly consultaIpca: string;
  /** Data em que o recorte foi congelado, em ISO. É o "datada" de V-007. */
  readonly baixadoEm: string;
  readonly recorte: string;
  readonly unidade: string;
  readonly anoBaseDeflator: number;
  readonly observacao: string;
  readonly anos: readonly number[];
  readonly regional: {
    readonly corrente: readonly PontoDaSerie[];
    readonly constante: readonly PontoDaSerie[];
  };
  readonly porMunicipio: readonly MunicipioNaSerie[];
}

export const SERIE_SIDRA: SerieSidra = bruto as SerieSidra;

/** A série comparável ao longo do tempo: reais constantes do ano-base. É a que vai ao gráfico. */
export const serieRegionalConstante = (): readonly PontoDaSerie[] => SERIE_SIDRA.regional.constante;

/** A série como o IBGE a publica. Fica disponível para citação, não para a linha do tempo. */
export const serieRegionalCorrente = (): readonly PontoDaSerie[] => SERIE_SIDRA.regional.corrente;

/**
 * O rótulo que a figura é obrigada a exibir. Não é enfeite: é o que separa um dado real de um simulado
 * na mesma tela (C-1) e o que impede alguém de ler reais constantes como se fossem correntes.
 */
export function rotuloDaSerie(): string {
  const anos = SERIE_SIDRA.anos;
  const primeiro = anos[0];
  const ultimo = anos[anos.length - 1];
  return (
    `Dado real do IBGE (PAM), ${primeiro}–${ultimo}, em reais constantes de ${SERIE_SIDRA.anoBaseDeflator}, ` +
    `deflacionado pelo IPCA. Recorte congelado em ${SERIE_SIDRA.baixadoEm}.`
  );
}

/** Procedência curta, para a legenda da figura e para a ficha de proveniência. */
export const FONTE_CURTA = "IBGE · SIDRA 5457 (PAM) · IPCA 1737";
