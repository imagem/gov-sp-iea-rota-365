// Controles de interface do IEA: HTML nativo estilizado pelos tokens de `tokens.css` e `controles.css`.
// Substituem os componentes Calcite dentro dos painéis das janelas flutuantes (D-029), que davam o "ar
// rústico" sobre o visual de vidro. Nenhum deles usa Shadow DOM: o CSS do shell vale dentro e os testes
// podem medir o layout. Eventos nativos (`input`, `change`); custom events só nos casos em que não há
// equivalente (fechamento manual do aviso, mudança de combobox com chips).

export interface OpcaoSelect {
  readonly valor: string;
  readonly rotulo: string;
  readonly desabilitada?: boolean;
}

export interface SelectConfig {
  campo?: string;
  rotulo?: string;
  valorInicial?: string;
  opcoes: readonly OpcaoSelect[];
}
export function criarSelect(cfg: SelectConfig): { envelope: HTMLElement; select: HTMLSelectElement } {
  const envelope = document.createElement("label");
  envelope.className = "iea-campo";
  if (cfg.rotulo !== undefined) {
    const rot = document.createElement("span");
    rot.className = "iea-campo__rotulo";
    rot.textContent = cfg.rotulo;
    envelope.append(rot);
  }
  const select = document.createElement("select");
  select.className = "iea-select";
  if (cfg.campo !== undefined) select.dataset["campo"] = cfg.campo;
  if (cfg.rotulo !== undefined) select.setAttribute("aria-label", cfg.rotulo);
  for (const o of cfg.opcoes) {
    const op = document.createElement("option");
    op.value = o.valor;
    op.textContent = o.rotulo;
    if (o.desabilitada) op.disabled = true;
    select.append(op);
  }
  if (cfg.valorInicial !== undefined) select.value = cfg.valorInicial;
  envelope.append(select);
  return { envelope, select };
}

export interface SliderConfig {
  campo?: string;
  fator?: string;
  rotulo?: string;
  min: number;
  max: number;
  passo: number;
  valor: number;
  unidade?: string;
  ticks?: number;
}

/*
 * Sufixo do id do `<datalist>` de ticks. CONTADOR, e nunca sorteio aleatório: o id só precisa ser único
 * no documento para ligar `<input list>` ao `<datalist>`, e nada o lê nem o persiste. A versão anterior
 * violava C-5 (determinismo) e deixava `tests/arquitetura.test.ts` vermelho desde antes da Fase 2, como
 * D-032 já registrava sem corrigir.
 */
let ticksCriados = 0;
/**
 * Slider único: `<input type="range">` com rótulo acima e valor atual à direita. Emite `input` e `change`
 * nativos — o painel ouve `input` para seguir o arrasto, `change` quando o gesto termina.
 */
export function criarSlider(cfg: SliderConfig): { envelope: HTMLElement; input: HTMLInputElement; valor: HTMLElement } {
  const envelope = document.createElement("div");
  envelope.className = "iea-slider-caixa";

  const cab = document.createElement("div");
  cab.className = "iea-slider-caixa__cab";
  if (cfg.rotulo !== undefined) {
    const rot = document.createElement("label");
    rot.className = "iea-slider-caixa__rotulo";
    rot.textContent = cfg.rotulo;
    cab.append(rot);
  }
  const valor = document.createElement("span");
  valor.className = "iea-slider-caixa__valor";
  valor.textContent = cfg.unidade ? `${cfg.valor} ${cfg.unidade}` : String(cfg.valor);
  cab.append(valor);
  envelope.append(cab);

  const input = document.createElement("input");
  input.type = "range";
  input.className = "iea-slider";
  input.min = String(cfg.min);
  input.max = String(cfg.max);
  input.step = String(cfg.passo);
  input.value = String(cfg.valor);
  if (cfg.campo !== undefined) input.dataset["campo"] = cfg.campo;
  if (cfg.fator !== undefined) input.dataset["fator"] = cfg.fator;
  if (cfg.rotulo !== undefined) input.setAttribute("aria-label", cfg.rotulo);
  if (cfg.ticks !== undefined) {
    const id = `iea-ticks-${++ticksCriados}`;
    const dl = document.createElement("datalist");
    dl.id = id;
    for (let v = cfg.min; v <= cfg.max; v += cfg.ticks) {
      const opt = document.createElement("option");
      opt.value = String(v);
      dl.append(opt);
    }
    input.setAttribute("list", id);
    envelope.append(dl);
  }
  envelope.append(input);

  input.addEventListener("input", () => {
    valor.textContent = cfg.unidade ? `${input.value} ${cfg.unidade}` : input.value;
  });

  return { envelope, input, valor };
}

