import {fileURLToPath} from 'node:url';
import {configDefaults,defineConfig} from 'vitest/config';

export default defineConfig({
 resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))}},
 test:{
  environment:'node',
  // These Node-native fixtures are run by test:offline-migration and its subcommands.
  exclude:[...configDefaults.exclude,'scripts/**/*.test.{cjs,mjs}','tests/audit-migration-inventory.test.mjs'],
 },
});
