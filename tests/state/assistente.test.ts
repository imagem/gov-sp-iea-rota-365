import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { MUNICIPIOS } from "../../src/config/municipios";
import { CADEIAS_ORDEM, NOME_DA_CADEIA } from "../../src/domain/cadeias";
import {
  FICHAS,
  LIMIAR,
  REPERTORIO,
  SELO_DO_ASSISTENTE,
  VIZINHAS,
  executar,
  extrairEntidades,
  interpretar,
  normalizar,
  pontuar,
  responder,
} from "../../src/state/assistente";
import { TABELA_DE_DESPACHO } from "../../src/state/despacho";
import { reiniciarStore, store } from "../../src/state/store";
import { NOME_CADEIA } from "../../src/ui/panels/RotaCard";

/*
 * O ASSISTENTE DETERMINÍSTICO (Bloco X, D-046).
 *
 * O QUE É FÁCIL TESTAR ERRADO AQUI. "Ele responde alguma coisa a qualquer pergunta" é exatamente o
 * comportamento que D-046 proíbe, e passaria em qualquer teste de fumaça. O que está travado abaixo
 * são as três promessas que ele faz: o repertório é derivado das intenções REAIS (e os exemplos dele
 * funcionam de verdade), abaixo do limiar ele DIZ que não sabe com três vizinhas, e ele não formata
 * número nenhum — o único algarismo que pode sair é o que entrou.
 */

beforeEach(() => {
  reiniciarStore();
});

describe("o repertório é derivado, não escrito à mão (X-003)", () => {
  it("há uma ficha por intenção da tabela de despacho, e nenhuma a mais", () => {
    const daTabela = Object.keys(TABELA_DE_DESPACHO).sort();
    expect(FICHAS.map((f) => f.intencao).sort()).toEqual(daTabela);
  });

  it("toda ficha tem rótulo, exemplo e palavras — e os rótulos são distintos", () => {
    for (const f of FICHAS) {
      expect(f.rotulo.trim().length, `${f.intencao} sem rótulo`).toBeGreaterThan(0);
      expect(f.exemplo.trim().length, `${f.intencao} sem exemplo`).toBeGreaterThan(0);
      expect(f.palavras.length, `${f.intencao} sem palavra-chave`).toBeGreaterThan(0);
    }
    expect(new Set(FICHAS.map((f) => f.rotulo)).size).toBe(FICHAS.length);
  });

  it("AS PALAVRAS JÁ ESTÃO NORMALIZADAS — uma com acento nunca casaria", () => {
    // `pontuar` compara contra o texto normalizado. Uma palavra "erosão" na lista jamais seria
    // encontrada, e a intenção ficaria muda sem ninguém notar: ela só perderia pontos.
    for (const f of FICHAS) for (const p of f.palavras) expect(normalizar(p), `${f.intencao}: "${p}"`).toBe(p);
  });

  it("O EXEMPLO DE CADA FICHA EXECUTA DE VERDADE, e abre a página que a tabela promete", () => {
    // Esta é a asserção que impede o repertório de virar vitrine: se o exemplo não passa do limiar, a
    // ficha está oferecendo uma pergunta que o assistente não sabe responder.
    for (const f of FICHAS) {
      reiniciarStore();
      const r = executar(f.exemplo);
      expect(r.executou, `o exemplo de ${f.intencao} ("${f.exemplo}") não passou do limiar`).toBe(true);
      expect(r.leitura.intencao, `"${f.exemplo}" caiu em outra intenção`).toBe(f.intencao);
      expect(store.pagina).toBe(TABELA_DE_DESPACHO[f.intencao].pagina);
    }
  });
});

