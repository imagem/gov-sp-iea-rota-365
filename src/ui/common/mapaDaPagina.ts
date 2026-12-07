// A sobreposição de uma página só vive enquanto a página está aberta (2026-11-21).
//
// Obras e Interdição já faziam isso por conta própria. Cadeias, Acesso e Clusters passaram a abrir com a resposta
// desenhada, e sem esta guarda os três desenhos ficavam empilhados no mapa, por baixo de qualquer outra página. Este
// auxiliar guarda o ÚLTIMO desenho do painel, só o entrega ao mapa com a página aberta, entrega `null` quando ela fecha
// e o repõe quando ela reabre — o painel não precisa recalcular nada para voltar a aparecer.

import { assinar, store, type PaginaId } from "../../state/store";

export interface MapaDaPagina<T> {
  /** O painel chama a cada repintura; o mapa só recebe se a página estiver aberta. */
  enviar(dados: T | null): void;
  /** Limpa o mapa e para de ouvir a store (desmontagem do painel). */
  desligar(): void;
}

export function mapaDaPagina<T>(pagina: PaginaId, destino: ((dados: T | null) => void) | undefined): MapaDaPagina<T> {
  let ultimo: T | null = null;
  const aberta = (): boolean => store.pagina === pagina;
  const entregar = (): void => destino?.(aberta() ? ultimo : null);
  let paginaVista = store.pagina;
  const cancelar = assinar((e) => {
    if (e.pagina === paginaVista) return;
    paginaVista = e.pagina;
    entregar();
  });
  return {
    enviar(dados) {
      ultimo = dados;
      entregar();
    },
    desligar() {
      cancelar();
      destino?.(null);
    },
  };
}
