// Contrato de estado da lente (Task 3, §6.2 da spec). Review Focus 1 e 2 moram aqui.
//
// DISCIPLINA DESTE ARQUIVO. Vários testes dependem de uma pré-condição ("a lente estava mesmo ativa", "a
// lente mudou mesmo alguma coisa", "havia peso salvo"). Toda pré-condição é afirmada contra a CONSTANTE ou
// o ESTADO que a governa, nunca contra um literal: sem isso, uma implementação que não fizesse nada faria
// o teste passar — que é exatamente como defeitos escaparam antes nesta branch.

import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { LENTES, TODAS_AS_LENTES, lentePorId, perfilOferecidoPor } from "../../src/config/lentes";
import { PERFIS } from "../../src/domain/weights";
import {
  CAMPOS_DE_PARAMS,
  TABELA_DE_DESPACHO,
  aplicarIntencao,
  instantaneoGuardado,
  lenteQueCorresponde,
  paramsNaoConsumidos,
  type CampoDeParam,
  type IntencaoId,
  type ParamsDeIntencao,
} from "../../src/state/despacho";
import { ativarLente, sairDaLente } from "../../src/state/lente";
import {
  CAMADAS_ALTERNAVEIS,
  CAMADAS_VISIVEIS_PADRAO,
  CAMPOS_DO_INSTANTANEO,
  CHAVE_PESOS,
  TEMPO_LIMITE_PADRAO_MIN,
  atualizar,
  instantaneo,
  reiniciarStore,
  salvarPesos,
  store,
} from "../../src/state/store";

/** A calibração que o usuário tem salva nestes testes: deliberadamente NÃO é o perfil padrão. */
const PESOS_DO_USUARIO = PERFIS["Foco em custo"];

beforeEach(() => {
  localStorage.clear();
  salvarPesos(PESOS_DO_USUARIO);
  reiniciarStore();
});

describe("a lista das lentes", () => {
  it("tem três grupos, e todo id de `TODAS_AS_LENTES` resolve para uma lente", () => {
    expect(TODAS_AS_LENTES).toHaveLength(LENTES.length);
    expect(new Set(TODAS_AS_LENTES).size).toBe(LENTES.length); // sem id repetido
    expect(new Set(LENTES.map((l) => l.grupo))).toEqual(new Set(["alerta", "explorar", "sessao"]));
    for (const id of TODAS_AS_LENTES) expect(lentePorId(id).id).toBe(id);
  });

  it("toda lente tem rótulo e ícone, e a cor é um token definido em tokens.css (C-9, C-16)", () => {
    const tokens = readFileSync("src/styles/tokens.css", "utf8");
    expect(LENTES.length).toBeGreaterThan(0); // guarda anti-laço-vazio
    for (const l of LENTES) {
      expect(l.rotulo.trim().length, l.id).toBeGreaterThan(0);
      expect(l.icone.trim().length, l.id).toBeGreaterThan(0);
      const nome = l.cor.match(/^var\((--[\w-]+)\)$/)?.[1];
      expect(nome, `${l.id}: a cor "${l.cor}" não é um token`).toBeDefined();
      expect(tokens, `${l.id}: ${String(nome)} não está em tokens.css`).toContain(`${String(nome)}:`);
    }
  });

  it("toda lente aponta para uma entrada existente da tabela de despacho, e a correspondência é unívoca", () => {
    for (const l of LENTES) {
      expect(Object.keys(TABELA_DE_DESPACHO), l.id).toContain(l.intencao);
      // Duas lentes podem dividir uma intenção (é o caso de `upas-fora-de-tempo`), mas nunca com os
      // MESMOS parâmetros: senão não haveria como saber qual acender.
      expect(lenteQueCorresponde(l.intencao, l.params)).toBe(l.id);
    }
  });
});