describe("as entidades conhecidas (X-004)", () => {
  it("reconhece os 24 municípios, com e sem acento", () => {
    for (const m of MUNICIPIOS) {
      expect(extrairEntidades(`rotas de ${m.nome}`).municipio, m.nome).toBe(m.nome);
      expect(extrairEntidades(`rotas de ${normalizar(m.nome)}`).municipio, m.nome).toBe(m.nome);
    }
  });

  it("reconhece as 8 cadeias", () => {
    for (const c of CADEIAS_ORDEM) expect(extrairEntidades(`rotas de ${NOME_DA_CADEIA[c]}`).cadeia).toBe(c);
  });

  it("número só conta COM UNIDADE — adivinhar unidade é o preenchimento que D-046 proíbe", () => {
    expect(extrairEntidades("a mais de 30 min da sede").minutos).toBe(30);
    expect(extrairEntidades("30 minutos").minutos).toBe(30);
    expect(extrairEntidades("Tanabi 30").minutos, "30 solto não é minuto").toBeNull();
    expect(extrairEntidades("Tanabi 30").altMinM).toBeNull();
  });

  it("faixa de altitude precisa dos DOIS extremos", () => {
    const e = extrairEntidades("café entre 400 e 600 m");
    expect(e.altMinM).toBe(400);
    expect(e.altMaxM).toBe(600);
    expect(extrairEntidades("café acima de 600 m").altMinM, "um valor só não é faixa").toBeNull();
  });

  it("a faixa sai ordenada mesmo se a pessoa inverter", () => {
    const e = extrairEntidades("entre 600 e 400 metros");
    expect([e.altMinM, e.altMaxM]).toEqual([400, 600]);
  });
});

