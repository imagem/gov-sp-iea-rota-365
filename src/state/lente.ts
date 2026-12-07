// Contrato de estado da lente (§6.2 da spec de design). Três regras, e as três são decisões, não detalhes:
//
//  1. UMA LENTE NUNCA TOCA OS PESOS. Nem `store.pesos`, nem a chave `iea.pesos` do `localStorage`. A
//     calibração é trabalho do usuário; uma lente que a sobrescrevesse em silêncio o destruiria. Quando uma
//     lente se beneficia de um perfil, ela o OFERECE (`perfilOferecidoPor`) e quem aceita é o usuário.
//  2. MEXER NUM CONTROLE COM A LENTE ATIVA DESATIVA A LENTE, e o valor mexido PERMANECE. A lente é um
//     ponto de partida, não um modo que prende. Quem faz isso é `atualizar`, no store: por ser o único
//     escritor dos controles, não existe caminho que escape da regra.
//  3. SAIR DA LENTE RESTAURA O ESTADO ANTERIOR INTEIRO, inclusive camadas ligadas à mão antes de entrar; e
//     ativar outra lente com uma ativa restaura ANTES de aplicar, sem empilhar.
//
// Este módulo é fino de propósito: tudo que ele faz é traduzir "lente" para o despachante único
// (`state/despacho.ts`), que é o mesmo ponto que o assistente usará na Task 19. Se a lente escrevesse na
// store por conta própria, a Task 19 reimplementaria a Task 3.

import { lentePorId, type LenteId } from "../config/lentes";
import { aplicarIntencao, restaurarEstadoAnterior } from "./despacho";
import { store } from "./store";

export { instantaneo, type InstantaneoDeControles } from "./store";
export { perfilOferecidoPor } from "../config/lentes";

/**
 * Acende a lente `id`: restaura o que a lente anterior tiver mudado, guarda o estado do usuário e aplica
 * a intenção da lente. Tudo passa pelo despachante — aqui não há escrita direta na store.
 */
export function ativarLente(id: LenteId): void {
  const lente = lentePorId(id);
  aplicarIntencao(lente.intencao, lente.params);
  // Invariante do despacho: a lente que acende é a que corresponde à intenção + parâmetros desta lente.
  // Se a tabela mudar e dois registros passarem a colidir, isto quebra aqui, e não três telas adiante.
  if (store.lenteAtiva !== id) {
    throw new Error(`Despacho de ${id} acendeu ${String(store.lenteAtiva)}: intenção e parâmetros não são exclusivos.`);
  }
}

/** Apaga a lente e devolve os controles ao estado de antes dela. Sem lente acesa, não faz nada. */
export function sairDaLente(): void {
  restaurarEstadoAnterior();
}