describe("Review Focus 1 — mexer num controle, e os pesos", () => {
  it("mexer num controle com a lente ativa DESATIVA a lente e mantém o valor mexido", () => {
    ativarLente("fora-do-limiar");
    // Pré-condição afirmada contra o id, não contra um literal solto: se `ativarLente` não acendesse
    // nada, `toBeNull()` lá embaixo passaria sem que o código sob teste tivesse feito coisa alguma.
    expect(store.lenteAtiva).toBe("fora-do-limiar");
    // E contra a constante que governa o valor: 45 tem de ser uma MUDANÇA, senão `atualizar` sai cedo.
    expect(TEMPO_LIMITE_PADRAO_MIN).not.toBe(45);
    expect(store.tempoLimiteMin).toBe(TEMPO_LIMITE_PADRAO_MIN);

    atualizar({ tempoLimiteMin: 45 });

    expect(store.lenteAtiva).toBeNull();
    expect(store.intencaoAtiva).toBeNull();
    expect(store.tempoLimiteMin).toBe(45); // o valor mexido PERMANECE
  });

  it("uma escrita que não muda nada não apaga a lente", () => {
    ativarLente("fora-do-limiar");
    expect(store.lenteAtiva).toBe("fora-do-limiar");
    atualizar({ tempoLimiteMin: store.tempoLimiteMin });
    expect(store.lenteAtiva).toBe("fora-do-limiar");
  });

  it("NENHUMA lente toca os pesos salvos", () => {
    const antes = localStorage.getItem(CHAVE_PESOS);
    // Pré-condição: havia MESMO calibração salva, e não é o padrão — um `null` aqui faria o teste
    // comparar nada com nada.
    expect(antes).not.toBeNull();
    expect(JSON.parse(antes!)).toEqual(PESOS_DO_USUARIO);
    expect(store.pesos).toEqual(PESOS_DO_USUARIO);

    let acesas = 0;
    for (const id of TODAS_AS_LENTES) {
      ativarLente(id);
      if (store.lenteAtiva === id) acesas++;
      sairDaLente();
    }
    // Pré-condição: o laço percorreu TODAS as lentes e cada uma acendeu de fato.
    expect(acesas).toBe(TODAS_AS_LENTES.length);

    expect(localStorage.getItem(CHAVE_PESOS)).toBe(antes);
    expect(store.pesos).toEqual(JSON.parse(antes!));
  });

  it("nenhuma entrada da tabela de despacho escreve `pesos` ou `plano`", () => {
    const proibidos = ["pesos", "plano"];
    const ids = Object.keys(TABELA_DE_DESPACHO) as IntencaoId[];
    expect(ids.length).toBeGreaterThan(0); // guarda anti-laço-vazio
    for (const id of ids) {
      // Com parâmetros e sem: uma entrada poderia escrever o proibido só no ramo paramétrico.
      for (const params of [{}, { municipio: "Tanabi", cadeia: "cafe" as const, tempoLimiteMin: 30 }]) {
        const escritos = Object.keys(TABELA_DE_DESPACHO[id].controles(params));
        for (const p of proibidos) expect(escritos, `${id} escreve ${p}`).not.toContain(p);
      }
    }
    // E o instantâneo também os deixa de fora: restaurá-los seria admitir que alguém os alterou.
    for (const p of proibidos) expect(CAMPOS_DO_INSTANTANEO as readonly string[]).not.toContain(p);
  });

  it("a lente OFERECE um perfil de pesos, e oferecer não é aplicar", () => {
    const comOferta = LENTES.filter((l) => perfilOferecidoPor(l.id) !== null);
    expect(comOferta.length).toBeGreaterThan(0); // senão este teste não prova nada
    for (const l of comOferta) {
      const oferta = perfilOferecidoPor(l.id)!;
      // Pré-condição: a oferta é um perfil de verdade E é diferente do que o usuário tem salvo —
      // se fosse igual, "não aplicou" seria indistinguível de "aplicou".
      expect(Object.keys(PERFIS)).toContain(oferta);
      expect(PERFIS[oferta]).not.toEqual(PESOS_DO_USUARIO);
      ativarLente(l.id);
      expect(store.pesos).toEqual(PESOS_DO_USUARIO);
      sairDaLente();
    }
  });
});

