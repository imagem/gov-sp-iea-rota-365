// Barras de contribuição por fator (FR-032). Recebe os `pontos` INTEIROS do motor e os desenha como estão: nada
// é re-arredondado nem recalculado, para as barras e a tabela mostrarem os mesmos números (C-4).
// Largura = fração do score que o fator responde. O rótulo em texto acompanha sempre (nunca só a barra, C-9);
// não se exibe percentual: pontos inteiros já somam o score, e percentuais arredondados poderiam não fechar 100.

import type { Contribuicao } from "../../domain/types";

/** Do maior para o menor número de pontos; empate pela ordem original dos fatores (estável e determinístico). */
export function ordenarContribuicoes(c: readonly Contribuicao[]): Contribuicao[] {
  return c
    .map((x, i) => ({ x, i }))
    .sort((a, b) => b.x.pontos - a.x.pontos || a.i - b.i)
    .map(({ x }) => x);
}

export function criarBarras(c: readonly Contribuicao[], nomes: Record<string, string>): HTMLElement {
  const lista = document.createElement("ol");
  lista.className = "iea-barras";
  lista.setAttribute("aria-label", "Contribuição de cada fator ao score, do maior para o menor");
  const total = c.reduce((a, x) => a + x.pontos, 0);
  for (const x of ordenarContribuicoes(c)) {
    const li = document.createElement("li");
    li.dataset.fator = x.id;
    li.dataset.pontos = String(x.pontos);
    const rotulo = document.createElement("span");
    rotulo.className = "iea-barra__rotulo";
    rotulo.textContent = nomes[x.id] ?? x.id;
    const trilho = document.createElement("span");
    trilho.className = "iea-barra__trilho";
    trilho.setAttribute("aria-hidden", "true");
    const preench = document.createElement("span");
    preench.className = "iea-barra__preench";
    preench.style.width = `${total > 0 ? (x.pontos / total) * 100 : 0}%`;
    trilho.append(preench);
    const valor = document.createElement("span");
    valor.className = "iea-barra__valor";
    valor.textContent = `${x.pontos} ${x.pontos === 1 ? "pt" : "pts"}`;
    li.append(rotulo, trilho, valor);
    lista.append(li);
  }
  return lista;
}
