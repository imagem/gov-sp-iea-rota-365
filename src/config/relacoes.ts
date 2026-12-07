// De onde a página Relações lê, e quem a vê (D-061, 2026-11-26).
//
// ENTERPRISE: as duas tabelas publicadas por `npm run publicar:relacoes`, nomeadas em VITE_RELACOES_NOS_URL e
// VITE_RELACOES_ARESTAS_URL (HTTPS). A página só aparece COM SESSÃO: é o que o login libera.
// LOCAL: só em `vite dev`, com VITE_RELACOES_FONTE=local — lê `dados/relacoes/*.csv` pelo próprio servidor de
// desenvolvimento, para construir e testar a tela sem o Enterprise (que não está aberto à rede pública).
// NENHUM: sem as duas URLs não há página, nem linha no botão Camadas (não se promete o que não existe — O-002).

export type ConfigRelacoes = { modo: "enterprise"; nosUrl: string; arestasUrl: string } | { modo: "local" } | { modo: "nenhum" };

/** Ids do grafo: só letras, dígitos, "_" e "-". Tudo o que vai para uma cláusula `where` passa por aqui antes. */
export const ID_VALIDO = /^[A-Za-z0-9_-]+$/;

const https = (v: unknown): string | null => {
  if (typeof v !== "string" || v.trim() === "") return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.toString().replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
};

export function configDeRelacoes(env: Record<string, unknown>, ehDev: boolean): ConfigRelacoes {
  const nosUrl = https(env["VITE_RELACOES_NOS_URL"]);
  const arestasUrl = https(env["VITE_RELACOES_ARESTAS_URL"]);
  if (nosUrl !== null && arestasUrl !== null) return { modo: "enterprise", nosUrl, arestasUrl };
  if (ehDev && env["VITE_RELACOES_FONTE"] === "local") return { modo: "local" };
  return { modo: "nenhum" };
}

/** A página Relações está liberada? Enterprise só com sessão; o modo local (só em dev) sempre; sem fonte, nunca. */
export function relacoesLiberadas(temSessao: boolean, cfg: ConfigRelacoes): boolean {
  if (cfg.modo === "enterprise") return temSessao;
  return cfg.modo === "local";
}

export type EstadoLinhaRelacoes = "oculta" | "indisponivel" | "disponivel";

/**
 * A linha "Grafo de relações" no botão Camadas. Indisponível (com cadeado) só para quem PODE entrar e ainda não entrou;
 * quando o login não destravaria nada (sem tabelas, ou sem login possível), a linha não aparece.
 */
export function estadoDaLinhaDeRelacoes(temSessao: boolean, cfg: ConfigRelacoes, authDisponivel: boolean): EstadoLinhaRelacoes {
  if (relacoesLiberadas(temSessao, cfg)) return "disponivel";
  if (cfg.modo === "enterprise" && authDisponivel && !temSessao) return "indisponivel";
  return "oculta";
}