describe("Review Focus 2 — sair da lente", () => {
  // O QUE ESTE TESTE AFIRMA, E ONDE MORA O RESTO. Aqui é o ESTADO: `store.camadasVisiveis` volta ao que
  // estava. Que a TELA acompanhe é afirmado em `tests/map/chrome.test.ts` ("a LENTE de trecho tira as UPAs
  // DO MAPA..."), onde a camada do mapa é conferida depois de `ativarLente` e de `sairDaLente` — o elo que
  // a Task 6 fechou (D-023). Os dois juntos cobrem o Review Focus 2; nenhum deles sozinho.
  it("sair da lente restaura o ESTADO anterior inteiro, inclusive a visibilidade de camada que a pessoa tinha mudado à mão", () => {
    atualizar({
      municipioFoco: "Tanabi",
      tempoLimiteMin: 20,
      camadasVisiveis: { ...CAMADAS_VISIVEIS_PADRAO, altimetria: true },
    });
    // Pré-condição: a altimetria nasce DESLIGADA, então ligá-la aqui é mesmo "a pessoa ligou à mão".
    expect(CAMADAS_VISIVEIS_PADRAO.altimetria).toBe(false);
    expect(store.camadasVisiveis.altimetria).toBe(true);
    const antes = instantaneo();

    ativarLente("prioridade-critica");
    // Pré-condição: a lente MUDOU o estado. Sem isto, "restaurou" seria indistinguível de "não fez nada".
    expect(instantaneo()).not.toEqual(antes);
    expect(store.camadasVisiveis.upas).toBe(false); // mexeu em camada
    expect(store.camadasVisiveis.altimetria).toBe(true); // e não desfez o que era do usuário
    // Pré-condições dos campos que as afirmações de restauração conferem lá embaixo: cada um tem de
    // estar DIFERENTE agora, senão "voltou" seria indistinguível de "nunca mudou".
    expect(store.pagina).toBe(TABELA_DE_DESPACHO[lentePorId("prioridade-critica").intencao].pagina);
    expect(store.filtros).not.toEqual({});

    sairDaLente();

    expect(instantaneo()).toEqual(antes);
    // E afirmado contra a STORE, não só contra o instantâneo: se o instantâneo perdesse um campo, ele e
    // `antes` ficariam errados do MESMO jeito e a comparação acima passaria por cima do defeito. Foi o que
    // aconteceu: a mutação que trocava `camadasVisiveis` pelo padrão sobreviveu à comparação de cima.
    expect(store.camadasVisiveis.altimetria).toBe(true); // a camada ligada à mão voltou
    expect(store.camadasVisiveis.upas).toBe(true); // a que a lente desligou voltou
    expect(store.municipioFoco).toBe("Tanabi");
    expect(store.tempoLimiteMin).toBe(20);
    expect(store.filtros).toEqual({});
    expect(store.pagina).toBeNull();
    expect(store.lenteAtiva).toBeNull();
    expect(store.intencaoAtiva).toBeNull();
  });

  it("ativar outra lente com uma ativa restaura antes de aplicar, sem empilhar", () => {
    atualizar({ municipioFoco: "Tanabi", tempoLimiteMin: 20 });
    const doUsuario = instantaneo();

    ativarLente("prioridade-critica");
    const comPrimeira = instantaneo();
    expect(comPrimeira).not.toEqual(doUsuario); // pré-condição: a primeira mudou algo

    ativarLente("no-plano");
    expect(store.lenteAtiva).toBe("no-plano");
    const comSegunda = instantaneo();
    // Pré-condição: as duas lentes produzem estados DIFERENTES. Se produzissem o mesmo, "não empilhou"
    // passaria sozinho.
    expect(comSegunda).not.toEqual(comPrimeira);

    sairDaLente();

    // Volta ao estado do USUÁRIO, não ao da primeira lente.
    expect(instantaneo()).toEqual(doUsuario);
    expect(instantaneo()).not.toEqual(comPrimeira);
  });

  it("sair sem lente ativa não mexe em nada", () => {
    atualizar({ municipioFoco: "Tanabi" });
    const antes = instantaneo();
    expect(store.lenteAtiva).toBeNull(); // pré-condição
    sairDaLente();
    expect(instantaneo()).toEqual(antes);
  });

  it("mexer num controle descarta o instantâneo: sair depois não ressuscita o estado da lente", () => {
    const doUsuario = instantaneo();
    ativarLente("prioridade-critica");
    expect(store.lenteAtiva).toBe("prioridade-critica");
    atualizar({ tempoLimiteMin: 45 });
    const depoisDoGesto = instantaneo();
    expect(depoisDoGesto).not.toEqual(doUsuario); // pré-condição: o gesto mudou algo

    sairDaLente();

    expect(instantaneo()).toEqual(depoisDoGesto);
  });
});

