import { describe, expect, it } from "vitest";
import {
  decodeImportFile,
  localToUtc,
  parseCsvTable,
  parseImportDateTime,
  parseWhatsappExport,
  splitTags,
} from "./import-file.ts";

describe("decodeImportFile", () => {
  it("lê UTF-8 e tira o BOM", () => {
    const bytes = new TextEncoder().encode("\uFEFFnome;telefone\nJoão;51900000001");
    expect(decodeImportFile(bytes)).toEqual({
      text: "nome;telefone\nJoão;51900000001",
      encoding: "utf-8",
    });
  });

  it("cai para Windows-1252 quando o arquivo não é UTF-8 (planilha salva no Excel)", () => {
    // "Conceição" em Windows-1252: ç = 0xE7, ã = 0xE3
    const bytes = new Uint8Array([0x43, 0x6f, 0x6e, 0x63, 0x65, 0x69, 0xe7, 0xe3, 0x6f]);
    expect(decodeImportFile(bytes)).toEqual({ text: "Conceição", encoding: "windows-1252" });
  });
});

describe("parseCsvTable", () => {
  it("descobre o separador ; e numera as linhas do arquivo", () => {
    const t = parseCsvTable("nome;telefone\nAna Teste;51900000001\n\nBia Teste;51900000002\n");
    expect(t.delimiter).toBe(";");
    expect(t.headers).toEqual(["nome", "telefone"]);
    expect(t.rows).toEqual([
      { line: 2, cells: ["Ana Teste", "51900000001"] },
      { line: 4, cells: ["Bia Teste", "51900000002"] },
    ]);
  });

  it("aceita vírgula, aspas, aspas duplicadas e quebra de linha dentro da célula", () => {
    const t = parseCsvTable(
      'nome,observações\r\n"Silva, Ana","disse ""oi""\r\nduas linhas"\r\nBia,ok\r\n',
    );
    expect(t.delimiter).toBe(",");
    expect(t.rows).toEqual([
      { line: 2, cells: ["Silva, Ana", 'disse "oi"\nduas linhas'] },
      { line: 4, cells: ["Bia", "ok"] },
    ]);
  });

  it("arquivo vazio devolve tabela sem cabeçalho", () => {
    expect(parseCsvTable("")).toEqual({ delimiter: ",", headers: [], rows: [] });
  });
});

describe("splitTags", () => {
  it("separa por vírgula, ponto e vírgula ou barra, sem repetir", () => {
    expect(splitTags(" vip, botox ; vip | retorno ")).toEqual(["vip", "botox", "retorno"]);
    expect(splitTags("")).toEqual([]);
  });
});

