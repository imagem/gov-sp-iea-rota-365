import { beforeAll, describe, expect, it } from "vitest";
import { cabecalhoRelevo, cabecalhoViaria, carregarViaria, prepararBase } from "../../src/data/geo/base";
import { ATRIBUICAO_COPERNICUS, ATRIBUICAO_OSM, INTRODUCAO, montarFicha, type EntradaProveniencia } from "../../src/ui/panels/provenienciaFicha";
import { renderizarFicha } from "../../src/ui/panels/ProvenienciaPanel";

const base = (o: Partial<EntradaProveniencia> = {}): EntradaProveniencia => ({
  seed: 20260928,
  cenario: { origem: "artefato-de-build", verificacao: "completa" },
  buildComDigest: true,
  altimetria: { fonte: "nenhuma", motivo: "Camada de relevo do Living Atlas não configurada nesta demonstração; relevo público disponível no lugar" },
  camadas: {
    municipios: { origem: "simulado" },
    rotas: { origem: "simulado" },
    upas: { origem: "simulado" },
    sedes: { origem: "simulado" },
  },
  hoje: new Date("2026-09-28"),
  ...o,
});

const linhasDe = (e: EntradaProveniencia): string[] => {
  const f = montarFicha(e);
  return [
    ...f.camadas.flatMap((c) => [c.nome, c.origem, c.geometria, c.producao, c.aviso ?? "", c.vintage.tipo === "lupa" ? "" : c.vintage.texto]),
    ...f.analises.flatMap((a) => [a.analise, a.nestaDemo, a.producao]),
    ...f.secoes.flatMap((s) => [s.titulo, ...s.itens]),
  ].filter((l) => l.length > 0);
};
const texto = (e = base()): string => linhasDe(e).join("\n");
const secao = (e: EntradaProveniencia, id: string): string => (montarFicha(e).secoes.find((s) => s.id === id)?.itens ?? []).join("\n");

describe("ficha de proveniência: tabela por camada (FR-110)", () => {
  it("lista as cinco camadas com origem, geometria, vintage e o que faria isso em produção", () => {
    const f = montarFicha(base());
    expect(f.camadas.map((c) => c.chave)).toEqual(["altimetria", "municipios", "rotas", "upas", "sedes"]);
    for (const c of f.camadas) {
      expect(c.origem).not.toBe("");
      expect(c.geometria).not.toBe("");
      expect(c.producao).not.toBe("");
    }
    expect(f.camadas.find((c) => c.chave === "rotas")?.producao).toContain("Network Analyst");
    expect(f.camadas.find((c) => c.chave === "altimetria")?.producao).toMatch(/Spatial Analyst \/ Image Analyst/);
    // As propriedades têm geometria REAL (CAR/SICAR, D-062) e produção simulada; o rótulo diz as duas coisas.
    expect(f.camadas.find((c) => c.chave === "upas")?.origem).toMatch(/geometria real \(CAR\/SICAR\).*simulada/);
    for (const k of ["municipios", "rotas", "sedes"]) expect(f.camadas.find((c) => c.chave === k)?.origem).toMatch(/público real/);
  });

  it("origem vem de resolverCamada: simulado/externo, e o aviso de recusa aparece", () => {
    const e = base({ camadas: { ...base().camadas, upas: { origem: "simulado", aviso: 'Camada "upas": dado externo recusado (x); em uso o dado simulado.' } } });
    const upas = montarFicha(e).camadas.find((c) => c.chave === "upas");
    expect(upas?.origem).toMatch(/CAR\/SICAR/);
    expect(upas?.aviso).toContain("recusado");
    const ext = montarFicha(base({ camadas: { ...base().camadas, sedes: { origem: "externo" } } })).camadas.find((c) => c.chave === "sedes");
    expect(ext?.origem).toBe("externo");
    expect(ext?.geometria).not.toMatch(/sintétic/i);
  });

  it("camada de produção carrega o vintage calculado contra a data informada (C-2)", () => {
    const f = montarFicha(base({ hoje: new Date("2030-01-01") }));
    const upas = f.camadas.find((c) => c.chave === "upas")!;
    expect(upas.vintage).toEqual({ tipo: "lupa", rotulo: "LUPA 2016/17 · 13 anos de defasagem" });
  });

  it("antes do cenário resolver, as camadas ainda não conhecidas dizem que aguardam, sem inventar origem", () => {
    const { cenario: _semCenario, ...resto } = base();
    const f = montarFicha({ ...resto, camadas: { municipios: { origem: "simulado" } } });
    expect(f.camadas.find((c) => c.chave === "municipios")?.origem).toMatch(/público real/);
    expect(f.camadas.find((c) => c.chave === "upas")?.origem).toMatch(/aguardando/i);
  });

  it("as quatro análises apontam a capacidade ArcGIS de produção (FR-113)", () => {
    const a = montarFicha(base()).analises;
    const por = (nome: RegExp) => a.find((x) => nome.test(x.analise))?.producao ?? "";
    expect(por(/roteiriza/i)).toBe("ArcGIS Network Analyst");
    expect(por(/isócron/i)).toBe("ArcGIS Network Analyst (Service Area)");
    expect(por(/cluster|agrup/i)).toBe("ArcGIS Spatial Statistics");
    expect(por(/eleva|altimetr/i)).toBe("ArcGIS Spatial Analyst / Image Analyst");
  });

  it("a análise de isócronas não diz mais 'não disponível' (o painel Cobertura de serviços a entrega); agrupamentos continuam dizendo", () => {
    const a = montarFicha(base()).analises;
    const nesta = (nome: RegExp) => a.find((x) => nome.test(x.analise))?.nestaDemo ?? "";
    expect(nesta(/isócron/i)).not.toMatch(/ainda não dispon/i);
    expect(nesta(/isócron/i)).toContain("Cobertura de serviços");
    expect(nesta(/cluster|agrup/i)).toMatch(/ainda não dispon/i);
  });
});

