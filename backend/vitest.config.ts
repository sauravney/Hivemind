import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "backend",
    environment: "node",
    // Creates a throwaway Postgres database for the API tests and drops it afterwards.
    globalSetup: ["./tests/global-setup.ts"],
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