export interface SliderFaixaConfig {
  campo?: string;
  rotulo?: string;
  min: number;
  max: number;
  passo: number;
  minValor: number;
  maxValor: number;
  unidade?: string;
}
export interface ElementoSliderFaixa extends HTMLElement {
  minValue: number;
  maxValue: number;
}
/**
 * Slider de FAIXA (dois punhos): emite `input` ao arrastar qualquer um; expõe `minValue` e `maxValue` como
 * propriedades para o painel ler, iguais ao que `calcite-slider` oferecia.
 */
export function criarSliderFaixa(cfg: SliderFaixaConfig): { envelope: HTMLElement; elemento: ElementoSliderFaixa } {
  const envelope = document.createElement("div");
  envelope.className = "iea-slider-caixa";
  const cab = document.createElement("div");
  cab.className = "iea-slider-caixa__cab";
  if (cfg.rotulo !== undefined) {
    const rot = document.createElement("span");
    rot.className = "iea-slider-caixa__rotulo";
    rot.textContent = cfg.rotulo;
    cab.append(rot);
  }
  const valor = document.createElement("span");
  valor.className = "iea-slider-caixa__valor";
  cab.append(valor);
  envelope.append(cab);

  const faixa = document.createElement("div") as unknown as ElementoSliderFaixa;
  faixa.className = "iea-slider-faixa";
  if (cfg.campo !== undefined) faixa.dataset["campo"] = cfg.campo;
  if (cfg.rotulo !== undefined) faixa.setAttribute("aria-label", cfg.rotulo);

  const trilho = document.createElement("div");
  trilho.className = "iea-slider-faixa__trilho";
  const preench = document.createElement("div");
  preench.className = "iea-slider-faixa__preench";
  trilho.append(preench);

  const inpMin = document.createElement("input");
  inpMin.type = "range";
  inpMin.className = "iea-slider-faixa__input iea-slider-faixa__input--min";
  const inpMax = document.createElement("input");
  inpMax.type = "range";
  inpMax.className = "iea-slider-faixa__input iea-slider-faixa__input--max";
  for (const i of [inpMin, inpMax]) {
    i.min = String(cfg.min);
    i.max = String(cfg.max);
    i.step = String(cfg.passo);
  }
  inpMin.value = String(cfg.minValor);
  inpMax.value = String(cfg.maxValor);
  inpMin.setAttribute("aria-label", `${cfg.rotulo ?? "Faixa"} — mínimo`);
  inpMax.setAttribute("aria-label", `${cfg.rotulo ?? "Faixa"} — máximo`);

  faixa.append(trilho, inpMin, inpMax);
  envelope.append(faixa);

  const uni = cfg.unidade ? ` ${cfg.unidade}` : "";
  const amplitude = cfg.max - cfg.min;
  const pintar = (): void => {
    const mn = Number(inpMin.value);
    const mx = Number(inpMax.value);
    const esquerda = ((mn - cfg.min) / amplitude) * 100;
    const direita = ((mx - cfg.min) / amplitude) * 100;
    preench.style.left = `${esquerda}%`;
    preench.style.right = `${100 - direita}%`;
    valor.textContent = `${mn}${uni} – ${mx}${uni}`;
  };
  pintar();

  Object.defineProperty(faixa, "minValue", {
    get: () => Number(inpMin.value),
    set: (v: number) => {
      inpMin.value = String(v);
      pintar();
    },
  });
  Object.defineProperty(faixa, "maxValue", {
    get: () => Number(inpMax.value),
    set: (v: number) => {
      inpMax.value = String(v);
      pintar();
    },
  });

  const normalizar = (origem: "min" | "max"): void => {
    let mn = Number(inpMin.value);
    let mx = Number(inpMax.value);
    if (mn > mx) {
      // Os punhos trocaram de lado: o que está sendo arrastado empurra o outro.
      if (origem === "min") mx = mn;
      else mn = mx;
      inpMin.value = String(mn);
      inpMax.value = String(mx);
    }
    pintar();
  };

  inpMin.addEventListener("input", () => {
    normalizar("min");
    faixa.dispatchEvent(new Event("input", { bubbles: true }));
  });
  inpMax.addEventListener("input", () => {
    normalizar("max");
    faixa.dispatchEvent(new Event("input", { bubbles: true }));
  });
  inpMin.addEventListener("change", () => faixa.dispatchEvent(new Event("change", { bubbles: true })));
  inpMax.addEventListener("change", () => faixa.dispatchEvent(new Event("change", { bubbles: true })));

  return { envelope, elemento: faixa };
}

