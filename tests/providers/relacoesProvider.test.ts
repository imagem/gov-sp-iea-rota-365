import { describe, expect, it } from "vitest";
import {
  LIMITE_ARESTAS_POR_CONSULTA,
  criarFonteEnterprise,
  criarFonteLocal,
  noDeLinha,
  type Consultar,
} from "../../src/providers/relacoesProvider";

// A fonte da página Relações (D-061): a vizinhança de um nó, lida das tabelas publicadas no Enterprise ou, em
// desenvolvimento, dos CSV locais. Nunca lança: falha vira { ok: false, motivo } e a página anuncia (C-21).

const CFG = { nosUrl: "https://s/nos/FeatureServer/0", arestasUrl: "https://s/arestas/FeatureServer/0" };

const NOS_CSV = `id,tipo,rotulo,nPropriedades,valorRS,lon,lat,municipio,cadeia,classePorte,faixaTempo,altitudeM,nEquipamentos,areaTotalHa,areaProducaoHa,extensaoKm,trechos
CAD-leite,Cadeia,Leite,2,300,,,,,,,,,,,,
COR-1,Corredor,Tanabi · 3 km,2,300,,,,,,,,,,,3,SEG-1;SEG-2
REG,Regional,Regional CATI-SJRP,2,300,,,,,,,,,,,,
UPA-1,Propriedade,UPA-1,1,100,-49.6,-20.6,Tanabi,leite,Pequena,0-15,450,2,10,5,,
UPA-2,Propriedade,UPA-2,1,200,-49.7,-20.7,Tanabi,leite,Grande,30-60,520,9,80,60,,
`;
const ARESTAS_CSV = `origem,destino,tipo,peso
CAD-leite,COR-1,ESCOA_POR,2
CAD-leite,UPA-1,PRODUZIDA_POR,100
CAD-leite,UPA-2,PRODUZIDA_POR,200
COR-1,UPA-1,ATENDE,100
COR-1,UPA-2,ATENDE,200
REG,CAD-leite,CONTEM,300
`;

/** Lê os CSV acima como se fossem as tabelas do servidor e responde ao `where` que a fonte manda. */
function servidorFalso(opcoes: { pagina?: number; falha?: Error } = {}): { consultar: Consultar; chamadas: string[] } {
  const parse = (csv: string) => {
    const [cab, ...linhas] = csv.trim().split("\n");
    const cols = cab!.split(",");
    return linhas.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i]!, v === "" ? null : Number.isNaN(Number(v)) ? v : Number(v)])));
  };
  const nos = parse(NOS_CSV);
  const arestas = parse(ARESTAS_CSV);
  const chamadas: string[] = [];
  const consultar: Consultar = async (url, where, inicio, quantos) => {
    chamadas.push(`${url.includes("arestas") ? "arestas" : "nos"} ${where} ${inicio}`);
    if (opcoes.falha) throw opcoes.falha;
    const pagina = Math.min(quantos, opcoes.pagina ?? quantos);
    let linhas: Record<string, unknown>[];
    const eq = /origem = '([^']+)' OR destino = '([^']+)'/.exec(where);
    if (eq) linhas = arestas.filter((a) => a["origem"] === eq[1] || a["destino"] === eq[1]);
    else {
      const ids = [...where.matchAll(/'([^']+)'/g)].map((m) => m[1]);
      linhas = nos.filter((n) => ids.includes(String(n["id"])));
    }
    const fatia = linhas.slice(inicio, inicio + pagina);
    return { linhas: fatia, excedeu: inicio + pagina < linhas.length };
  };
  return { consultar, chamadas };
}