describe("ficha de proveniência: camadas reais (C-13, C-14)", () => {
  beforeAll(() => prepararBase());

  it("declara a origem real de cada camada que deixou de ser sintética", () => {
    const t = texto();
    expect(t).toContain("OpenStreetMap");
    expect(t).toContain("ODbL");
    expect(t).toContain("BC250");
    expect(t).toContain("Copernicus");
  });

  it("não afirma mais a malha Voronoi, que deixou de existir", () => {
    expect(texto()).not.toContain("Voronoi");
  });

  it("continua declarando que a produção por propriedade é sintética", () => {
    // O LUPA não publica geometria por UPA (§5.3 da spec); isto não pode desaparecer da ficha.
    expect(texto()).toContain("LUPA 2016/17");
    expect(texto().toLowerCase()).toContain("simulad");
    expect(secao(base(), "base-real")).toMatch(/Produção por propriedade SIMULADA/);
    // A geometria é real e AUTODECLARADA (D-062); a produção, a cadeia, o valor e os equipamentos são simulados sobre ela.
    const geometria = montarFicha(base()).camadas.find((c) => c.chave === "upas")?.geometria ?? "";
    expect(geometria).toMatch(/^Real: limites de 15\.361 imóveis rurais do CAR\/SICAR/);
    expect(geometria).toMatch(/AUTODECLARADO e não certificado/);
    expect(geometria).toMatch(/SIMULADOS/);
    expect(geometria).not.toMatch(/Sintética|Nenhuma propriedade é real/);
  });

  const item = (inicio: string): string => {
    const it = (montarFicha(base()).secoes.find((x) => x.id === "base-real")?.itens ?? []).find((x) => x.startsWith(inicio));
    expect(it, `item "${inicio}" da seção base-real`).toBeDefined();
    return it!;
  };
  const camada = (k: string): string => montarFicha(base()).camadas.find((c) => c.chave === k)!.geometria;

  it("cada camada real traz fonte, escala ou CRS, data e licença, presas à camada certa", () => {
    const via = cabecalhoViaria();
    expect(via.atribuicao).toBe(ATRIBUICAO_OSM);
    const rotas = camada("rotas");
    const osm = item("Malha viária");
    for (const t of [rotas, osm]) {
      expect(t).toContain(via.extraidoEm);
      expect(t).toContain("ODbL 1.0");
    }
    expect(rotas).toContain("EPSG:4326");
    expect(osm).toContain(via.crs);
    expect(osm).toContain(via.atribuicao);

    const rel = cabecalhoRelevo();
    expect(rel.atribuicao).toBe(ATRIBUICAO_COPERNICUS);
    const relevo = item("Relevo");
    expect(relevo).toContain(rel.atribuicao);
    expect(relevo).toContain(rel.extraidoEm);
    expect(relevo).toContain(rel.crs);
    expect(relevo).toContain("GLO-30");
    expect(relevo).toContain("357 a 611 m");
    expect(relevo).toContain("11,96%");

    const sedes = camada("sedes");
    const sedesItem = item("Sedes urbanas");
    for (const t of [sedes, sedesItem]) {
      expect(t).toContain("lml_posic_geo_localidade_p");
      expect(t).toContain("1:250.000");
      expect(t).toContain("2026-10-07");
    }
    expect(camada("municipios")).toContain("IBGE");
  });

  it("o revestimento inferido bate com o cabeçalho e o Cascalho é declarado à parte, com o número calculado nos dados", () => {
    const { observada, inferida } = cabecalhoViaria().superficie;
    expect(observada).toBe(22029);
    expect(inferida).toBe(6438);
    expect(observada + inferida).toBe(28467);
    expect(carregarViaria().segmentos.length).toBe(observada + inferida);
    expect((100 * inferida) / (observada + inferida)).toBeCloseTo(22.6, 1);
    const rev = item("Revestimento INFERIDO");
    expect(rev).toContain("22,6%");
    expect(rev).toContain("6.438 de 28.467");
    expect(rev).toContain("22.029 são observados");
    expect(camada("rotas")).toContain("28.467 trechos");

    // Cascalho: a fração de inferidos é calculada nos segmentos, não copiada do texto.
    const cascalho = carregarViaria().segmentos.filter((x) => x.classeSuperficie === "Cascalho");
    const inf = cascalho.filter((x) => x.origemSuperficie === "inferida").length;
    const obs = cascalho.length - inf;
    expect(obs).toBe(6);
    expect((100 * inf) / cascalho.length).toBeCloseTo(99.85, 2);
    const c = item("Cascalho é quase todo inferido");
    expect(c).toContain("99,85%");
    expect(c).toContain("cerca de 6 trechos");
    expect(c).toMatch(/Cascalho significa via unclassified/);
  });

  it("a rede é só rural e a ficha diz o que isso custa; sedes, F4 e inalcançáveis têm a sua ressalva", () => {
    const b = secao(base(), "base-real");
    expect(b).toMatch(/excluídas residential e service/);
    expect(b).toMatch(/não representa a circulação dentro das cidades/);
    expect(b).toMatch(/21 das 24 coordenadas têm só 3 casas decimais/);
    expect(b).toMatch(/0,18% das UPAs \(28 de 15\.361\)/);
    expect(b).toMatch(/AUTODECLARADO e NÃO certificado/);
    expect(b).toMatch(/713 propriedades têm mais de 20%/);
    expect(b).toMatch(/F4 nunca é atingido/);
    expect(b).not.toMatch(/distingue a classe de superfície mais/);
    expect(b).not.toMatch(/única ligação/);
    expect(b).toMatch(/A causa não foi medida no nível de propriedade/);
  });

  it("D-016 cita a cauda real e D-017 diz que o eps de Grande foi recalibrado sobre os imóveis reais", () => {
    const l = secao(base(), "limitacoes");
    expect(l).toMatch(/6\.243 m/);
    expect(l).toMatch(/7\.000 m/);
    expect(l).toMatch(/recalibrado de 3 km para 2,5 km/);
    expect(l).not.toMatch(/não foi recalibrado/);
  });
});

