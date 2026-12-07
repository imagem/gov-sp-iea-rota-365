// Estado que vem da URL na carga. Hoje só a seed: `?seed=` já tem leitura testada (`lerSeedDaUrl`), reaproveitada aqui.

import { lerSeedDaUrl } from "../domain/rng";

export interface EstadoDaUrl {
  seed: number;
}

/** Estado inicial derivado de `window.location.search`. Seed inválida ou ausente vira a seed padrão. */
export const estadoInicialDaUrl = (search: string): EstadoDaUrl => ({ seed: lerSeedDaUrl(search) });
