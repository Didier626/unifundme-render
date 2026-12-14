// Shared fallback for new TypeScript source imports in isolated Node tests.
// Existing per-test hooks retain priority for mocks and environment fixtures.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
const root = new URL('../../src/', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || !context.parentURL || !specifier.startsWith('.')) throw error;
      const candidate = new URL(specifier, context.parentURL).href;
      if (!candidate.startsWith(root)) throw error;
      for (const extension of ['.ts', '.tsx']) {
        const url = candidate + extension;
        if (existsSync(fileURLToPath(url))) return { url, shortCircuit: true };
      }
      throw error;
    }
  },
  load(url, context, nextLoad) {
    if (!url.startsWith(root) || !/\.tsx?$/.test(url)) return nextLoad(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2023 },
    }).outputText };
  },
});
