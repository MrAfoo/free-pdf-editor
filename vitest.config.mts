import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

if (!process.env.NODE_OPTIONS?.includes("--experimental-require-module")) {
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ""} --experimental-require-module`.trim();
}

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
});
