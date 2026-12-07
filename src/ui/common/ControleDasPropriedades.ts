// O parâmetro de cor dos limites das propriedades, para o painel da direita das páginas em que elas são o assunto
// (Relações e Interdição): por qual atributo colorir e a legenda daquela escolha, com a rampa do tema atual.
// Escreve só `store.upasColorirPor`; quem repinta o mapa é `map/estiloDasUpas.ts`, que assina a store (um dono só, D-026).
// Cada painel monta o seu, e os dois se mantêm iguais porque leem a mesma store.

import { ATRIBUTOS_DAS_UPAS, faixasDasUpas, type AtributoDasUpas } from "../../config/theme";
import { assinar, atualizar, store } from "../../state/store";
import { aoSincronizarTema, temaEfetivo } from "./Tema";

export const TITULO_CONTROLE_PROPRIEDADES = "Propriedades no mapa";
export const NOTA_CONTROLE_PROPRIEDADES = "A classe fundiária vem do CAR; valor, área de produção e porte são simulados sobre os mesmos limites.";

export interface ControleDasPropriedades {
  readonly elemento: HTMLElement;
  desmontar(): void;
}

let contador = 0;

export function montarControleDasPropriedades(): ControleDasPropriedades {
  const grupo = `iea-upas-${++contador}`;
  const raiz = document.createElement("section");
  raiz.className = "iea-upas-controle";
  raiz.setAttribute("aria-label", TITULO_CONTROLE_PROPRIEDADES);

  const titulo = document.createElement("h3");
  titulo.className = "iea-upas-controle__titulo";
  titulo.textContent = TITULO_CONTROLE_PROPRIEDADES;

  const conjunto = document.createElement("fieldset");
  conjunto.className = "iea-upas-controle__opcoes";
  const legenda = document.createElement("legend");
  legenda.textContent = "Colorir por";
  conjunto.append(legenda);
  const radios = new Map<AtributoDasUpas, HTMLInputElement>();
  for (const a of ATRIBUTOS_DAS_UPAS) {
    const rotulo = document.createElement("label");
    rotulo.className = "iea-upas-controle__opcao";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = grupo;
    radio.value = a.id;
    radio.addEventListener("change", () => {
      if (radio.checked) atualizar({ upasColorirPor: a.id });
    });
    rotulo.append(radio, a.rotulo);
    conjunto.append(rotulo);
    radios.set(a.id, radio);
  }

  const lista = document.createElement("ul");
  lista.className = "iea-upas-controle__legenda";
  const nota = document.createElement("p");
  nota.className = "iea-upas-controle__nota";
  nota.textContent = NOTA_CONTROLE_PROPRIEDADES;

  const pintar = (): void => {
    for (const [id, radio] of radios) radio.checked = id === store.upasColorirPor;
    lista.replaceChildren(
      ...faixasDasUpas(store.upasColorirPor, temaEfetivo(store.tema)).map((f) => {
        const li = document.createElement("li");
        const amostra = document.createElement("span");
        amostra.className = "iea-upas-controle__amostra";
        amostra.setAttribute("aria-hidden", "true");
        amostra.style.background = `rgba(${f.cor[0]}, ${f.cor[1]}, ${f.cor[2]}, ${Math.max(f.cor[3], 0.8)})`;
        amostra.style.borderColor = `rgba(${f.contorno[0]}, ${f.contorno[1]}, ${f.contorno[2]}, 1)`;
        li.append(amostra, f.rotulo);
        return li;
      }),
    );
  };
  pintar();
  raiz.append(titulo, conjunto, lista, nota);

  let atual = store.upasColorirPor;
  const cancelarStore = assinar(() => {
    if (store.upasColorirPor === atual) return;
    atual = store.upasColorirPor;
    pintar();
  });
  const cancelarTema = aoSincronizarTema(pintar);
  return {
    elemento: raiz,
    desmontar: () => {
      cancelarStore();
      cancelarTema();
      raiz.remove();
    },
  };
}
