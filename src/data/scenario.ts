import { distanciaM } from "../domain/geometry";
import { criarRng } from "../domain/rng";
import { atribuirUpasASegmentos, construirGrafo, type UpaParaAtribuir } from "../domain/graph";
import type { CampoRelevo, Cenario, Municipio, NoGrafo, Ponto, SegmentoRotaBase, Upa } from "../domain/types";
import { atribuirAcesso } from "./generators/rotas";
import { criarCampoRelevo } from "./generators/relevo";
import { gerarUpas } from "./generators/upas";
import { carregarViaria } from "./geo/base";
import { montarMunicipios, municipioDe } from "./geo/gerarMalha";

/**
 * Instante fixo gravado em `Cenario.geradoEm`. Não é o relógio: um carimbo de parede dentro do
 * cenário quebraria o determinismo byte a byte (C-5). É a data de referência do cenário.
 */
export const GERADO_EM_REFERENCIA = "2026-09-28T00:00:00.000Z";

/** Distância entre amostras de declividade ao longo do traçado, em km. */
const PASSO_DECLIVIDADE_KM = 0.25;

/** Verdadeiro quando toda UPA já recebeu `tempoSedeMin`; é o que autoriza tratá-las como `Upa`. */
function todasComTempoSede(upas: UpaParaAtribuir[]): upas is Upa[] {
  return upas.every((u) => typeof u.tempoSedeMin === "number");
}

/** Pontos igualmente espaçados ao longo de uma polilinha em graus, incluindo as pontas. */
function amostrarAoLongo(trajeto: Ponto[], n: number): Ponto[] {
  const acum = [0];
  for (let i = 1; i < trajeto.length; i++) acum.push(acum[i - 1]! + distanciaM(trajeto[i - 1]!, trajeto[i]!));
  const total = acum[acum.length - 1]!;
  const saida: Ponto[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const alvo = n === 1 ? 0 : (total * k) / (n - 1);
    while (j < trajeto.length - 1 && acum[j]! < alvo) j++;
    const t0 = acum[j - 1]!;
    const t1 = acum[j]!;
    const f = t1 === t0 ? 0 : (alvo - t0) / (t1 - t0);
    const p = trajeto[j - 1]!;
    const q = trajeto[j]!;
    saida.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
  }
  return saida;
}

/**
 * Nós do grafo real com a sede urbana de cada município marcada.
 *
 * O OpenStreetMap não traz "a sede" como nó: o grafo nodificado só sabe de entroncamentos. A sede do
 * BC250 (`base/sedes.json`) é um ponto no meio da mancha urbana, e o nó de entrada dela na rede é o
 * nó viário mais próximo. Sem esta marcação `atribuirUpasASegmentos` não acharia sede alguma e TODAS
 * as UPAs sairiam Inalcançáveis — é a cola entre a base de sedes (Task 2) e a base viária (Task 6).
 *
 * Um nó só pode ser sede de um município (o campo é único): se o mais próximo já foi tomado, vai o
 * seguinte. A varredura é por índice crescente e a ordem dos municípios é a normativa, logo é
 * determinística. Não sorteia nada e não consome RNG.
 *
 * Cada nó devolvido é um objeto NOVO (é nele que `sedeDe` é escrito, e escrever na base memorizada
 * vazaria de um cenário para o seguinte); a tupla `coord` é COMPARTILHADA com a base — ver a nota
 * de geometria em `montarRedeViaria`.
 */
export function marcarSedes(nos: readonly NoGrafo[], municipios: readonly Municipio[]): NoGrafo[] {
  const saida: NoGrafo[] = nos.map((n) => ({ id: n.id, coord: n.coord }));
  const tomados = new Set<number>();
  for (const m of municipios) {
    let melhor = -1;
    let menor = Number.POSITIVE_INFINITY;
    for (let i = 0; i < saida.length; i++) {
      if (tomados.has(i)) continue;
      const d = distanciaM(m.sedeCoord, saida[i]!.coord);
      if (d < menor) {
        menor = d;
        melhor = i;
      }
    }
    if (melhor < 0) {
      throw new Error(`A base viária não tem nós suficientes para marcar a sede de ${m.nome}.`);
    }
    tomados.add(melhor);
    saida[melhor]!.sedeDe = m.nome;
  }
  return saida;
}

/**
 * A rede de análise do cenário: o grafo viário REAL do OpenStreetMap (base congelada da Task 6),
 * com os dois campos que a nodificação não tinha como preencher.
 *
 *  - `municipios`: pelos VÉRTICES do traçado, com o `municipioDe` compartilhado de `gerarMalha.ts`
 *    (recaída no centroide mais próximo). O `municipioDe` local do gerador sintético, cuja recaída
 *    era "o último município visitado", morreu junto com ele: ali a resposta dependia da ordem de
 *    varredura, aqui depende só da geometria.
 *  - `declividadeMediaPct`: média do campo de relevo (Copernicus DEM congelado) em amostras a cada
 *    `PASSO_DECLIVIDADE_KM` ao longo do traçado, com o mínimo de 3 amostras para que um trecho curto
 *    não se resuma às pontas.
 *
 * Não sorteia nada: `carregarViaria()` lê artefato congelado e o relevo é dado. `origemSuperficie` PASSA
 * a viajar no segmento (Task 7): o cartão da rota declara se o revestimento é observado ou inferido (C-13)
 * e, com a seed padrão, o cenário vem do artefato SEM a base viária carregada (R-14), então a marca precisa
 * estar no próprio cenário. O agregado (22,6% inferida) segue em `cabecalhoViaria()`.
 *
 * GEOMETRIA COMPARTILHADA, e o limite exato disso. Os objetos de segmento e de nó são novos — é o
 * que permite escrever `municipios`, `declividadeMediaPct` e `sedeDe` sem tocar na base que
 * `carregarViaria()` memoriza, e é o que impede um cenário de vazar no outro pelos campos que o
 * cenário de fato escreve. Já a GEOMETRIA (`paths[0]` de cada trecho e `coord` de cada nó) é a
 * mesma da base: a polilinha não é copiada.
 *
 * É deliberado, e não descuido. Copiar os 317 mil vértices a cada geração acrescentaria ~25 MB de
 * heap por `Cenario` retido (de ~110 para ~135 MB, numa suíte já calibrada no teto de memória) e
 * décimos de segundo a um orçamento de 12,4 s em 15 s, para proteger contra uma escrita que
 * nenhum código faz: a geometria do `Cenario` é somente leitura em todo o app — ela é serializada
 * para o artefato e desenhada, nunca alterada. O contrato, então, é este, e não um mais forte:
 * **quem recebe esta rede pode escrever nos campos dos objetos, nunca dentro da geometria.**
 */
