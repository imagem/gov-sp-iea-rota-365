import { describe, expect, it } from "vitest";
import { DICAS, DICAS_MAPA, ROTULOS_CONTROLES_MAPA } from "../../src/config/dicas";
import { NOMES_FATORES } from "../../src/config/fatores";
import { comDica } from "../../src/ui/common/Dica";

const semAcento = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palavras = (s: string): string[] => semAcento(s).match(/[a-z]{4,}/g) ?? [];

// O que a regra de §6.4 proíbe, em forma verificável. Uma dica serve quando:
//  1. não abre apontando o controle ("fator 4…", "campo…", "o fator…");
//  2. não usa o jargão que o C-10 proíbe na interface (score, fator, segmento, parâmetro, "controle ajusta");
//  3. não repete o rótulo: tirando as palavras do rótulo, sobra conteúdo de verdade;
//  4. diz o EFEITO de usar o controle, com um verbo de efeito (e não só a palavra "peso", que qualquer frase tem).
const JARGAO = /\b(score|fator(es)?|segmentos?|parametros?)\b|controle (ajusta|define|configura)/;
const VERBO_DE_EFEITO = /\b(prioriza|priorizar|favorece|leva a obra|vai para|junta|une|separa|revela|descarta|esconde|mantem)\b/;
function problemasDaDica(rotulo: string, texto: string): string[] {
  const problemas: string[] = [];
  const t = semAcento(texto);
  if (/^(o\s+)?fator\s*\d|^campo |^coluna |^(a\s+)?variavel /.test(t)) problemas.push("abre apontando o controle");
  if (JARGAO.test(t)) problemas.push("usa jargão de software (C-10)");
  const doRotulo = new Set(palavras(rotulo));
  const sobra = palavras(texto).filter((p) => !doRotulo.has(p));
  if (sobra.length < 12) problemas.push(`só ${sobra.length} palavras além do rótulo`);
  if (!VERBO_DE_EFEITO.test(t)) problemas.push("não diz o efeito de usar o controle");
  return problemas;
}

