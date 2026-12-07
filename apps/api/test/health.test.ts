import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";

describe("GET /api/health", () => {
  it("responde ok", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, app: "Nexo" });
    await app.close();
  });
});
