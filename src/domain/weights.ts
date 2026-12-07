// Pesos dos seis fatores do score de rota (§3.4) e os quatro perfis pré-definidos (FR-025).

export type IdFator = "F1" | "F2" | "F3" | "F4" | "F5" | "F6";
export type PesoSet = Record<IdFator, number>;
export type NomePerfil = "Equilibrado" | "Foco em produção" | "Foco em inclusão" | "Foco em custo";

/** Ordem canônica dos fatores na decomposição (FR-020). */
export const IDS_FATORES: readonly IdFator[] = ["F1", "F2", "F3", "F4", "F5", "F6"];

export const PERFIS: Record<NomePerfil, PesoSet> = {
  Equilibrado: { F1: 8, F2: 9, F3: 6, F4: 5, F5: 4, F6: 7 },
  "Foco em produção": { F1: 5, F2: 10, F3: 3, F4: 4, F5: 2, F6: 8 },
  "Foco em inclusão": { F1: 9, F2: 4, F3: 10, F4: 5, F5: 9, F6: 3 },
  "Foco em custo": { F1: 6, F2: 6, F3: 4, F4: 7, F5: 3, F6: 10 },
};

export const PERFIL_PADRAO: NomePerfil = "Equilibrado";

/** O perfil que os pesos reproduzem exatamente, ou `null` para uma calibração própria. */
export function perfilDe(p: PesoSet): NomePerfil | null {
  for (const [nome, pesos] of Object.entries(PERFIS) as [NomePerfil, PesoSet][]) if (IDS_FATORES.every((id) => pesos[id] === p[id])) return nome;
  return null;
}

/** O que cada perfil prioriza, em uma frase: o nome sozinho não dizia o que ia mudar. */
export const DESCRICAO_DO_PERFIL: Record<NomePerfil, string> = {
  Equilibrado: "Todos os critérios contam, sem extremos. É a referência.",
  "Foco em produção": "Sobe quem escoa mais valor de produção.",
  "Foco em inclusão": "Sobe quem atende muitas propriedades, sobretudo as sem outro caminho.",
  "Foco em custo": "Sobe quem rende mais por quilômetro de obra, e a estrada mais frágil.",
};