export interface AvisoConfig {
  tipo?: "info" | "aviso" | "alerta" | "destaque";
  titulo?: string;
  mensagem?: string;
  dispensavel?: boolean;
  aberto?: boolean;
}
/**
 * Aviso em caixa: substitui `calcite-notice`. Visibilidade controlada pelo atributo `[open]`; mensagem
 * atualizável via `.iea-aviso__mensagem`. Quando dispensável, um X emite `aviso-fechar` (equivalente a
 * `calciteNoticeClose`).
 */
export function criarAviso(cfg: AvisoConfig = {}): HTMLElement {
  const tipo = cfg.tipo ?? "info";
  const aviso = document.createElement("div");
  aviso.className = `iea-aviso iea-aviso--${tipo}`;
  aviso.setAttribute("role", tipo === "alerta" ? "alert" : "status");
  aviso.setAttribute("aria-live", tipo === "alerta" ? "assertive" : "polite");
  if (cfg.aberto === true) aviso.setAttribute("open", "");
  if (cfg.dispensavel === true) aviso.setAttribute("closable", "");

  const corpo = document.createElement("div");
  corpo.className = "iea-aviso__corpo";
  if (cfg.titulo !== undefined) {
    const t = document.createElement("div");
    t.className = "iea-aviso__titulo";
    t.textContent = cfg.titulo;
    corpo.append(t);
  }
  const msg = document.createElement("div");
  msg.className = "iea-aviso__mensagem";
  if (cfg.mensagem !== undefined) msg.textContent = cfg.mensagem;
  corpo.append(msg);
  aviso.append(corpo);

  if (cfg.dispensavel === true) {
    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "iea-aviso__fechar";
    fechar.setAttribute("aria-label", "Fechar aviso");
    fechar.textContent = "×";
    fechar.addEventListener("click", () => {
      aviso.removeAttribute("open");
      aviso.dispatchEvent(new Event("aviso-fechar", { bubbles: true }));
    });
    aviso.append(fechar);
  }
  return aviso;
}

export interface TooltipConfig {
  idAlvo: string;
  texto: string;
  campo?: string;
  posicionamento?: "topo" | "base";
}
/**
 * Tooltip ligado a um alvo focável. Oculto por padrão; aparece em `mouseenter`/`focus` do alvo. Mantém o
 * atributo `reference-element` apontando ao id do alvo, para os testes localizarem o par.
 */
export function criarTooltip(cfg: TooltipConfig): HTMLElement {
  const t = document.createElement("div");
  t.className = "iea-tooltip vidro-forte";
  t.setAttribute("role", "tooltip");
  t.setAttribute("reference-element", cfg.idAlvo);
  if (cfg.campo !== undefined) t.dataset["campo"] = cfg.campo;
  t.dataset["posicao"] = cfg.posicionamento ?? "base";
  t.id = `${cfg.idAlvo}-tooltip`;
  t.textContent = cfg.texto;
  t.hidden = true;
  return t;
}

export function ligarTooltip(alvo: HTMLElement, tooltip: HTMLElement): () => void {
  const mostrar = (): void => {
    tooltip.hidden = false;
  };
  const esconder = (): void => {
    tooltip.hidden = true;
  };
  alvo.addEventListener("mouseenter", mostrar);
  alvo.addEventListener("focus", mostrar);
  alvo.addEventListener("mouseleave", esconder);
  alvo.addEventListener("blur", esconder);
  const esc = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape") esconder();
  };
  document.addEventListener("keydown", esc);
  return () => {
    alvo.removeEventListener("mouseenter", mostrar);
    alvo.removeEventListener("focus", mostrar);
    alvo.removeEventListener("mouseleave", esconder);
    alvo.removeEventListener("blur", esconder);
    document.removeEventListener("keydown", esc);
  };
}