describe("o despachante é único", () => {
  it("um despacho que corresponde a uma lente a acende; um paramétrico não acende nenhuma", () => {
    const l = lentePorId("cadeia");
    aplicarIntencao(l.intencao, l.params);
    expect(store.lenteAtiva).toBe("cadeia");

    // A mesma intenção com parâmetro: é a pergunta do assistente, e nenhuma pré-configuração a cobre.
    aplicarIntencao("upas-nao-atendidas-por-cadeia", { cadeia: "cafe" });
    expect(store.lenteAtiva).toBeNull();
    expect(store.intencaoAtiva).toEqual({ id: "upas-nao-atendidas-por-cadeia", params: { cadeia: "cafe" } });
    expect(store.cadeia).toBe("cafe");
    // Despacho paramétrico não guarda instantâneo: não há lente para sair.
    expect(instantaneoGuardado()).toBeNull();
  });

  it("toda intenção da tabela abre uma página e deixa a store consistente", () => {
    const ids = Object.keys(TABELA_DE_DESPACHO) as IntencaoId[];
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      reiniciarStore();
      aplicarIntencao(id);
      expect(store.pagina, id).toBe(TABELA_DE_DESPACHO[id].pagina);
      expect(store.intencaoAtiva?.id, id).toBe(id);
    }
  });

  it("`lenteAtiva` e `intencaoAtiva` não são escrevíveis por `atualizar`", () => {
    // O único caminho até a lente acesa é o despachante. Se `atualizar` as aceitasse, cada ponta da
    // interface poderia acender uma lente sem aplicar a pergunta — e a barra mentiria.
    atualizar({ lenteAtiva: "cadeia", intencaoAtiva: { id: "clusters-de-porte", params: {} } });
    expect(store.lenteAtiva).toBeNull();
    expect(store.intencaoAtiva).toBeNull();

    // Com uma lente acesa, a escrita é IGNORADA — não troca de lente nem apaga a que está. Sem esta
    // afirmação, a regra de cima seria garantida de graça pela invalidação de `atualizar`, e remover o
    // `case` do store não quebraria teste nenhum (foi o que a prova por mutação mostrou).
    ativarLente("cadeia");
    expect(store.lenteAtiva).toBe("cadeia"); // pré-condição
    atualizar({ lenteAtiva: "no-plano" });
    expect(store.lenteAtiva).toBe("cadeia");
    expect(store.intencaoAtiva?.id).toBe(lentePorId("cadeia").intencao);
  });
});

