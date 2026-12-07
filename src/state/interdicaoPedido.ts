// Pedido de simulação de interdição: o recado que um painel manda ao painel de Interdição (2026-11-21).
//
// "Simular o que acontece se esta via fechar" nasce em vários lugares — na lista de obras, na ficha de um trecho, na
// lista de pontos críticos — e é atendida num só: o painel de Interdição. Os painéis de origem não podem importar
// o de interdição (ele é carregado sob demanda, C-8, e traria o simulador junto), e o de interdição não deve conhecer
// quem pede. Este módulo, sem dependência pesada, é o meio-termo: quem pede chama `pedirInterdicao`; o painel, quando
// existe, assina e atende; quando ainda não existe (o `import()` está a caminho), o pedido espera e ele o apanha ao montar.
//
// É só um recado: não guarda resultado nem estado de tela. O que fica pendente é o pedido, uma vez, até alguém o tomar.

import { atualizar } from "./store";

export interface PedidoDeInterdicao {
  /** Como a via é chamada na tela ("Tanabi · 2,3 km"). */
  rotulo: string;
  /** Trechos a fechar. O simulador fecha também os paralelos de cada um (a mesma via física). */
  segIds: readonly string[];
}

type Ouvinte = () => void;

let pendente: PedidoDeInterdicao | null = null;
const ouvintes = new Set<Ouvinte>();

/** Pede a simulação e abre a página de Interdição. Pedido sem trecho nenhum é ignorado: não há o que fechar. */
export function pedirInterdicao(pedido: PedidoDeInterdicao): void {
  if (pedido.segIds.length === 0) return;
  pendente = { rotulo: pedido.rotulo, segIds: [...pedido.segIds] };
  atualizar({ pagina: "interdicao", provenienciaAberta: false });
  for (const o of [...ouvintes]) o();
}

/** O pedido que espera, se houver. Quem o toma o consome: dois painéis nunca atendem o mesmo pedido. */
export function tomarPedido(): PedidoDeInterdicao | null {
  const p = pendente;
  pendente = null;
  return p;
}

/** Avisa quando chega um pedido novo. Devolve a função que cancela a assinatura. */
export function assinarPedidos(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}
