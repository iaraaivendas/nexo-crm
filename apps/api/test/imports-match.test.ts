import { describe, expect, it } from "vitest";
import { type ExistingMessage, type MatchLine, pickFreshLines } from "../src/imports/history.ts";

const HIDDEN = "(mídia não incluída na exportação)";
const T0 = Date.UTC(2026, 11, 27, 17, 0);
const at = (sec: number) => new Date(T0 + sec * 1000);
const line = (sec: number, text: string, direction = "in", media = false) =>
  ({ at: at(sec), direction, text, media }) as MatchLine & { id?: string };
let seq = 0;
const msg = (
  sec: number,
  text: string | null,
  direction = "in",
  type = "text",
): ExistingMessage => ({
  id: `m${++seq}`,
  direction,
  type,
  text,
  sentAt: at(sec),
});

/** O jeito antigo, linha por linha contra todas as mensagens: a referência do resultado. */
function naive(lines: MatchLine[], existing: ExistingMessage[]): MatchLine[] {
  const same = (l: MatchLine, m: ExistingMessage) =>
    m.direction === l.direction &&
    (l.media ? m.type !== "text" || m.text === HIDDEN : (m.text ?? "").trim() === l.text);
  const used = new Set<string>();
  const fresh: MatchLine[] = [];
  for (const l of [...lines].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    let best: { id: string; diff: number } | null = null;
    for (const e of existing) {
      if (used.has(e.id) || !same(l, e)) continue;
      const diff = Math.abs(e.sentAt.getTime() - l.at.getTime());
      if (diff <= 120_000 && (!best || diff < best.diff)) best = { id: e.id, diff };
    }
    if (best) used.add(best.id);
    else fresh.push(l);
  }
  return fresh;
}

describe("conferência de mensagens repetidas", () => {
  it("cada mensagem que já existe cobre uma linha só, a mais próxima no tempo, até 2 minutos", () => {
    const fresh = pickFreshLines(
      [line(60, "ok"), line(90, "ok"), line(300, "ok")],
      [msg(0, "ok"), msg(250, "ok")],
    );
    expect(fresh.map((l) => l.at)).toEqual([at(90)]);
  });

  it("sentido diferente, texto diferente ou mais de 2 minutos não é a mesma mensagem", () => {
    const fresh = pickFreshLines(
      [line(0, "ok", "out"), line(0, "oi"), line(0, "tchau")],
      [msg(0, "ok", "in"), msg(0, "Oi"), msg(121, "tchau")],
    );
    expect(fresh.map((l) => l.text)).toEqual(["ok", "oi", "tchau"]);
  });

  it("mídia oculta combina com foto, áudio ou o aviso de mídia; espaço no fim do texto não conta", () => {
    const fresh = pickFreshLines(
      [line(0, HIDDEN, "out", true), line(5, HIDDEN, "out", true), line(9, "ok")],
      [msg(1, null, "out", "image"), msg(6, HIDDEN, "out"), msg(9, "ok  ")],
    );
    expect(fresh).toEqual([]);
  });

  it("dá o mesmo resultado do jeito antigo em conversas sorteadas", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    for (let round = 0; round < 300; round++) {
      const texts = ["ok", "oi", "sim", HIDDEN];
      const lines = Array.from({ length: 1 + rnd(25) }, () => {
        const media = rnd(6) === 0;
        return line(
          rnd(900),
          media ? HIDDEN : (texts[rnd(3)] ?? "ok"),
          rnd(2) ? "in" : "out",
          media,
        );
      });
      const existing = Array.from({ length: rnd(25) }, () => {
        const kind = rnd(8);
        const type = kind === 0 ? "image" : "text";
        const text = kind === 0 ? null : kind === 1 ? HIDDEN : (texts[rnd(3)] ?? "ok");
        return msg(rnd(900), text, rnd(2) ? "in" : "out", type);
      }).sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
      expect(pickFreshLines(lines, existing)).toEqual(naive(lines, existing));
    }
  });

  it("reimportar 20 mil mensagens que já estão na conversa não trava o servidor", () => {
    const n = 20_000;
    const lines = Array.from({ length: n }, (_, i) => line(i * 60, `mensagem número ${i}`));
    const existing = lines.map((l, i) => msg(i * 60 + 3, l.text));
    const start = performance.now();
    expect(pickFreshLines(lines, existing)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("muitas mensagens iguais no mesmo minuto também não travam", () => {
    const lines = Array.from({ length: 5000 }, () => line(30, "ok"));
    const existing = Array.from({ length: 5000 }, () => msg(31, "ok"));
    const start = performance.now();
    expect(pickFreshLines([...lines, line(32, "ok")], existing)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
