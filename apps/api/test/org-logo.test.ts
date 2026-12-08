import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, memberSession, seedOrganization, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeEach(async () => {
  if (ctx) await ctx.close();
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("resto-do-png"),
]);

function multipart(file: Buffer, filename: string, contentType: string) {
  const boundary = "----nexo-logo";
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    file,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

const upload = (cookie: string, file: Buffer, filename = "logo.png", type = "image/png") => {
  const { body, contentType } = multipart(file, filename, type);
  return ctx.app.inject({
    method: "POST",
    url: "/api/org/logo",
    headers: { cookie, "content-type": contentType },
    payload: body,
  });
};

describe("Configurações › Organização › logo", () => {
  it("admin envia o logo; /api/org e /api/me trazem logoUrl; a imagem é servida; remover limpa", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    const user = await memberSession(ctx, org.id, "user@exemplo.com", "usuario");

    expect((await upload(user.cookie, PNG)).statusCode).toBe(403);

    const res = await upload(admin.cookie, PNG);
    expect(res.statusCode).toBe(200);
    const { logoUrl } = res.json();
    expect(logoUrl).toMatch(/^\/api\/org\/logo\?v=[\w-]+$/);

    const get = (url: string, cookie = user.cookie) =>
      ctx.app.inject({ method: "GET", url, headers: { cookie } });
    expect((await get("/api/org")).json().logoUrl).toBe(logoUrl);
    expect((await get("/api/me")).json().organization.logoUrl).toBe(logoUrl);

    const image = await get(logoUrl);
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/png");
    expect(image.headers["content-security-policy"]).toContain("sandbox");
    expect(image.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(Buffer.from(image.rawPayload).equals(PNG)).toBe(true);

    const del = await ctx.app.inject({
      method: "DELETE",
      url: "/api/org/logo",
      headers: { cookie: admin.cookie },
    });
    expect(del.statusCode).toBe(204);
    expect((await get("/api/org")).json().logoUrl).toBeNull();
    expect((await get("/api/me")).json().organization.logoUrl).toBeNull();
    expect((await get(logoUrl)).statusCode).toBe(404);
  });

  it("recusa o que não é imagem e arquivo acima de 1 MB com 422 no campo file", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");

    const notImage = await upload(admin.cookie, Buffer.from("MZ executável"), "logo.png");
    expect(notImage.statusCode).toBe(422);
    expect(notImage.json()).toMatchObject({
      error: "validation",
      issues: [{ path: ["file"], message: expect.any(String) }],
    });

    const big = Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]);
    const tooBig = await upload(admin.cookie, big);
    expect(tooBig.statusCode).toBe(422);
    expect(tooBig.json().issues[0].path).toEqual(["file"]);
  });

  it("PATCH /api/org não aceita mais trocar o logo por URL", async () => {
    const org = await seedOrganization(ctx.db, { plan: "premium" });
    const admin = await memberSession(ctx, org.id, "admin@exemplo.com", "admin");
    await ctx.app.inject({
      method: "PATCH",
      url: "/api/org",
      headers: { cookie: admin.cookie },
      payload: { logo: "https://exemplo.com/x.png" },
    });
    const get = await ctx.app.inject({
      method: "GET",
      url: "/api/org",
      headers: { cookie: admin.cookie },
    });
    expect(get.json().logoUrl).toBeNull();
  });
});
