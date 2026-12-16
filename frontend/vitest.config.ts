import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

export default defineProject({
  // tsconfig keeps JSX as-is for Next.js; tests need it compiled.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    name: "frontend",
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