describe("os parâmetros do despacho", () => {
  it("`somenteSemCaminho` é a ÚNICA coisa que separa as duas lentes de Alerta sobre tempo", () => {
    const fora = lentePorId("fora-do-limiar");
    const sem = lentePorId("sem-caminho");
    // Pré-condições afirmadas contra a tabela: as duas dividem MESMO a intenção (senão este teste
    // estaria provando outra coisa) e a entrada declara consumir o parâmetro que as distingue.
    expect(sem.intencao).toBe(fora.intencao);
    expect(TABELA_DE_DESPACHO[sem.intencao].consome).toContain("somenteSemCaminho");

    ativarLente("fora-do-limiar");
    expect(store.lenteAtiva).toBe("fora-do-limiar");
    const doForaDoLimiar = store.intencaoAtiva?.params;

    ativarLente("sem-caminho");
    expect(store.lenteAtiva).toBe("sem-caminho");
    const doSemCaminho = store.intencaoAtiva?.params;

    // Sem isto, qualquer refatoração que perdesse o parâmetro deixaria as duas lentes indistinguíveis —
    // elas abrem a MESMA página e ligam as MESMAS camadas, e nada mais no estado as separa.
    expect(doSemCaminho?.somenteSemCaminho).toBe(true);
    expect(doForaDoLimiar?.somenteSemCaminho).toBeUndefined();
    expect(doSemCaminho).not.toEqual(doForaDoLimiar);
  });

  it("todo parâmetro declarado é consumido por alguma intenção", () => {
    const consumidos = new Set(Object.values(TABELA_DE_DESPACHO).flatMap((e) => [...e.consome]));
    expect(CAMPOS_DE_PARAMS.length).toBeGreaterThan(0); // guarda anti-laço-vazio
    for (const campo of CAMPOS_DE_PARAMS) {
      expect(
        [...consumidos],
        `${campo} está declarado em ParamsDeIntencao e nenhuma intenção o consome: a Task 19 o mandaria e ele sumiria`,
      ).toContain(campo);
    }
  });

  it("nenhuma entrada declara consumir um parâmetro que não existe", () => {
    for (const [id, e] of Object.entries(TABELA_DE_DESPACHO)) {
      for (const c of e.consome) expect(CAMPOS_DE_PARAMS as readonly string[], `${id}: ${c}`).toContain(c);
    }
  });

  it("um parâmetro que a intenção não consome é REJEITADO, em vez de sumir em silêncio", () => {
    // Pré-condição: `corredores-criticos` realmente não consome município.
    expect(TABELA_DE_DESPACHO["corredores-criticos"].consome).not.toContain("municipio");

    expect(() => aplicarIntencao("corredores-criticos", { municipio: "Tanabi" })).toThrow(/não consome/);

    // E nada foi aplicado pela metade: a rejeição vem antes de qualquer escrita.
    expect(store.lenteAtiva).toBeNull();
    expect(store.pagina).toBeNull();
    expect(store.filtros).toEqual({});
    // Uma chave presente com valor `undefined` é ausência, não pedido: não pode lançar. O tipo nem
    // deixa escrevê-la (`exactOptionalPropertyTypes`), mas um espalhamento em tempo de execução produz
    // exatamente isso, e é por isso que a guarda compara contra `undefined` em vez de só olhar a chave.
    const comChaveVazia = { municipio: undefined } as unknown as ParamsDeIntencao;
    expect(() => aplicarIntencao("corredores-criticos", comChaveVazia)).not.toThrow();
  });

  it("`paramsNaoConsumidos` responde ANTES de despachar, e nomeia o que não cabe", () => {
    // O caso que obriga a função a existir, e que não é erro de programação nenhum: "rotas de café em
    // Tanabi". O interpretador (Task 18) extrai `cadeia` e `municipio` corretamente e não tem para onde
    // ir — o pedido é razoável e o vocabulário não o expressa. Quem descobre isso é ele, perguntando;
    // o `throw` de `aplicarIntencao` é a rede contra a falha dessa pergunta, não o caminho normal.
    const pedido: ParamsDeIntencao = { cadeia: "cafe", municipio: "Tanabi" };

    // Pré-condição afirmada contra a TABELA, não contra um literal: nenhuma entrada consome os dois.
    const consomemAmbos = (Object.keys(TABELA_DE_DESPACHO) as IntencaoId[]).filter((id) => {
      const c = TABELA_DE_DESPACHO[id].consome;
      return c.includes("cadeia") && c.includes("municipio");
    });
    expect(consomemAmbos).toEqual([]);

    expect(paramsNaoConsumidos("rotas-por-cadeia", pedido)).toEqual(["municipio"]);
    expect(paramsNaoConsumidos("top-rotas-por-municipio", pedido)).toEqual(["cadeia"]);
    // Perguntar não despacha: nada foi escrito na store.
    expect(store.pagina).toBeNull();
    expect(store.cadeia).toBeNull();

    // E a função concorda com o que `aplicarIntencao` faz — senão a Task 18 perguntaria a um oráculo
    // diferente do que decide, que é o jeito de as duas divergirem na primeira mudança da tabela.
    for (const id of Object.keys(TABELA_DE_DESPACHO) as IntencaoId[]) {
      const recusa = paramsNaoConsumidos(id, pedido);
      const despacho = (): void => aplicarIntencao(id, pedido);
      if (recusa.length > 0) expect(despacho, id).toThrow(/não consome/);
      else expect(despacho, id).not.toThrow();
    }
  });

  it("o despacho aceito tem `paramsNaoConsumidos` vazio — a rede nunca dispara no caminho normal", () => {
    for (const l of LENTES) {
      expect(paramsNaoConsumidos(l.intencao, l.params), l.id).toEqual([]);
    }
  });

  it("todo parâmetro que uma entrada consome sobrevive ao despacho, em `intencaoAtiva.params`", () => {
    // Nem todo parâmetro vira controle da store: a altitude e o "só sem caminho" não têm controle
    // correspondente e viajam aqui, de onde a página os lê. Sobreviver ao despacho é o que `consome`
    // promete, e é o que este teste cobra — senão a declaração seria um passe livre.
    const SENTINELA: { [K in CampoDeParam]: NonNullable<ParamsDeIntencao[K]> } = {
      municipio: "Tanabi",
      cadeia: "cafe",
      tempoLimiteMin: 35,
      somenteSemCaminho: true,
      altMinM: 500,
      altMaxM: 900,
    };
    const cobertos = new Set<CampoDeParam>();
    for (const id of Object.keys(TABELA_DE_DESPACHO) as IntencaoId[]) {
      for (const campo of TABELA_DE_DESPACHO[id].consome) {
        reiniciarStore();
        aplicarIntencao(id, { [campo]: SENTINELA[campo] } as ParamsDeIntencao);
        expect(store.intencaoAtiva?.params[campo], `${id}/${campo}`).toBe(SENTINELA[campo]);
        cobertos.add(campo);
      }
    }
    // Guarda anti-laço-vazio, e mais que isso: o laço tem de ter passado por TODOS os parâmetros.
    expect([...cobertos].sort()).toEqual([...CAMPOS_DE_PARAMS].sort());
  });
});

