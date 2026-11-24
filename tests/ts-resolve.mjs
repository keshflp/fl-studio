import { registerHooks } from "node:module";

const sourceRoot = new URL("../src/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        error.code !== "ERR_MODULE_NOT_FOUND" ||
        !context.parentURL?.startsWith(sourceRoot) ||
        !/^\.{1,2}\//.test(specifier) ||
        !specifier.endsWith(".js") ||
        !new URL(specifier, context.parentURL).href.startsWith(sourceRoot)
      ) {
        throw error;
      }

      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});
