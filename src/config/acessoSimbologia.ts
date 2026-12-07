// Simbologia da cobertura de serviços: uma só tabela para o mapa e para a legenda do painel, para que as duas não
// divirjam. Cor e FORMA distinguem as classes (não só a cor), e a paleta é segura para daltonismo (Okabe-Ito).

import type { Faixa } from "../domain/types";

export type CategoriaAcesso = "dentro" | "fora" | Faixa;
export type FormaAcesso = "circulo" | "quadrado" | "cruz";

export interface SimboloAcesso {
  cor: string;
  forma: FormaAcesso;
}

export const SIMBOLO_ACESSO: Record<CategoriaAcesso, SimboloAcesso> = {
  dentro: { cor: "#0072b2", forma: "circulo" },
  fora: { cor: "#d55e00", forma: "quadrado" },
  "0–15": { cor: "#0072b2", forma: "circulo" },
  "15–30": { cor: "#56b4e9", forma: "circulo" },
  "30–45": { cor: "#f0e442", forma: "circulo" },
  "45–60": { cor: "#e69f00", forma: "circulo" },
  ">60": { cor: "#d55e00", forma: "circulo" },
  Inalcançável: { cor: "#000000", forma: "cruz" },
};