export interface SwitchConfig {
  campo?: string;
  rotulo: string;
  marcado?: boolean;
}
/**
 * Interruptor acessível: `<label>` + `<input type="checkbox">` estilizado. O painel lê `.checked` e ouve
 * `change` nativo. Devolve o `<input>` para equivalência direta com `calcite-switch`.
 */
export function criarSwitch(cfg: SwitchConfig): { envelope: HTMLElement; input: HTMLInputElement } {
  const envelope = document.createElement("label");
  envelope.className = "iea-switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = "iea-switch__input";
  if (cfg.campo !== undefined) input.dataset["campo"] = cfg.campo;
  if (cfg.marcado === true) input.checked = true;
  const visual = document.createElement("span");
  visual.className = "iea-switch__visual";
  visual.setAttribute("aria-hidden", "true");
  const texto = document.createElement("span");
  texto.className = "iea-switch__texto";
  texto.textContent = cfg.rotulo;
  envelope.append(input, visual, texto);
  return { envelope, input };
}

export interface InputConfig {
  campo?: string;
  rotulo?: string;
  tipo?: "text" | "number";
  valor?: string | number;
  placeholder?: string;
  min?: number;
  max?: number;
  passo?: number;
  limpavel?: boolean;
}
export function criarInput(cfg: InputConfig): { envelope: HTMLElement; input: HTMLInputElement } {
  const envelope = document.createElement("label");
  envelope.className = "iea-campo";
  if (cfg.rotulo !== undefined) {
    const rot = document.createElement("span");
    rot.className = "iea-campo__rotulo";
    rot.textContent = cfg.rotulo;
    envelope.append(rot);
  }
  const caixa = document.createElement("div");
  caixa.className = "iea-input-caixa";
  const input = document.createElement("input");
  input.className = "iea-input";
  input.type = cfg.tipo ?? "text";
  if (cfg.campo !== undefined) input.dataset["campo"] = cfg.campo;
  if (cfg.rotulo !== undefined) input.setAttribute("aria-label", cfg.rotulo);
  if (cfg.placeholder !== undefined) input.placeholder = cfg.placeholder;
  if (cfg.valor !== undefined) input.value = String(cfg.valor);
  if (cfg.min !== undefined) input.min = String(cfg.min);
  if (cfg.max !== undefined) input.max = String(cfg.max);
  if (cfg.passo !== undefined) input.step = String(cfg.passo);
  caixa.append(input);
  if (cfg.limpavel === true) {
    const limpar = document.createElement("button");
    limpar.type = "button";
    limpar.className = "iea-input-caixa__limpar";
    limpar.setAttribute("aria-label", "Limpar");
    limpar.textContent = "×";
    limpar.hidden = input.value === "";
    limpar.addEventListener("click", () => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      limpar.hidden = true;
      input.focus();
    });
    input.addEventListener("input", () => {
      limpar.hidden = input.value === "";
    });
    caixa.append(limpar);
  }
  envelope.append(caixa);
  return { envelope, input };
}

export interface ComboItem {
  readonly valor: string;
  readonly rotulo: string;
  selected?: boolean;
}
export interface ComboConfig {
  campo?: string;
  rotulo: string;
  placeholder?: string;
  itens: readonly ComboItem[];
}
export interface ElementoCombo extends HTMLElement {
  selectedItems: { value: string }[];
}
/**
 * Combobox multisseleção com chips: substitui `calcite-combobox`+`calcite-combobox-item`. Expõe
 * `selectedItems: {value}[]` (idêntico ao Calcite) e emite `change` a cada seleção.
 */