export function montarRedeViaria(
  municipios: readonly Municipio[],
  campo: CampoRelevo,
): { segmentos: SegmentoRotaBase[]; nos: NoGrafo[] } {
  const base = carregarViaria();
  const nos = marcarSedes(base.nos, municipios);
  const segmentos: SegmentoRotaBase[] = base.segmentos.map((s) => {
    const trajeto = s.paths[0]!;
    const amostras = amostrarAoLongo(trajeto, Math.max(3, Math.ceil(s.extensaoKm / PASSO_DECLIVIDADE_KM) + 1));
    let soma = 0;
    for (const p of amostras) soma += campo.declividadePct(p);
    const munis: string[] = [];
    for (const v of trajeto) {
      const nome = municipioDe(v, municipios);
      if (!munis.includes(nome)) munis.push(nome);
    }
    return {
      id: s.id,
      paths: [trajeto],
      noA: s.noA,
      noB: s.noB,
      municipios: munis,
      extensaoKm: s.extensaoKm,
      classeSuperficie: s.classeSuperficie,
      origemSuperficie: s.origemSuperficie,
      declividadeMediaPct: soma / amostras.length,
    };
  });
  return { segmentos, nos };
}

/**
 * Monta o cenário completo.
 *
 * ORDEM DE SORTEIO (C-5, carga estrutural): há UM sorteio no cenário inteiro, `gerarUpas`, e ele é o
 * único consumidor do `Rng`. Desde que a rede viária passou a ser a real do OpenStreetMap, tudo o
 * mais é dado congelado — municípios (IBGE), sedes (BC250), relevo (Copernicus DEM), viária (OSM) —
 * ou cálculo determinístico sobre ele. Mover `gerarUpas` em relação a qualquer outra etapa muda
 * todos os números do cenário; mover as outras entre si não muda nada, porque nenhuma toca no RNG.
 *
 * A SEQUÊNCIA DE CHAMADAS abaixo, que é outra coisa e não deve ser confundida com a de cima:
 * municípios -> relevo -> UPAs (sorteio) -> rede viária -> acesso -> grafo -> atribuição.
 * `montarRedeViaria` vem DEPOIS de `gerarUpas` porque `atribuirAcesso` precisa das duas, e não
 * porque a ordem entre elas importe.
 *
 * `gerarCenario` continua SÍNCRONA e pura; todo o I/O das bases congeladas está em `prepararBase()`,
 * que o chamador precisa ter aguardado antes (`repository.ts` no navegador, `gerarArtefato.mjs` no
 * build, `tests/setup.ts` na suíte). Sem isso os acessores da base lançam, em vez de recair em dado
 * vazio e produzir um cenário silenciosamente errado.
 */
export function gerarCenario(seed: number): Cenario {
  const rng = criarRng(seed);
  const municipios = montarMunicipios();
  const campoRelevo = criarCampoRelevo();
  const upasBase = gerarUpas(municipios, campoRelevo, rng);
  const { segmentos: segmentosBase, nos } = montarRedeViaria(municipios, campoRelevo);

  // `atribuirAcesso` devolve objetos novos (não toca em `upasBase`); `atribuirUpasASegmentos` então
  // MUTA essas cópias, preenchendo `tempoSedeMin`, e preenche os segmentos do grafo. É o único ponto
  // que reconcilia os dois estilos: depois da atribuição, o guarda de tipo abaixo confirma em tempo
  // de execução que nenhuma UPA ficou sem tempo, e só então o tipo passa de "com acesso" a `Upa`.
  const upasComAcesso = atribuirAcesso(upasBase, nos, segmentosBase);
  const grafo = construirGrafo(segmentosBase, nos);
  const atribuidas: UpaParaAtribuir[] = upasComAcesso;
  atribuirUpasASegmentos(grafo, atribuidas, municipios);
  if (!todasComTempoSede(atribuidas)) {
    const sem = atribuidas.filter((u) => typeof u.tempoSedeMin !== "number");
    throw new Error(`atribuirUpasASegmentos deixou ${sem.length} UPA(s) sem tempoSedeMin; primeira: ${sem[0]?.id}`);
  }

  return { seed, municipios, upas: atribuidas, segmentos: grafo.segmentos, nos, campoRelevo, geradoEm: GERADO_EM_REFERENCIA };
}