describe("ficha de proveniência: cenário e verificação", () => {
  it("mostra a origem do cenário", () => {
    expect(secao(base(), "cenario")).toMatch(/gerado no build/i);
    expect(secao(base({ cenario: { origem: "gerado-no-navegador" } }), "cenario")).toMatch(/gerado no navegador/i);
  });

  it("'completa' SEM digest de build não afirma build verificado, e diz que a conferência foi pulada", () => {
    const t = secao(base({ buildComDigest: false }), "cenario");
    expect(t).toMatch(/pulad/i);
    expect(t).toMatch(/completa.*não significa/i);
    expect(t).not.toMatch(/build (foi )?verificad/i);
  });

  it("'completa' COM digest de build declara as duas conferências separadamente", () => {
    const t = secao(base({ buildComDigest: true }), "cenario");
    expect(t).toMatch(/hash do corpo/i);
    expect(t).toMatch(/digest deste build/i);
    expect(t).not.toMatch(/pulad/i);
  });

  it("'sem-hash-de-corpo' diz que o corpo não foi conferido", () => {
    const t = secao(base({ cenario: { origem: "artefato-de-build", verificacao: "sem-hash-de-corpo" } }), "cenario");
    expect(t).toMatch(/crypto\.subtle/);
    expect(t).toMatch(/corpo.*não foi conferido/i);
  });

  it("cenário gerado no navegador não alega verificação de artefato", () => {
    const t = secao(base({ cenario: { origem: "gerado-no-navegador" } }), "cenario");
    expect(t).toMatch(/nenhum artefato foi verificado/i);
  });

  it("o texto de reprodutibilidade deriva da ORIGEM da sessão, não da seed (sem contradição interna)", () => {
    const art = secao(base(), "cenario");
    expect(art).toMatch(/esta sessão usa o artefato gerado no build/i);
    expect(art).not.toMatch(/gerou o cenário no navegador/i);

    // Fallback com a seed padrão: o painel já disse "gerado no navegador"; não pode dizer "gerado no build" para esta sessão.
    const fallback = secao(base({ cenario: { origem: "gerado-no-navegador" } }), "cenario");
    expect(fallback).toMatch(/gerado no navegador/i);
    expect(fallback).toMatch(/esta sessão gerou o cenário no navegador/i);
    expect(fallback).toMatch(/mesmo sendo a seed padrão/i);
    expect(fallback).toMatch(/0,2%/);
    expect(fallback).not.toMatch(/esta sessão usa o artefato/i);
    expect(fallback).not.toMatch(/é gerado no build/i);

    const alt = secao(base({ seed: 7, cenario: { origem: "gerado-no-navegador" } }), "cenario");
    expect(alt).toMatch(/seed 7/);
    expect(alt).toMatch(/esta sessão gerou o cenário no navegador/i);
    expect(alt).toMatch(/0,2%/);
  });

  it("o ramo do artefato só afirma conferência quando hash do corpo E digest do build foram conferidos", () => {
    const completa = secao(base({ buildComDigest: true }), "cenario");
    expect(completa).toMatch(/foram feitas nesta sessão/);
    const semDigest = secao(base({ buildComDigest: false }), "cenario");
    const semHash = secao(base({ cenario: { origem: "artefato-de-build", verificacao: "sem-hash-de-corpo" } }), "cenario");
    for (const t of [semDigest, semHash]) {
      expect(t).toMatch(/não fez a verificação completa/);
      expect(t).not.toMatch(/foram feitas nesta sessão/);
    }
    // Nunca sugere validação pela suíte de testes para o artefato desta sessão.
    for (const t of [completa, semDigest, semHash]) expect(t).not.toMatch(/validados pela suíte/i);
  });

  it("nenhuma combinação de origem afirma 'build' e 'navegador' como origem desta sessão ao mesmo tempo", () => {
    for (const origem of ["artefato-de-build", "gerado-no-navegador"] as const) {
      for (const seed of [20260928, 7]) {
        const t = secao(base({ seed, cenario: { origem } }), "cenario");
        const diz = { build: /esta sessão usa o artefato/i.test(t), navegador: /esta sessão gerou o cenário no navegador/i.test(t) };
        expect(diz.build && diz.navegador).toBe(false);
        expect(origem === "artefato-de-build" ? diz.build : diz.navegador).toBe(true);
      }
    }
  });
});

