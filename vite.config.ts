import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      workbox: { importScripts: ["push-sw.js"] },
      manifest: {
        name: "Pass the Spoon",
        short_name: "Pass the Spoon",
        description: "Snap your paper recipes, plan the week, and shop from one list.",
        theme_color: "#0d0f0e",
        background_color: "#0d0f0e",
        display: "standalone",
        start_url: "/",
        // Lets Android's Share menu send a recipe web page straight into the app.
        share_target: { action: "/", method: "GET", params: { title: "title", text: "text", url: "url" } },
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
});
