import { describe, expect, it } from "vitest";
import { uazapiWebhookUrl } from "./webhook-url.ts";

describe("uazapiWebhookUrl", () => {
  it("monta a URL do aviso com a conexão e o segredo, sem barra repetida no fim da base", () => {
    const expected = "https://crm.exemplo.com/webhooks/uazapi/c0nn-1d/s3gr3d0";
    expect(uazapiWebhookUrl("https://crm.exemplo.com", "c0nn-1d", "s3gr3d0")).toBe(expected);
    expect(uazapiWebhookUrl("https://crm.exemplo.com/", "c0nn-1d", "s3gr3d0")).toBe(expected);
    expect(uazapiWebhookUrl("https://crm.exemplo.com///", "c0nn-1d", "s3gr3d0")).toBe(expected);
  });
});
