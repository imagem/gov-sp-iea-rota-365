// O assistente como SOBREPOSIÇÃO (X-008, D-044): ele não é página, não entra em `PAGINAS` e não
// disputa a faixa de trabalho. Abre sobre o mapa, responde e sai.
//
// A LÓGICA NÃO MORA AQUI. Quem traduz texto em intenção é `src/state/assistente.ts`; quem escreve
// estado é `aplicarIntencao`, o ponto único (X-001). Este arquivo é só a conversa: um campo, um log e
// as fichas do repertório. Se amanhã a interface mudar inteira, a tradução e o despacho ficam.
//
// TRÊS COISAS QUE A TELA PRECISA FAZER, e que são requisito e não decoração:
//
//  - O REPERTÓRIO FICA VISÍVEL (X-003). As fichas estão na tela desde o primeiro instante, antes de
//    qualquer pergunta: um assistente que só mostra o que sabe depois de errar ensina a não tentar.
//    Elas vêm de `FICHAS`, derivadas da tabela de despacho — acrescentar intenção acrescenta ficha.
//  - A RECUSA É CLICÁVEL (X-005). "Não sei responder isso" sem saída é um beco; as três vizinhas
//    aparecem como botões logo abaixo da frase, e um clique executa.
//  - O SELO FICA (X-007). Texto literal de Q-002/FASE2, sem botão de fechar.

import { FICHAS, SELO_DO_ASSISTENTE, executar, executarFicha, type Ficha, type Resposta } from "../../state/assistente";
import type { IntencaoId } from "../../state/despacho";

export const TITULO_ASSISTENTE = "Assistente";
export const ROTULO_CAMPO = "Pergunte em uma frase";
export const ROTULO_ENVIAR = "Perguntar";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe !== undefined) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

export interface OpcoesAssistente {
  /** Chamado a cada resposta, para quem quiser reagir (teste, telemetria). */
  readonly aoResponder?: (r: Resposta) => void;
}

export interface PainelAssistente {
  readonly elemento: HTMLElement;
  abrir(): void;
  fechar(): void;
  alternar(): void;
  readonly aberto: () => boolean;
  desmontar(): void;
}

let desmontarAnterior: (() => void) | null = null;