describe("o instantâneo", () => {
  it("tem exatamente os campos de `CAMPOS_DO_INSTANTANEO`", () => {
    expect(Object.keys(instantaneo()).sort()).toEqual([...CAMPOS_DO_INSTANTANEO].sort());
  });

  it("guarda o que a store tinha, e é uma cópia: mexer na store depois não o altera", () => {
    // A camada é posta num valor NÃO-padrão antes do instantâneo: assim o teste distingue "guardou o
    // estado da store" de "devolveu o padrão", que é o defeito que escapou da primeira versão deste
    // arquivo e só apareceu na prova por mutação.
    atualizar({ camadasVisiveis: { ...CAMADAS_VISIVEIS_PADRAO, altimetria: true }, filtros: { termo: "rio" } });
    expect(CAMADAS_VISIVEIS_PADRAO.altimetria).toBe(false); // pré-condição: true é mesmo não-padrão
    const antes = instantaneo();
    expect(antes.camadasVisiveis.altimetria).toBe(true);
    expect(antes.filtros.termo).toBe("rio");

    atualizar({ camadasVisiveis: { ...CAMADAS_VISIVEIS_PADRAO, sedes: false }, filtros: {} });

    expect(store.camadasVisiveis.sedes).toBe(false); // pré-condição: a store mudou mesmo
    expect(store.filtros.termo).toBeUndefined();
    expect(antes.camadasVisiveis.altimetria).toBe(true);
    expect(antes.camadasVisiveis.sedes).toBe(true);
    expect(antes.filtros.termo).toBe("rio");
  });
});

describe("as camadas alternáveis", () => {
  it("são as mesmas de `ORDEM_Z` em src/map/layers/index.ts", () => {
    // Dois lugares nomeiam as mesmas camadas com propósitos diferentes (ordem de z lá, visibilidade
    // aqui). O arquivo é lido como TEXTO para não arrastar o SDK do ArcGIS para um teste de store.
    const fonte = readFileSync("src/map/layers/index.ts", "utf8");
    const lista = fonte.match(/export const ORDEM_Z = \[([^\]]*)\]/)?.[1];
    expect(lista, "ORDEM_Z não foi encontrada: o casamento abaixo passaria sobre nada").toBeDefined();
    const nomes = [...lista!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(nomes.length).toBeGreaterThan(0);
    expect(nomes).toEqual([...CAMADAS_ALTERNAVEIS]);
  });
});