describe("ficha de proveniência: altimetria", () => {
  it("'carregada-sem-verificar' é declarada como NÃO verificada e não vira living-atlas", () => {
    const t = secao(base({ altimetria: { fonte: "carregada-sem-verificar" } }), "altimetria");
    expect(t).toMatch(/não verificada/i);
    expect(t).not.toMatch(/vista da camada foi criada/i);
  });

  it("'living-atlas' só afirma que a vista foi criada, não que os tiles desenharam", () => {
    const t = secao(base({ altimetria: { fonte: "living-atlas" } }), "altimetria");
    expect(t).toMatch(/vista da camada foi criada/i);
    expect(t).toMatch(/não prova que os tiles/i);
  });

  it("hillshade público e 'nenhuma' trazem o motivo em pt-BR", () => {
    expect(secao(base({ altimetria: { fonte: "hillshade-publico", motivo: "M1" } }), "altimetria")).toContain("M1");
    expect(secao(base({ altimetria: { fonte: "nenhuma", motivo: "M2" } }), "altimetria")).toContain("M2");
  });

  it("nos quatro estados a análise altimétrica é declarada como atributo pré-computado (do Copernicus DEM real)", () => {
    for (const fonte of ["living-atlas", "carregada-sem-verificar", "hillshade-publico", "nenhuma"] as const) {
      expect(secao(base({ altimetria: { fonte } }), "altimetria")).toMatch(/pré-computad/i);
    }
  });
});

