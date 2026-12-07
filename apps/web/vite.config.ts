import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    // Fixa o valor em tempo de build: fora do modo mock o desvio para `src/mocks` vira código morto
    // e sai do bundle de produção.
    define: { "import.meta.env.VITE_MOCKS": JSON.stringify(env.VITE_MOCKS ?? "") },
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["favicon.svg", "apple-touch-icon-180x180.png"],
        manifest: {
          name: "Nexo CRM",
          short_name: "Nexo",
          description: "Caixa de WhatsApp, funil e agenda da sua equipe.",
          lang: "pt-BR",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: "#F6F4EF",
          theme_color: "#14262B",
          icons: [
            { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            {
              src: "maskable-icon-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api/, /^\/ws/, /^\/webhooks/],
        },
      }),
    ],
    server: {
      port: 5173,
      proxy: {
        "/api": { target: "http://localhost:3000", changeOrigin: true },
        "/ws": { target: "ws://localhost:3000", ws: true },
      },
    },
  };
});