export function montarAssistente(host: HTMLElement, opcoes: OpcoesAssistente = {}): PainelAssistente {
  desmontarAnterior?.();

  const raiz = el("aside", "iea-assistente vidro-forte");
  raiz.setAttribute("role", "dialog");
  raiz.setAttribute("aria-label", TITULO_ASSISTENTE);
  raiz.hidden = true;

  const cab = el("header", "iea-assistente__cab");
  cab.append(el("h2", "iea-assistente__titulo", TITULO_ASSISTENTE));
  const fechar = el("button", "botao iea-assistente__fechar");
  fechar.type = "button";
  fechar.setAttribute("aria-label", "Fechar assistente");
  fechar.dataset["acao"] = "fechar-assistente";
  fechar.textContent = "×";
  cab.append(fechar);
  raiz.append(cab);

  // O log da conversa. `aria-live="polite"` porque a resposta chega sem o foco sair do campo: quem
  // lê por áudio precisa ouvir a resposta sem ir procurá-la.
  const conversa = el("div", "iea-assistente__conversa");
  conversa.setAttribute("role", "log");
  conversa.setAttribute("aria-live", "polite");
  conversa.setAttribute("aria-label", "Conversa com o assistente");
  raiz.append(conversa);

  const forma = el("form", "iea-assistente__forma");
  const campo = el("input", "iea-campo__entrada iea-assistente__campo");
  campo.type = "text";
  campo.dataset["campo"] = "pergunta";
  campo.setAttribute("aria-label", ROTULO_CAMPO);
  campo.placeholder = ROTULO_CAMPO;
  campo.autocomplete = "off";
  const enviar = el("button", "botao botao-primario iea-assistente__enviar", ROTULO_ENVIAR);
  enviar.type = "submit";
  forma.append(campo, enviar);
  raiz.append(forma);

  /*
   * --- O repertório: visível desde o começo (X-003), RECOLHIDO depois da primeira pergunta ---------
   *
   * X-003 continua valendo e não foi afrouxado: as fichas estão na tela desde o primeiro instante, antes de
   * qualquer pergunta, porque um assistente que só mostra o que sabe depois de errar ensina a não tentar.
   *
   * O que mudou é o DEPOIS. As oito fichas ocupam mais altura que a conversa, e enquanto ficavam abertas a
   * resposta nascia espremida numa faixa de poucas linhas — era preciso rolar um log curto com o repertório
   * inteiro parado embaixo. Uma vez que a pessoa perguntou, ela já viu o repertório e já sabe que ele
   * existe: as fichas recolhem atrás de "Sei responder" e devolvem a altura para a conversa, que é o que se
   * lê a partir dali. Reabrir é um clique, e o estado é a `open` de um `<details>` nativo — teclado e
   * leitor de tela de graça, sem um bit de estado novo neste arquivo.
   */
  const repertorio = el("details", "iea-assistente__repertorio");
  repertorio.open = true;
  const resumo = el("summary", "iea-assistente__repertorio-titulo", "Sei responder");
  repertorio.append(resumo);
  const listaFichas = el("ul", "iea-assistente__fichas");
  listaFichas.setAttribute("aria-label", "Perguntas que o assistente sabe responder");
  for (const f of FICHAS) listaFichas.append(itemDeFicha(f, (id) => responderFicha(id)));
  repertorio.append(listaFichas);
  raiz.append(repertorio);

  raiz.append(el("p", "iea-assistente__selo", SELO_DO_ASSISTENTE));
  host.append(raiz);

  function itemDeFicha(f: Ficha, aoClicar: (id: IntencaoId) => void): HTMLLIElement {
    const li = el("li");
    const b = el("button", "botao iea-assistente__ficha");
    b.type = "button";
    b.dataset["intencao"] = f.intencao;
    b.append(el("span", "iea-assistente__ficha-rotulo", f.rotulo));
    // O exemplo aparece junto: a ficha ensina COMO perguntar, não só o que existe.
    b.append(el("span", "iea-assistente__ficha-exemplo", `“${f.exemplo}”`));
    b.addEventListener("click", () => aoClicar(f.intencao));
    li.append(b);
    return li;
  }

  function turno(classe: string, texto: string): HTMLElement {
    // A primeira pergunta recolhe o repertório: a partir daqui o que importa na tela é a resposta.
    // Só a PRIMEIRA, e só automaticamente — depois disso quem manda é quem clicou no `<summary>`.
    repertorio.open = false;
    const p = el("p", `iea-assistente__turno ${classe}`, texto);
    conversa.append(p);
    conversa.scrollTop = conversa.scrollHeight;
    return p;
  }

  function mostrar(r: Resposta): void {
    const bolha = turno("iea-assistente__turno--assistente", r.texto);
    bolha.dataset["executou"] = String(r.executou);
    // A RECUSA É CLICÁVEL (X-005): a frase sozinha é um beco; as três vizinhas são a saída.
    if (!r.executou) {
      const saidas = el("ul", "iea-assistente__vizinhas");
      saidas.setAttribute("aria-label", "O que o assistente sabe responder");
      for (const f of r.leitura.vizinhas) saidas.append(itemDeFicha(f, (id) => responderFicha(id)));
      conversa.append(saidas);
      conversa.scrollTop = conversa.scrollHeight;
    }
    opcoes.aoResponder?.(r);
  }

  function perguntar(texto: string): void {
    const limpo = texto.trim();
    if (limpo.length === 0) return;
    turno("iea-assistente__turno--pessoa", limpo);
    mostrar(executar(limpo));
    campo.value = "";
  }

  function responderFicha(id: IntencaoId): void {
    const r = executarFicha(id);
    turno("iea-assistente__turno--pessoa", r.leitura.texto);
    mostrar(r);
  }

  forma.addEventListener("submit", (e) => {
    e.preventDefault();
    perguntar(campo.value);
  });

  const abrir = (): void => {
    raiz.hidden = false;
    campo.focus();
  };
  const fecharPainel = (): void => {
    raiz.hidden = true;
  };
  fechar.addEventListener("click", fecharPainel);
  const aoTeclar = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && !raiz.hidden) fecharPainel();
  };
  document.addEventListener("keydown", aoTeclar);

  const desmontar = (): void => {
    document.removeEventListener("keydown", aoTeclar);
    raiz.remove();
    desmontarAnterior = null;
  };
  desmontarAnterior = desmontar;

  return {
    elemento: raiz,
    abrir,
    fechar: fecharPainel,
    alternar: () => (raiz.hidden ? abrir() : fecharPainel()),
    aberto: () => !raiz.hidden,
    desmontar,
  };
}
