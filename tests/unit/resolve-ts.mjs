// tests/unit/resolve-ts.mjs — lets unit tests load lib/ modules whose relative imports leave out the
// ".ts" extension, as the Next.js bundler allows. Loaded by `npm run test:unit` with node --import.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && !/\.[cm]?[jt]s$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw e;
    }
  },
});
