// Node's native TS stripping does not support TSX; keep the test-only transform local.
import { registerHooks } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

registerHooks({
  resolve(specifier, context, nextResolve) {
    // tsconfig 的 @/* 路径别名指向 apps/web 根目录
    const aliased = specifier.startsWith('@/') ? new URL(`../${specifier.slice(2)}`, import.meta.url).href : null
    if ((aliased || specifier.startsWith('.')) && context.parentURL) {
      const url = new URL(aliased ?? specifier, context.parentURL)
      if (!/\.[a-z]+$/i.test(url.pathname)) {
        for (const extension of ['.ts', '.tsx']) {
          const candidate = new URL(url.href + extension)
          if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context)
        }
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.tsx')) {
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
      return { format: 'module', source, shortCircuit: true }
    }
    return nextLoad(url, context)
  },
})