describe("fonte Enterprise", () => {
  it("traz o centro, os vizinhos e as arestas dos dois sentidos", async () => {
    const { consultar } = servidorFalso();
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("CAD-leite");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.centro.tipo).toBe("Cadeia");
    expect(r.valor.arestas).toHaveLength(4);
    expect([...r.valor.nos.keys()].sort()).toEqual(["CAD-leite", "COR-1", "REG", "UPA-1", "UPA-2"]);
    expect(r.valor.nos.get("UPA-2")!.valorRS).toBe(200);
    expect(r.valor.nos.get("UPA-2")!.classePorte).toBe("Grande");
    expect(r.valor.nos.get("CAD-leite")!.lon).toBeNull();
    expect(r.valor.truncada).toBe(false);
  });

  it("pede ordem estável nas arestas (origem, tipo, destino): sem ela, uma página pode repetir ou pular linhas", async () => {
    const ordens: (readonly string[])[] = [];
    const base = servidorFalso({ pagina: 1 }).consultar;
    const consultar: Consultar = async (url, where, inicio, quantos, ordem) => {
      if (url.includes("arestas")) ordens.push(ordem);
      return base(url, where, inicio, quantos, ordem);
    };
    await criarFonteEnterprise(CFG, consultar).vizinhanca("CAD-leite");
    expect(ordens.length).toBeGreaterThan(1);
    for (const o of ordens) expect(o).toEqual(["origem", "tipo", "destino"]);
  });

  it("pagina até não exceder", async () => {
    const { consultar, chamadas } = servidorFalso({ pagina: 1 });
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("CAD-leite");
    expect(r.ok && r.valor.arestas.length).toBe(4);
    expect(chamadas.filter((c) => c.startsWith("arestas"))).toHaveLength(4);
  });

  it("corta em LIMITE_ARESTAS_POR_CONSULTA e marca truncada", async () => {
    const consultar: Consultar = async (url, _where, inicio, quantos) => {
      if (url.includes("arestas")) {
        const linhas = Array.from({ length: quantos }, (_, i) => ({ origem: "REG", destino: `UPA-${inicio + i}`, tipo: "CONTEM", peso: 1 }));
        return { linhas, excedeu: true };
      }
      return { linhas: [{ id: "REG", tipo: "Regional", rotulo: "R", nPropriedades: 1, valorRS: 1 }], excedeu: false };
    };
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("REG");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.arestas).toHaveLength(LIMITE_ARESTAS_POR_CONSULTA);
    expect(r.valor.truncada).toBe(true);
  });

  it("consulta nós em lotes de 500", async () => {
    const chamadasNos: string[] = [];
    const consultar: Consultar = async (url, where) => {
      if (url.includes("arestas")) {
        const linhas = Array.from({ length: 1200 }, (_, i) => ({ origem: "REG", destino: `UPA-${i}`, tipo: "CONTEM", peso: 1 }));
        return { linhas, excedeu: false };
      }
      chamadasNos.push(where);
      const ids = [...where.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
      return { linhas: ids.map((id) => ({ id, tipo: id === "REG" ? "Regional" : "Propriedade", rotulo: id, nPropriedades: 1, valorRS: 1 })), excedeu: false };
    };
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("REG");
    expect(r.ok).toBe(true);
    expect(chamadasNos).toHaveLength(3);
    for (const w of chamadasNos) expect([...w.matchAll(/'/g)].length / 2).toBeLessThanOrEqual(500);
  });

  it("id com aspas devolve ok:false e não consulta", async () => {
    const { consultar, chamadas } = servidorFalso();
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("x' OR 1=1");
    expect(r).toEqual({ ok: false, motivo: "id inválido" });
    expect(chamadas).toEqual([]);
  });

  it("erro do SDK vira ok:false, sem lançar", async () => {
    const { consultar } = servidorFalso({ falha: new Error("Token expirado") });
    const r = await criarFonteEnterprise(CFG, consultar).vizinhanca("CAD-leite");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toMatch(/Token expirado/);
  });

  it("id inexistente devolve ok:false 'nó não encontrado'", async () => {
    const { consultar } = servidorFalso();
    expect(await criarFonteEnterprise(CFG, consultar).vizinhanca("CAD-nada")).toEqual({ ok: false, motivo: "nó não encontrado" });
  });
});

describe("fonte local (só em desenvolvimento)", () => {
  const baixar = async (caminho: string): Promise<string> => (caminho.endsWith("nos.csv") ? NOS_CSV : ARESTAS_CSV);

  it("devolve a mesma vizinhança que o modo enterprise para o mesmo conteúdo", async () => {
    const local = await criarFonteLocal(baixar).vizinhanca("CAD-leite");
    const remota = await criarFonteEnterprise(CFG, servidorFalso().consultar).vizinhanca("CAD-leite");
    expect(local.ok && remota.ok).toBe(true);
    if (!local.ok || !remota.ok) return;
    const ordenar = <T extends { origem: string; destino: string; tipo: string }>(a: readonly T[]) =>
      [...a].sort((x, y) => `${x.origem}${x.tipo}${x.destino}`.localeCompare(`${y.origem}${y.tipo}${y.destino}`));
    expect(ordenar(local.valor.arestas)).toEqual(ordenar(remota.valor.arestas));
    expect(new Map([...local.valor.nos].sort())).toEqual(new Map([...remota.valor.nos].sort()));
  });

  it("baixa os CSV uma vez só", async () => {
    const pedidos: string[] = [];
    const fonte = criarFonteLocal(async (c) => {
      pedidos.push(c);
      return baixar(c);
    });
    await fonte.vizinhanca("CAD-leite");
    await fonte.vizinhanca("COR-1");
    expect(pedidos.sort()).toEqual(["arestas.csv", "nos.csv"]);
  });

  it("falha ao baixar vira ok:false", async () => {
    const r = await criarFonteLocal(async () => {
      throw new Error("404");
    }).vizinhanca("REG");
    expect(r.ok).toBe(false);
  });
});

describe("noDeLinha", () => {
  it("lê as coordenadas das colunas publicadas 'leste' e 'norte' (em qualquer caixa)", () => {
    const n = noDeLinha({ ID: "UPA-1", TIPO: "Propriedade", ROTULO: "UPA-1", LESTE: -49.5, NORTE: "-20.5" })!;
    expect(n.lon).toBe(-49.5);
    expect(n.lat).toBe(-20.5);
  });
});