describe("abaixo do limiar ele DIZ que não sabe (X-005, D-046)", () => {
  it("a frase é a de D-046, literal, e vêm TRÊS vizinhas clicáveis", () => {
    const l = interpretar("oi, tudo bem?");
    expect(l.intencao).toBeNull();
    expect(l.motivo).toBe("abaixo-do-limiar");
    expect(l.vizinhas.length).toBe(VIZINHAS);
    expect(l.pontos).toBeLessThan(LIMIAR);
    expect(responder(l)).toMatch(/^Não sei responder isso\. Sei responder: /);
  });

  it("texto vazio também recebe as três — a tela nunca fica sem saída", () => {
    const l = interpretar("");
    expect(l.vizinhas.length).toBe(VIZINHAS);
    expect(responder(l)).toMatch(/^Não sei responder isso/);
  });

  it("NÃO EXECUTA nada abaixo do limiar: a store fica como estava", () => {
    const antes = { pagina: store.pagina, lente: store.lenteAtiva, intencao: store.intencaoAtiva };
    const r = executar("qual é a capital da França");
    expect(r.executou).toBe(false);
    expect(store.pagina).toBe(antes.pagina);
    expect(store.lenteAtiva).toBe(antes.lente);
    expect(store.intencaoAtiva).toBe(antes.intencao);
  });

  it("as vizinhas são SEMPRE três e SEMPRE distintas, mesmo sem pontuação nenhuma", () => {
    const l = interpretar("zzzz");
    expect(new Set(l.vizinhas.map((f) => f.intencao)).size).toBe(VIZINHAS);
  });

  it("não existe resposta de preenchimento: as três formas são as únicas", () => {
    const formas = [
      responder(interpretar("oi")),
      responder(interpretar("rotas de café em Tanabi")),
      responder(interpretar("corredores críticos")),
    ];
    expect(formas[0]).toMatch(/^Não sei responder isso/);
    expect(formas[1]).toMatch(/^Entendi a pergunta, mas não sei combinar/);
    expect(formas[2]).toMatch(/^Abri /);
    for (const f of formas) expect(f).not.toMatch(/undefined|NaN|\[object/);
  });
});

describe("o pedido que não cabe no vocabulário", () => {
  it('"rotas de café em Tanabi" é recusado COM O MOTIVO, e não despacha', () => {
    // O comentário de `aplicarIntencao` diz de quem é esse trabalho: de quem monta o pedido. Nenhuma
    // entrada consome `cadeia` e `municipio` juntos; chegar ao despacho com os dois seria defeito.
    const r = executar("rotas de café em Tanabi");
    expect(r.executou).toBe(false);
    expect(r.leitura.motivo).toBe("parametro-nao-cabe");
    expect(r.leitura.naoCoube.length).toBeGreaterThan(0);
    expect(r.texto).toMatch(/não sei combinar/);
    expect(r.texto).toMatch(/Sei responder:/);
  });

  it("recusar NUNCA lança: a exceção do despacho é rede de segurança, não fluxo", () => {
    for (const t of ["rotas de café em Tanabi", "leite em Mirassol a 30 min", "erosão de ovos em Cedral"])
      expect(() => executar(t), t).not.toThrow();
  });
});

describe("despacha pelo ponto único, e a lente acende sozinha (X-001, X-002)", () => {
  it("uma pergunta com município abre o ranking e guarda a intenção na store", () => {
    const r = executar("rotas prioritárias de Tanabi");
    expect(r.executou).toBe(true);
    expect(store.pagina).toBe("ranking");
    expect(store.intencaoAtiva?.id).toBe("top-rotas-por-municipio");
    expect(store.intencaoAtiva?.params.municipio).toBe("Tanabi");
    expect(store.filtros.municipios).toEqual(["Tanabi"]);
  });

  it("uma pergunta que corresponde a uma lente ACENDE a lente", () => {
    const r = executar("corredores críticos");
    expect(r.executou).toBe(true);
    expect(store.lenteAtiva, "a lente não acendeu: o mapa e a resposta podem divergir").not.toBeNull();
  });

  it("o assistente não escreve na store por fora — quem escreve é o despacho", () => {
    // Guarda de arquitetura, lida do próprio módulo: nenhuma chamada a `atualizar` no assistente.
    const fonte = readFileSync("src/state/assistente.ts", "utf8");
    expect(fonte).not.toMatch(/\batualizar\s*\(/);
    expect(fonte).toMatch(/aplicarIntencao\(/);
  });
});

describe("ele não formata número nenhum (X-006, C-19)", () => {
  const digitos = (s: string): string[] => s.match(/\d+/g) ?? [];

  it("TODO algarismo da resposta veio da pergunta", () => {
    const perguntas = [
      "rotas prioritárias de Tanabi",
      "propriedades a mais de 30 min da sede",
      "café entre 400 e 600 m",
      "rotas do leite",
      "plano atual",
      "oi",
      "rotas de café em Tanabi",
    ];
    for (const p of perguntas) {
      reiniciarStore();
      const r = executar(p);
      const naPergunta = digitos(p);
      for (const d of digitos(r.texto))
        expect(naPergunta, `a resposta a "${p}" inventou o número ${d}`).toContain(d);
    }
  });

  it("a resposta manda olhar a PÁGINA, que é a fonte dos números", () => {
    expect(executar("plano atual").texto).toMatch(/página/);
  });
});

describe("determinismo e procedência", () => {
  it("a mesma pergunta dá a mesma leitura (C-5)", () => {
    const a = interpretar("propriedades a mais de 30 min da sede em Tanabi");
    const b = interpretar("propriedades a mais de 30 min da sede em Tanabi");
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("o empate é resolvido pela ordem da tabela, não pelo acaso", () => {
    const r = pontuar("zzzz");
    expect(r.map((x) => x.intencao)).toEqual(Object.keys(TABELA_DE_DESPACHO));
  });

  it("o selo determinístico continua literal (X-007, Q-002/FASE2)", () => {
    expect(SELO_DO_ASSISTENTE).toBe(
      "camadas: reais quando publicadas (portal São Paulo); interpretação de linguagem natural: determinística local",
    );
  });

  it("os nomes de cadeia do domínio e os da interface não divergem", () => {
    // Duplicação declarada: `NOME_CADEIA` já é usado por meia dúzia de painéis e ficou onde estava.
    expect(NOME_DA_CADEIA).toEqual(NOME_CADEIA);
  });

  it("todo exemplo do repertório é uma frase, não um id", () => {
    for (const f of FICHAS) expect(REPERTORIO[f.intencao].exemplo).not.toMatch(/^[a-z-]+$/);
  });
});

describe("entidade sozinha não é pergunta", () => {
  /*
   * Visto no navegador: "quantas vacas tem em Mirassol" reconhece o município e nada mais. A entidade
   * vale 3 e o limiar é 4, então ele recusa — e é essa a resposta certa. Se bastasse a entidade, o
   * assistente abriria o ranking de Mirassol como se tivesse entendido a pergunta sobre o rebanho,
   * que é o preenchimento confiante que D-046 proíbe.
   */
  it("citar um município sem dizer o que se quer dele NÃO executa", () => {
    const r = executar("quantas vacas tem em Mirassol");
    expect(r.executou).toBe(false);
    expect(r.leitura.entidades.municipio, "o município foi reconhecido, e ainda assim não bastou").toBe("Mirassol");
    expect(r.leitura.pontos).toBeLessThan(LIMIAR);
  });

  it("citar só uma cadeia também não basta", () => {
    const r = executar("leite");
    expect(r.executou).toBe(false);
    expect(r.leitura.entidades.cadeia).toBe("leite");
  });

  it("mas entidade MAIS assunto executa", () => {
    expect(executar("rotas do leite").executou).toBe(true);
    expect(executar("rotas prioritárias de Mirassol").executou).toBe(true);
  });
});
