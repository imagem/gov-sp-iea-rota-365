// "Responder primeiro, detalhar depois" (2026-11-23): cada página abre com a base de mapa que a pergunta dela pede.
//
// O usuário apontou poluição visual: mancha de propriedades, rotas coloridas e a camada da página, tudo ao mesmo
// tempo. A camada da página é a resposta; a base é contexto, e contexto demais compete com ela. Aqui só se DECLARA
// qual base entra com qual página. Quem move a camada continua sendo `map/chrome.ts`, que assina a store (D-026,
// um dono só): este módulo escreve em `store.camadasVisiveis` e mais nada.
//
// Só duas camadas entram no perfil: `rotas` (estrada) e `lupa` (mancha de propriedades). Limites municipais e sedes são
// o chão de leitura e ficam; talhões só desenham de perto; a altimetria é escolha da pessoa. O que a pessoa liga ou
// desliga à mão em Camadas vale até a próxima troca de página — e tudo continua disponível lá.

import { assinar, atualizar, store, type PaginaId, type VisibilidadeDeCamadas } from "./store";

/**
 * `upas` (os limites das propriedades) só entra no perfil de quem precisa mantê-los fora (Panorama) ou ligados (Relações e
 * Interdição). Ao sair, os limites voltam a ficar como a pessoa os deixara antes; nas demais páginas o campo nem existe.
 */
export type PerfilDeCamadas = Pick<VisibilidadeDeCamadas, "rotas" | "lupa"> & Partial<Pick<VisibilidadeDeCamadas, "upas">>;

const COM_ROTAS: PerfilDeCamadas = { rotas: true, lupa: false };
const SO_A_PAGINA: PerfilDeCamadas = { rotas: false, lupa: false };
/** Onde as propriedades e as vias são o assunto juntas: os limites ficam ligados, para o realce valer. */
const COM_ROTAS_E_LIMITES: PerfilDeCamadas = { rotas: true, lupa: false, upas: true };

const PERFIS: Readonly<Record<PaginaId, PerfilDeCamadas>> = {
  // Pergunta sobre estrada: a rede fica, a mancha de propriedades sai.
  pesos: COM_ROTAS,
  ranking: COM_ROTAS,
  plano: COM_ROTAS,
  obras: COM_ROTAS,
  interdicao: COM_ROTAS_E_LIMITES,
  cadeias: COM_ROTAS,
  // Pergunta sobre propriedade: a camada da página é o desenho.
  acesso: SO_A_PAGINA,
  clusters: SO_A_PAGINA,
  aptidao: SO_A_PAGINA,
  // Visão agregada: a camada da página são os hexágonos de valor (`map/panoramaOverlay`), sem rotas nem a mancha em geohash.
  panorama: { rotas: false, lupa: false, upas: false },
  // Página de rota A→B, desmontada (2026-11-10): o painel dela cuida das rotas por conta própria.
  rota: { rotas: true, lupa: false },
  // Relações (D-061): o destaque da página mostra corredores e propriedades; a rede fica como referência.
  relacoes: COM_ROTAS_E_LIMITES,
};

export const perfilDeCamadas = (pagina: PaginaId): PerfilDeCamadas => PERFIS[pagina];

/** O valor de `upas` de antes de uma página que o esconde, para devolvê-lo na saída. */
let upasGuardado: boolean | null = null;

const aplicar = (): void => {
  if (store.pagina === null) return;
  const perfil = PERFIS[store.pagina];
  let alvoUpas: boolean | undefined = perfil.upas;
  if (perfil.upas !== undefined) upasGuardado ??= store.camadasVisiveis.upas;
  else if (upasGuardado !== null) {
    alvoUpas = upasGuardado;
    upasGuardado = null;
  }
  const upasJaCertas = alvoUpas === undefined || store.camadasVisiveis.upas === alvoUpas;
  if (store.camadasVisiveis.rotas === perfil.rotas && store.camadasVisiveis.lupa === perfil.lupa && upasJaCertas) return;
  atualizar({ camadasVisiveis: { ...store.camadasVisiveis, rotas: perfil.rotas, lupa: perfil.lupa, ...(alvoUpas === undefined ? {} : { upas: alvoUpas }) } });
};

/** Aplica o perfil da página aberta agora e o de cada página seguinte. Devolve a função que desliga. */
export function ligarContextoDaPagina(): () => void {
  upasGuardado = null;
  aplicar();
  let vista = store.pagina;
  return assinar((e) => {
    if (e.pagina === vista) return;
    vista = e.pagina;
    aplicar();
  });
}