describe("ficha de proveniência: limitações do dado sintético", () => {
  const t = secao(base(), "limitacoes");
  it("malha municipal e sedes reais (D-004, D-006), sem a compressão do Voronoi", () => {
    expect(t).not.toMatch(/Voronoi/);
    expect(t).not.toMatch(/±~2 km/);
    expect(t).toMatch(/92 a 808 km²/);
    expect(t).toMatch(/8,8/);
    expect(t).not.toMatch(/dois terços/);
    expect(t).toMatch(/codIbge/);
  });
  it("o número de propriedades é o dos imóveis do CAR, e não mais derivado da densidade do LUPA (D-062, revê D-007)", () => {
    expect(t).toMatch(/15\.361/);
    expect(t).toMatch(/7\.538 km²/);
    expect(t).toMatch(/88,8%/);
    expect(t).toMatch(/D-007, aposentado/);
    expect(t).not.toMatch(/10\.199|147%/);
  });
  it("piso de 507 UPAs por cadeia como demonstrabilidade, não fidelidade (D-009)", () => {
    expect(t).toMatch(/507/);
    expect(t).toMatch(/não é uma afirmação de fidelidade/i);
    expect(t).not.toMatch(/337/);
  });
  it("valor em reais e não toneladas (D-008), com a calibração do SIDRA adiada", () => {
    expect(t).toMatch(/valor da produção \(R\$\)/);
    expect(t).toMatch(/SIDRA/);
  });
  it("distância máxima à rota: 6.243 m na rede real sobre os limites reais do CAR (D-016)", () => {
    expect(t).toMatch(/D-016/);
    expect(t).toMatch(/6\.243 m/);
    expect(t).toMatch(/mediana de 270 m/);
    expect(t).not.toMatch(/6\.555 m/);
  });
  it("tempoSedeMin subestimado (D-013)", () => {
    expect(t).toMatch(/tempoSedeMin/);
    expect(t).toMatch(/subestimad/i);
    expect(t).toMatch(/1\.949 m/);
    expect(t).toMatch(/mediana de 207/);
    expect(t).toMatch(/p95 de 820/);
    expect(t).toMatch(/não foram remedidos na rede real/);
  });
});

describe("frase de abertura", () => {
  it("não afirma que TODO dado é simulado: distingue negócio, relevo real e nomes públicos", () => {
    expect(INTRODUCAO).not.toMatch(/todo dado/i);
    expect(INTRODUCAO).toMatch(/dados de negócio.*são simulados/i);
    expect(INTRODUCAO).toMatch(/relevo.*serviço externo real.*só para leitura visual/i);
    expect(INTRODUCAO).toMatch(/nomes de municípios e sedes são públicos/i);
    expect(INTRODUCAO).toMatch(/malha viária.*dados públicos reais/i);
  });
});

describe("ficha renderizada (DOM)", () => {
  it("usa tabelas nativas com legenda e cabeçalhos de coluna, e tudo que a ficha monta aparece na tela", () => {
    const raiz = renderizarFicha(base());
    const tabelas = raiz.querySelectorAll("table");
    expect(tabelas.length).toBe(2);
    for (const tb of tabelas) {
      expect(tb.querySelector("caption")?.textContent).toBeTruthy();
      expect(tb.querySelectorAll("thead th[scope='col']").length).toBeGreaterThanOrEqual(3);
    }
    expect(raiz.textContent).toContain("O que faria isso em produção");
    expect(raiz.textContent).toContain("ArcGIS Network Analyst (Service Area)");
    expect(raiz.querySelector("iea-vintage-chip")).not.toBeNull();
    for (const linha of linhasDe(base())) expect(raiz.textContent).toContain(linha);
  });
});