describe("localToUtc", () => {
  it("converte o horário de Brasília para UTC", () => {
    const at = localToUtc(
      { year: 2026, month: 12, day: 27, hour: 14, minute: 5, second: 0 },
      "America/Sao_Paulo",
    );
    expect(at.toISOString()).toBe("2026-12-27T17:05:00.000Z");
  });

  it("respeita o horário de verão antigo e outro fuso", () => {
    const verao = { year: 2018, month: 12, day: 27, hour: 14, minute: 5, second: 0 };
    expect(localToUtc(verao, "America/Sao_Paulo").toISOString()).toBe("2018-12-27T16:05:00.000Z");
    const manaus = { year: 2026, month: 12, day: 27, hour: 14, minute: 5, second: 0 };
    expect(localToUtc(manaus, "America/Manaus").toISOString()).toBe("2026-12-27T18:05:00.000Z");
  });

  it("converte 50 mil horários sem travar (arquivo grande no limite)", () => {
    const start = performance.now();
    for (let i = 0; i < 50_000; i++) {
      localToUtc(
        { year: 2026, month: 1, day: 1 + (i % 28), hour: i % 24, minute: i % 60, second: 0 },
        "America/Sao_Paulo",
      );
    }
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("dá o mesmo instante que a conta direta perto de cada troca de horário", () => {
    const formatters = new Map<string, Intl.DateTimeFormat>();
    const direct = (d: Parameters<typeof localToUtc>[0], timeZone: string) => {
      const f =
        formatters.get(timeZone) ??
        new Intl.DateTimeFormat("en-US", {
          timeZone,
          hourCycle: "h23",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
      formatters.set(timeZone, f);
      const offset = (at: number) => {
        const p = Object.fromEntries(f.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
        const asUtc = Date.UTC(
          Number(p.year),
          Number(p.month) - 1,
          Number(p.day),
          Number(p.hour),
          Number(p.minute),
          Number(p.second),
        );
        return Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60_000);
      };
      const guess = Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second);
      return new Date(guess - offset(guess - offset(guess) * 60_000) * 60_000).toISOString();
    };
    const trocas: [string, number, number, number][] = [
      ["America/Sao_Paulo", 2018, 11, 3],
      ["America/Sao_Paulo", 2019, 2, 16],
      ["America/Sao_Paulo", 1913, 12, 31],
      ["America/New_York", 2026, 3, 7],
      ["America/New_York", 2026, 10, 31],
      ["Australia/Lord_Howe", 2026, 4, 4],
      ["Australia/Lord_Howe", 2026, 10, 3],
      ["Asia/Kathmandu", 1985, 12, 31],
    ];
    for (let volta = 0; volta < 2; volta++) {
      for (const [zone, year, month, day] of trocas) {
        for (let m = 0; m < 48 * 60; m += 7) {
          const at = new Date(Date.UTC(year, month - 1, day, 12, m, m % 60));
          const d = {
            year: at.getUTCFullYear(),
            month: at.getUTCMonth() + 1,
            day: at.getUTCDate(),
            hour: at.getUTCHours(),
            minute: at.getUTCMinutes(),
            second: at.getUTCSeconds(),
          };
          expect(localToUtc(d, zone).toISOString(), `${zone} ${at.toISOString()}`).toBe(
            direct(d, zone),
          );
        }
      }
    }
  });

  it("converte 50 mil horários espalhados por anos em menos de 1 segundo", () => {
    const start = performance.now();
    for (let i = 0; i < 50_000; i++) {
      const at = new Date(Date.UTC(2021, 0, 1) + i * 53 * 60_000);
      localToUtc(
        {
          year: at.getUTCFullYear(),
          month: at.getUTCMonth() + 1,
          day: at.getUTCDate(),
          hour: at.getUTCHours(),
          minute: at.getUTCMinutes(),
          second: 0,
        },
        "America/Sao_Paulo",
      );
    }
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("parseImportDateTime", () => {
  const tz = "America/Sao_Paulo";
  it("aceita o formato do Postgres com fuso", () => {
    expect(parseImportDateTime("2026-12-20 14:05:32.123456-03", tz)?.toISOString()).toBe(
      "2026-12-20T17:05:32.123Z",
    );
    expect(parseImportDateTime("2026-12-20T17:05:32Z", tz)?.toISOString()).toBe(
      "2026-12-20T17:05:32.000Z",
    );
  });

  it("sem fuso, entende como horário local; aceita dia/mês/ano", () => {
    expect(parseImportDateTime("2026-12-20 14:05", tz)?.toISOString()).toBe(
      "2026-12-20T17:05:00.000Z",
    );
    expect(parseImportDateTime("20/12/2026 14:05:09", tz)?.toISOString()).toBe(
      "2026-12-20T17:05:09.000Z",
    );
  });

  it("data impossível ou texto solto devolve null", () => {
    expect(parseImportDateTime("31/02/2026 10:00", tz)).toBeNull();
    expect(parseImportDateTime("ontem", tz)).toBeNull();
  });
});

describe("parseWhatsappExport", () => {
  it("Android: mensagens, várias linhas, avisos do sistema, mídia oculta e mensagem editada", () => {
    const text = [
      "27/12/2026 14:00 - As mensagens e as chamadas são protegidas com a criptografia de ponta a ponta.",
      "27/12/2026 14:05 - Maria Teste: Oi, tudo bem?",
      "Queria saber o preço",
      "",
      "do botox",
      "27/12/2026 14:06 - Clínica Teste: <Mídia oculta>",
      "27/12/26 14:07 - Clínica Teste: Posso te ligar? <Esta mensagem foi editada>",
      "27/12/2026 14:08 - Maria Teste: Mensagem apagada",
    ].join("\n");
    const r = parseWhatsappExport(text);
    expect(r.authors).toEqual(["Maria Teste", "Clínica Teste"]);
    expect(r.system).toBe(2);
    expect(r.invalid).toEqual([]);
    expect(r.entries).toEqual([
      {
        line: 2,
        author: "Maria Teste",
        at: { year: 2026, month: 12, day: 27, hour: 14, minute: 5, second: 0 },
        text: "Oi, tudo bem?\nQueria saber o preço\n\ndo botox",
        media: false,
      },
      {
        line: 6,
        author: "Clínica Teste",
        at: { year: 2026, month: 12, day: 27, hour: 14, minute: 6, second: 0 },
        text: "",
        media: true,
      },
      {
        line: 7,
        author: "Clínica Teste",
        at: { year: 2026, month: 12, day: 27, hour: 14, minute: 7, second: 0 },
        text: "Posso te ligar?",
        media: false,
      },
    ]);
  });

  it("iPhone: colchetes, segundos, marca invisível e mídia anexada", () => {
    const text = [
      "[27/12/2026, 14:00:01] Maria Teste: \u200EAs mensagens e as chamadas são protegidas com a criptografia de ponta a ponta.",
      "[27/12/2026, 14:05:32] Maria Teste: Bom dia",
      "\u200E[27/12/2026, 14:06:10] Clínica Teste: \u200E<anexado: 00000012-PHOTO-2026-12-27-14-06-10.jpg>",
      "[27/12/26, 14:07:00] Clínica Teste: \u200Eimagem ocultada",
      "[27/12/2026, 14:08:00] Clínica Teste: Até mais",
    ].join("\r\n");
    const r = parseWhatsappExport(text);
    expect(r.system).toBe(1);
    expect(r.entries.map((e) => [e.line, e.author, e.text, e.media, e.at.second])).toEqual([
      [2, "Maria Teste", "Bom dia", false, 32],
      [3, "Clínica Teste", "", true, 10],
      [4, "Clínica Teste", "", true, 0],
      [5, "Clínica Teste", "Até mais", false, 0],
    ]);
  });

  it("linha com data impossível é recusada com o número da linha", () => {
    const r = parseWhatsappExport("31/02/2026 10:00 - Maria Teste: oi");
    expect(r.entries).toEqual([]);
    expect(r.invalid).toEqual([{ line: 1, reason: "Data inválida" }]);
  });

  it("texto que não é exportação do WhatsApp não vira mensagem", () => {
    const r = parseWhatsappExport("nome;telefone\nAna;51900000001");
    expect(r.entries).toEqual([]);
    expect(r.invalid.length).toBe(2);
  });
});
