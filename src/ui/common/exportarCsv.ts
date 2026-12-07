// Download de CSV gerado no cliente (FR-039): `Blob` + `URL.createObjectURL`, sem nenhuma chamada de rede.
// Carregado por `import()` dinâmico pelo painel do plano (C-8): só custa bytes a quem exporta.

/** BOM UTF-8: sem ele o Excel em português abre os acentos quebrados. */
const BOM = "\uFEFF"; // escapado de propósito: um editor ou formatador pode remover em silêncio o caractere literal
/** O navegador pode ler o blob depois do clique; revogar de imediato cancelaria o download em alguns casos. */
const REVOGAR_APOS_MS = 10_000;

/** Entrega `conteudo` como arquivo `nomeArquivo`. Não faz requisição alguma. */
export function baixarCsv(nomeArquivo: string, conteudo: string): void {
  const blob = new Blob([BOM, conteudo], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOGAR_APOS_MS);
}

/** Nome do arquivo do plano, com a data local (AAAA-MM-DD). */
export function nomeDoArquivoDoPlano(hoje: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `plano-de-perenizacao-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.csv`;
}

/** Nome do arquivo da simulação de interdição, com a data local (AAAA-MM-DD). */
export function nomeDoArquivoDeInterdicao(hoje: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `interdicao-de-via-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.csv`;
}