export function criarCombo(cfg: ComboConfig): { envelope: HTMLElement; elemento: ElementoCombo } {
  const envelope = document.createElement("label");
  envelope.className = "iea-campo";
  const rot = document.createElement("span");
  rot.className = "iea-campo__rotulo";
  rot.textContent = cfg.rotulo;
  envelope.append(rot);

  const host = document.createElement("div") as unknown as ElementoCombo;
  host.className = "iea-combo";
  host.setAttribute("role", "combobox");
  host.setAttribute("aria-haspopup", "listbox");
  host.setAttribute("aria-expanded", "false");
  host.setAttribute("aria-label", cfg.rotulo);
  if (cfg.campo !== undefined) host.dataset["filtro"] = cfg.campo;

  const caixa = document.createElement("button");
  caixa.type = "button";
  caixa.className = "iea-combo__caixa";
  const chipsBox = document.createElement("span");
  chipsBox.className = "iea-combo__chips";
  const placeholder = document.createElement("span");
  placeholder.className = "iea-combo__placeholder";
  placeholder.textContent = cfg.placeholder ?? cfg.rotulo;
  const seta = document.createElement("span");
  seta.className = "iea-combo__seta";
  seta.setAttribute("aria-hidden", "true");
  seta.textContent = "▾";
  caixa.append(chipsBox, placeholder, seta);

  const lista = document.createElement("div");
  lista.className = "iea-combo__lista";
  lista.setAttribute("role", "listbox");
  lista.setAttribute("aria-multiselectable", "true");
  lista.hidden = true;

  interface Dado { valor: string; rotulo: string; selected: boolean; }
  const dadosPorEl = new WeakMap<HTMLElement, Dado>();
  const todos: HTMLElement[] = [];
  for (const it of cfg.itens) {
    const dados: Dado = { valor: it.valor, rotulo: it.rotulo, selected: it.selected === true };
    const el = document.createElement("div");
    el.className = "iea-combo__item";
    el.setAttribute("role", "option");
    el.setAttribute("tabindex", "-1");
    el.setAttribute("value", dados.valor);
    el.textContent = dados.rotulo;
    el.setAttribute("aria-selected", String(dados.selected));
    if (dados.selected) el.classList.add("iea-combo__item--selecionado");
    dadosPorEl.set(el, dados);
    Object.defineProperty(el, "value", { get: () => dados.valor });
    Object.defineProperty(el, "selected", {
      get: () => dados.selected,
      set: (v: boolean) => {
        dados.selected = v;
        el.setAttribute("aria-selected", String(v));
        el.classList.toggle("iea-combo__item--selecionado", v);
        pintarChips();
      },
    });
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const comProp = el as unknown as { selected: boolean };
      comProp.selected = !comProp.selected;
      host.dispatchEvent(new Event("change", { bubbles: true }));
    });
    lista.append(el);
    todos.push(el);
  }

  const pintarChips = (): void => {
    const marcados = todos.map((el) => dadosPorEl.get(el)!).filter((d) => d.selected);
    chipsBox.replaceChildren();
    for (const m of marcados) {
      const chip = document.createElement("span");
      chip.className = "iea-combo__chip";
      chip.textContent = m.rotulo;
      const x = document.createElement("button");
      x.type = "button";
      x.className = "iea-combo__chip-x";
      x.setAttribute("aria-label", `Remover ${m.rotulo}`);
      x.textContent = "×";
      x.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const alvo = todos.find((el) => dadosPorEl.get(el)!.valor === m.valor);
        if (alvo !== undefined) (alvo as HTMLElement & { selected: boolean }).selected = false;
        host.dispatchEvent(new Event("change", { bubbles: true }));
      });
      chip.append(x);
      chipsBox.append(chip);
    }
    placeholder.hidden = marcados.length > 0;
  };
  pintarChips();

  caixa.addEventListener("click", () => {
    const aberta = !lista.hidden;
    for (const outra of document.querySelectorAll<HTMLElement>(".iea-combo__lista")) outra.hidden = true;
    for (const outro of document.querySelectorAll<HTMLElement>(".iea-combo[aria-expanded='true']")) outro.setAttribute("aria-expanded", "false");
    lista.hidden = aberta;
    host.setAttribute("aria-expanded", String(!aberta));
  });
  document.addEventListener("click", (ev) => {
    if (!host.contains(ev.target as Node)) {
      lista.hidden = true;
      host.setAttribute("aria-expanded", "false");
    }
  });

  host.append(caixa, lista);
  envelope.append(host);

  Object.defineProperty(host, "selectedItems", {
    get: () => todos.map((el) => dadosPorEl.get(el)!).filter((d) => d.selected).map((d) => ({ value: d.valor })),
  });

  return { envelope, elemento: host };
}
