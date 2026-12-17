import { describe, expect, it } from "vitest";
import { redactUrl } from "../src/logger.ts";

describe("redactUrl: o que não vai para o log", () => {
  it.each([
    ["/webhooks/evolution/seg", "/webhooks/evolution/***"],
    ["/webhooks/uazapi/abc/SEGREDO", "/webhooks/uazapi/abc/***"],
    ["/api/auth/reset-password/tok123?callbackURL=/x", "/api/auth/reset-password/***?***"],
    ["/api/invitations/2f1c0b4e-uuid", "/api/invitations/***"],
    ["/api/org/contacts?q=Maria", "/api/org/contacts?***"],
    ["/api/org/deals", "/api/org/deals"],
  ])("%s → %s", (inp, out) => {
    expect(redactUrl(inp)).toBe(out);
  });

  it("sem url, nada", () => {
    expect(redactUrl(undefined)).toBeUndefined();
  });
});
