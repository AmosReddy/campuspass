import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// SWC compiles the tests so NestJS decorators + emitDecoratorMetadata work (esbuild can't emit metadata).
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    globals: true,
    environment: "node",
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    setupFiles: ["test/setup-env.ts"],
    // Integration tests share one real Postgres test database → run files one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
