import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Resolve the same application alias as tsconfig.json.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