describe("dica", () => {
  it("a dica é alcançável por teclado e anunciada por leitor de tela (C-9)", () => {
    const b = document.createElement("button");
    document.body.appendChild(b);
    comDica(b, "Prioriza obra onde a chuva faz mais estrago");
    const id = b.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    const dica = document.getElementById(id!)!;
    expect(dica.getAttribute("role")).toBe("tooltip");
    expect(dica.hidden).toBe(true);
    b.dispatchEvent(new FocusEvent("focus"));
    expect(dica.hidden).toBe(false);
    expect(dica.textContent).toContain("chuva");
    expect(dica.tabIndex).toBe(-1); // nunca entra na ordem de foco
    b.dispatchEvent(new FocusEvent("blur"));
    expect(dica.hidden).toBe(true);
  });

  it("mouse mostra e esconde, Escape fecha, e o foco do alvo não é tocado", () => {
    const b = document.createElement("button");
    document.body.appendChild(b);
    comDica(b, "Prioriza obra onde a chuva faz mais estrago");
    const dica = document.getElementById(b.getAttribute("aria-describedby")!)!;
    b.dispatchEvent(new MouseEvent("mouseenter"));
    expect(dica.hidden).toBe(false);
    b.dispatchEvent(new MouseEvent("mouseleave"));
    expect(dica.hidden).toBe(true);
    b.focus();
    b.dispatchEvent(new MouseEvent("mouseenter"));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(dica.hidden).toBe(true);
    expect(document.activeElement).toBe(b);
  });

  it("o descarte remove a dica, os ouvintes e o aria-describedby, e não deixa órfã", () => {
    const b = document.createElement("button");
    document.body.appendChild(b);
    const antes = document.querySelectorAll(".iea-dica").length;
    const descartar = comDica(b, "Prioriza obra onde a chuva faz mais estrago");
    const id = b.getAttribute("aria-describedby")!;
    b.dispatchEvent(new MouseEvent("mouseenter"));
    descartar();
    expect(document.getElementById(id)).toBeNull();
    expect(document.querySelectorAll(".iea-dica").length).toBe(antes);
    expect(b.hasAttribute("aria-describedby")).toBe(false);
    b.dispatchEvent(new MouseEvent("mouseenter")); // ouvinte removido: não recria nada
    expect(document.querySelectorAll(".iea-dica").length).toBe(antes);
  });

  it("preserva uma descrição que o alvo já tinha", () => {
    const b = document.createElement("button");
    b.setAttribute("aria-describedby", "outro");
    comDica(b, "Prioriza obra onde a chuva faz mais estrago");
    expect(b.getAttribute("aria-describedby")!.split(" ")[0]).toBe("outro");
    expect(b.getAttribute("aria-describedby")!.split(" ")).toHaveLength(2);
  });

  it("o critério de redação reprova o que ele deve reprovar, cada regra pelo seu motivo (guarda contra teste vazio)", () => {
    const motivo = (rotulo: string, texto: string): string => problemasDaDica(rotulo, texto).join(" | ");
    // Cada amostra isola UMA regra; as demais passam.
    // Passa na contagem de palavras e no verbo de efeito; cai só no banimento de jargão.
    const soJargao = "Este controle ajusta o peso do primeiro fator no cálculo do score final do segmento rural da regional e prioriza obra";
    expect(problemasDaDica("Propriedades atendidas", soJargao)).toEqual(["usa jargão de software (C-10)"]);
    // Sem jargão, longa o bastante, mas sem verbo de efeito: só descreve.
    const soSemEfeito = "Quantidade de propriedades rurais que dependem de cada trecho da estrada, contadas uma a uma dentro de toda a regional, incluindo as de pequeno porte";
    expect(problemasDaDica("Retorno por quilômetro", soSemEfeito)).toEqual(["não diz o efeito de usar o controle"]);
    // Só repete o rótulo (curta): cai pela contagem.
    expect(motivo("Retorno por quilômetro", "Retorno por quilômetro, prioriza")).toMatch(/palavras além do rótulo/);
    // Abre apontando o controle.
    expect(motivo("Criticidade física", "Fator 4 do score: prioriza obra em trecho de terra e de ladeira onde a chuva degrada a estrada mais rápido")).toMatch(/abre apontando/);
    // E a frase antiga do próprio teste, de ponta a ponta.
    expect(problemasDaDica("Propriedades atendidas", "Fator um do score aplicado ao segmento")).not.toEqual([]);
  });

  it("toda dica diz para que serve, não o que é (§6.4)", () => {
    const rotulos: Record<string, string> = { ...NOMES_FATORES, eps: "Alcance do agrupamento", minPts: "Mínimo de vizinhos" };
    for (const [chave, texto] of Object.entries(DICAS)) {
      expect(rotulos[chave], `${chave} sem rótulo de referência no teste`).toBeDefined();
      expect(problemasDaDica(rotulos[chave]!, texto), chave).toEqual([]);
    }
  });

  it("toda dica dos controles do mapa diz para que serve, não o que é (§6.4)", () => {
    for (const [chave, texto] of Object.entries(DICAS_MAPA)) {
      expect(problemasDaDica(ROTULOS_CONTROLES_MAPA[chave as keyof typeof ROTULOS_CONTROLES_MAPA], texto), chave).toEqual([]);
    }
  });

  it("os seis fatores do score têm dica (C-4)", () => {
    for (const id of Object.keys(NOMES_FATORES)) expect(DICAS, id).toHaveProperty(id);
  });

  it("F4 não promete sensibilidade ao relevo que o dado atual não entrega", () => {
    expect(DICAS["F4"]).toMatch(/superf[ií]cie/i);
  });

  it("a dica do eps explica o efeito sem número algum (R-1: as medições da malha sintética não valem)", () => {
    expect(DICAS["eps"]).toBeDefined();
    expect(DICAS["eps"]).not.toMatch(/\d/);
    expect(DICAS["eps"]).not.toMatch(/\b(km|quil[oô]metros?|metros?|clusters?)\b/i);
  });
});
