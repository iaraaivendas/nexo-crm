import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const pathOf = (url: string) => {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
};

describe("GET /api/media (disco local)", () => {
  it("serve o arquivo com URL assinada", async () => {
    const key = "org/o1/media/m1";
    await ctx.app.storage.putObject(key, new TextEncoder().encode("imagem"), "image/jpeg");
    const url = await ctx.app.storage.getSignedUrl(key);
    expect(url.startsWith("http://localhost:5173/api/media?")).toBe(true);

    const res = await ctx.app.inject({ method: "GET", url: pathOf(url) });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-disposition"]).toBeUndefined();
    expect(res.body).toBe("imagem");
  });

  it("assinatura errada ou ausente → 404", async () => {
    const key = "org/o1/media/m2";
    await ctx.app.storage.putObject(key, new Uint8Array([1]), "image/png");
    const u = new URL(await ctx.app.storage.getSignedUrl(key));
    u.searchParams.set("sig", "a".repeat(43));
    expect((await ctx.app.inject({ method: "GET", url: pathOf(u.toString()) })).statusCode).toBe(
      404,
    );
    expect((await ctx.app.inject({ method: "GET", url: "/api/media" })).statusCode).toBe(404);
  });

  it("documento que não é mídia vai como anexo, isolado", async () => {
    const key = "org/o1/media/m3";
    await ctx.app.storage.putObject(
      key,
      new TextEncoder().encode("<script>x</script>"),
      "text/html",
    );
    const res = await ctx.app.inject({
      method: "GET",
      url: pathOf(await ctx.app.storage.getSignedUrl(key)),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toBe("attachment");
    expect(res.headers["content-security-policy"]).toContain("sandbox");
    // a CSP da mídia é a que vale atrás do Caddy, então ela mesma bloqueia moldura
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});
