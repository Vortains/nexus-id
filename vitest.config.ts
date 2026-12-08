import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    // V3: test FILES run sequentially. The integration suites share the one
    // seeded SQLite demo database; running files in parallel made writers
    // contend for SQLite's single-writer lock and produced spurious
    // "database failed to respond" timeouts (observed when the V3 consumer
    // suite joined the existing three integration files). Tests within a
    // file still run in order; no assertion depends on this setting.
    fileParallelism: false,
  },
});
