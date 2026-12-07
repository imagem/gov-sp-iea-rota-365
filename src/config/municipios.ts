import type { Ponto } from "../domain/types";

export interface MunicipioConfig {
  nome: string;
  /** Código oficial do IBGE (7 dígitos). Ver DECISIONS.md (D-004). */
  codIbge: string;
  /**
   * `[lon, lat]`, EPSG:4326, APROXIMADA (±~2 km). NÃO é a fonte das sedes: a análise usa as sedes reais
   * do BC250 em `src/data/geo/base/sedes.json`. Fica como recaída de desenvolvimento e referência de
   * sanidade — serve para localizar o município a olho e para os testes conferirem que a sede real não
   * saltou para longe. Nenhum código de `src/` a lê: cálculo, rota e o marcador de sede no mapa usam
   * `Municipio.sedeCoord`.
   */
  sede: Ponto;
}

/**
 * Lista normativa dos 24 municípios da CATI-SJRP (§2.4 da spec), em ordem alfabética.
 *
 * Os `codIbge` são os códigos OFICIAIS do IBGE (API de localidades, UF 35 = São Paulo) e são a chave de junção com
 * a malha congelada em `src/data/geo/limites-ibge-sjrp.json`, que desde a H2a é a base da ANÁLISE, e não mais só
 * uma camada de referência sobre o Voronoi (D-006). As coordenadas de `sede` aqui são APROXIMADAS (±~2 km) e
 * já não alimentam a análise: desde a Task 4 as sedes vêm do BC250 2025 do IBGE, congeladas em
 * `src/data/geo/base/sedes.json` por `scripts/base/extrairSedes.mjs`.
 */
export const MUNICIPIOS: readonly MunicipioConfig[] = [
  { nome: "Adolfo", codIbge: "3500204", sede: [-49.6444, -21.2347] },
  { nome: "Bady Bassitt", codIbge: "3504602", sede: [-49.4453, -20.9186] },
  { nome: "Bálsamo", codIbge: "3504800", sede: [-49.585, -20.735] },
  { nome: "Cedral", codIbge: "3511300", sede: [-49.2678, -20.9017] },
  { nome: "Guapiaçu", codIbge: "3517505", sede: [-49.22, -20.795] },
  { nome: "Icém", codIbge: "3519808", sede: [-49.1936, -20.3372] },
  { nome: "Ipiguá", codIbge: "3521150", sede: [-49.3861, -20.6564] },
  { nome: "Jaci", codIbge: "3524501", sede: [-49.5744, -20.88] },
  { nome: "José Bonifácio", codIbge: "3525706", sede: [-49.6883, -21.0533] },
  { nome: "Mendonça", codIbge: "3529500", sede: [-49.5772, -21.1783] },
  { nome: "Mirassol", codIbge: "3530300", sede: [-49.5211, -20.8181] },
  { nome: "Mirassolândia", codIbge: "3530409", sede: [-49.4644, -20.6172] },
  { nome: "Monte Aprazível", codIbge: "3531407", sede: [-49.7139, -20.7714] },
  { nome: "Neves Paulista", codIbge: "3532504", sede: [-49.6353, -20.8425] },
  { nome: "Nipoã", codIbge: "3532702", sede: [-49.7583, -20.9294] },
  { nome: "Nova Aliança", codIbge: "3532801", sede: [-49.4972, -21.0219] },
  { nome: "Nova Granada", codIbge: "3533007", sede: [-49.3117, -20.535] },
  { nome: "Onda Verde", codIbge: "3534005", sede: [-49.2933, -20.6083] },
  { nome: "Palestina", codIbge: "3535002", sede: [-49.4322, -20.3897] },
  { nome: "Poloni", codIbge: "3539905", sede: [-49.8203, -20.7817] },
  { nome: "Potirendaba", codIbge: "3540804", sede: [-49.3783, -21.0425] },
  { nome: "São José do Rio Preto", codIbge: "3549805", sede: [-49.3758, -20.8113] },
  { nome: "Tanabi", codIbge: "3553401", sede: [-49.6503, -20.6258] },
  { nome: "Ubarana", codIbge: "3555356", sede: [-49.715, -21.165] },
];
