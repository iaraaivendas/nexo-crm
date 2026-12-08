import { defineConfig, devices } from "@playwright/test";

/**
 * E2E contra a API de verdade (banco de teste, Evolution falsa): sem os mocks da interface.
 * A tela fica em 5173 porque é a origem confiável da API de teste (testConfig.baseUrl).
 * Precisa do Postgres e do Redis de desenvolvimento no ar (docker compose up -d).
 */
export default defineConfig({
  testDir: "./e2e-real",
  // um banco só: os testes rodam em sequência e cada um parte da semente do servidor
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://localhost:5173",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
    launchOptions: { args: ["--lang=pt-BR"] },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      command: "pnpm --filter @nexo/api e2e:server",
      url: "http://localhost:3000/api/health",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "pnpm exec vite --port 5173 --strictPort",
      url: "http://localhost:5173",
      env: { VITE_MOCKS: "" },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
