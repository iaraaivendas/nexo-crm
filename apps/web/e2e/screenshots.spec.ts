import { test } from "@playwright/test";
import { ADMIN, SUPERADMIN } from "./helpers.ts";

/**
 * Fotografa cada tela em 1440×900 e 390×844 para revisão visual.
 * Roda só com SHOTS=1 (ex.: `SHOTS=1 pnpm e2e screenshots`); as imagens ficam em e2e/screenshots/.
 */
const SCREENS: { name: string; path: string; user?: typeof ADMIN }[] = [
  { name: "login", path: "/login" },
  { name: "painel", path: "/" },
  { name: "caixa", path: "/caixa" },
  { name: "caixa-conversa", path: "/caixa?abrir=1" },
  { name: "funil", path: "/funil" },
  { name: "contatos", path: "/contatos" },
  { name: "contato", path: "/contatos?abrir=1" },
  { name: "agenda", path: "/agenda" },
  { name: "agenda-dia", path: "/agenda?view=dia" },
  { name: "agenda-mes", path: "/agenda?view=mes" },
  { name: "agenda-lista", path: "/agenda?view=lista" },
  { name: "agenda-novo", path: "/agenda?novo=1" },
  { name: "relatorios", path: "/relatorios" },
  { name: "config-time", path: "/configuracoes/time" },
  { name: "config-funis", path: "/configuracoes/funis" },
  { name: "config-conexoes", path: "/configuracoes/conexoes" },
  { name: "config-agenda", path: "/configuracoes/agenda" },
  { name: "config-minha-conta", path: "/configuracoes/minha-conta" },
  { name: "config-organizacao", path: "/configuracoes/organizacao" },
  { name: "config-agentes", path: "/configuracoes/agentes" },
  { name: "superadmin-orgs", path: "/superadmin/organizacoes", user: SUPERADMIN },
  { name: "superadmin-org", path: "/superadmin/organizacoes/org_aurora", user: SUPERADMIN },
  { name: "superadmin-saude", path: "/superadmin/saude", user: SUPERADMIN },
];

const VIEWPORTS = [
  { label: "desktop", width: 1440, height: 900 },
  { label: "mobile", width: 390, height: 844 },
];

const only = process.env.SHOTS_ONLY?.split(",");

for (const vp of VIEWPORTS) {
  for (const s of SCREENS) {
    if (only && !only.includes(s.name)) continue;
    test(`${s.name} ${vp.label}`, async ({ page }) => {
      test.skip(!process.env.SHOTS, "só com SHOTS=1");
      // login, duas navegações, espera das fontes e 2 s de folga: 30 s não bastam com a máquina ocupada
      test.setTimeout(60_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      if (s.path !== "/login") {
        const user = s.user ?? ADMIN;
        await page.goto("/login");
        await page.evaluate(
          (id) => localStorage.setItem("nexoMockSession", id),
          user === SUPERADMIN ? "u_matheus" : "u_rafael",
        );
      }
      const [path, query] = s.path.split("?");
      await page.goto(query && query !== "abrir=1" ? s.path : (path ?? "/"));
      await page.waitForLoadState("networkidle");
      if (query === "abrir=1") {
        const first = page.locator("[data-first-item]").first();
        // o modo mock não usa a rede: espera a lista aparecer antes de clicar
        await first.waitFor({ timeout: 10_000 }).catch(() => undefined);
        if (await first.count()) {
          await first.click();
          await page.waitForLoadState("networkidle");
        }
      }
      await page.waitForTimeout(Number(process.env.SHOTS_WAIT ?? 2000));
      await page.screenshot({
        path: `e2e/screenshots/${s.name}-${vp.label}.png`,
        fullPage: !!process.env.SHOTS_FULL,
      });
    });
  }
}
