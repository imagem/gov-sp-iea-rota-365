// Dicas dos controles e indicadores (§6.4). A regra de redação: a dica diz PARA QUE SERVE o controle, na voz de quem
// explica a um colega do IEA por que ele existe. Nunca reafirma o rótulo ("fator 4 do score") e nunca promete mais do
// que o dado entrega.
//
// Duas restrições conscientes:
//   - F4: com o relevo real (Copernicus) a declividade máxima da regional é 11,96% e o teto de saturação é 15%, então
//     o fator hoje não satura e discrimina mais pela classe de superfície que pelo relevo. A dica diz isso.
//   - eps: a dica NÃO cita quilometragem nem contagem de clusters. As varreduras que existem (D-017) foram medidas sobre
//     a malha sintética, que deixou de existir; a Task 14 remede sobre o cenário real e só então escreve números.

import type { IdFator } from "../domain/weights";

/** Chaves dos fatores (F1…F6) e dos demais controles. Os fatores usam o próprio `IdFator` como chave. */
export const DICAS: Record<IdFator, string> & Record<string, string> = {
  F1: "Trechos dos quais dependem muitas propriedades rurais (UPAs) pesam mais. Com peso alto, a obra vai para onde mais produtores perdem o acesso quando a estrada piora.",
  F2: "Pesa o valor em reais da produção que escoa pelo trecho, não as toneladas, que não são comparáveis entre cadeias produtivas. Com peso alto, o ranking leva a obra à estrada que escoa mais valor.",
  F3: "Mede quantas propriedades ficam sem rota alternativa se o trecho fechar. Com peso alto, a obra prioriza estradas sem desvio, onde um fechamento isola a UPA de vez, em vez de apenas alongar o caminho.",
  F4: "Trechos de terra e em ladeira se degradam mais rápido com a chuva (carreamento); com peso alto, a obra vai para onde a chuva faz mais estrago. Com o relevo atual da regional, quem mais diferencia os trechos é o tipo de superfície (terra, cascalho, pavimento), não a ladeira.",
  F5: "Mede o quanto o trecho está no caminho entre as propriedades e a sede urbana, onde em geral fica a Casa da Agricultura, por onde o produtor acessa a assistência técnica. Com peso alto, a obra prioriza as estradas que mantêm o produtor ligado a ela.",
  F6: "Divide o benefício da obra pela extensão da estrada, para mostrar quanto ela rende por quilômetro. Com peso alto, favorece trechos curtos que atendem muita gente e produção, e deixa para depois obras longas de pouco retorno.",
  eps: "Distância máxima entre propriedades para valerem como vizinhas na mesma mancha. Alcance menor separa concentrações pequenas e locais; alcance maior junta áreas próximas em manchas amplas e, se exagerado, une tudo numa mancha só e esconde onde a concentração realmente é forte.",
  minPts: "Quantas propriedades vizinhas são necessárias para formar uma mancha. Valor baixo revela concentrações pequenas, inclusive pontuais; valor alto mantém só as concentrações densas e descarta o resto como produção dispersa.",
};

/**
 * Dicas dos controles sobre o mapa (§6.4). A chave é o `data-controle`/`data-acao` do botão; o rótulo de referência
 * (o que o botão diz em texto) fica em `ROTULOS_CONTROLES_MAPA`, para o teste de redação comparar texto e rótulo.
 */
export const ROTULOS_CONTROLES_MAPA = {
  camadas: "Camadas",
  basemap: "Mapa base",
  legenda: "Legenda",
  "zoom-mais": "Aproximar",
  "zoom-menos": "Afastar",
  home: "Regional inteira",
  escala: "Escala",
  coordenadas: "Coordenadas",
} as const;

export const DICAS_MAPA: Record<keyof typeof ROTULOS_CONTROLES_MAPA, string> = {
  camadas:
    "Liga e desliga o que aparece no mapa, como as rotas, a cobertura de serviços e as manchas de concentração, enquadra o mapa na extensão de cada uma e ajusta sua transparência. Esconde o que atrapalha a leitura e deixa à mostra só o que importa para a pergunta de agora.",
  basemap:
    "Troca o fundo do mapa entre o cinza escuro e o mapa claro de ruas. O escuro destaca as rotas e as cores das camadas; o claro revela os nomes de estradas e povoados, para se localizar no campo.",
  legenda:
    "Mostra o significado de cada cor e traço em uso no mapa, como as classes de prioridade das rotas e o símbolo das sedes urbanas, para interpretar certo o que está aceso sem abrir cada camada. Revela só a simbologia do que está ligado, acompanhando o que você ajustou em Camadas.",
  "zoom-mais":
    "Chega perto para conferir um trecho de estrada ou uma propriedade rural em detalhe. Mantém o ponto que você estava olhando no centro da tela.",
  "zoom-menos":
    "Recua para comparar municípios e enxergar o conjunto da regional. Mantém o ponto que você estava olhando no centro da tela, em vez de saltar para outro lugar.",
  home:
    "Volta ao enquadramento inicial, com os 24 municípios da regional CATI-SJRP na tela. Útil depois de aproximar demais: descarta o zoom e revela a regional inteira de novo.",
  escala:
    "Revela quantos metros ou quilômetros do terreno cabem na barra, para estimar a extensão de um trecho de estrada; a medida se ajusta sozinha a cada zoom.",
  coordenadas:
    "Revela a latitude e a longitude do ponto sob o cursor, para localizar uma propriedade ou um trecho e anotar a posição exata de onde você aponta.",
};
