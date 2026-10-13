import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/link") specifier = "next/link.js";
    if (specifier.startsWith("@/")) {
      specifier = new URL("../../" + specifier.slice(2) + ".ts", import.meta.url).href;
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (/\.tsx?$/.test(url) && !url.includes("/node_modules/")) {
      return {
        format: "module",
        shortCircuit: true,
        source: ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
          compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
        }).outputText,
      };
    }
    return nextLoad(url, context);
  },
});

const { Sidebar } = await import("./sidebar.tsx");
const props = {
  active: "数据导入",
  importPending: true,
  onCollapsedChange() {},
  onOpenCommand() {},
};

for (const collapsed of [false, true]) {
  test(collapsed ? "collapsed sidebar shows standalone icon" : "expanded sidebar shows complete logo without duplicate wordmark", () => {
    const html = renderToStaticMarkup(createElement(Sidebar, { ...props, collapsed }));
    const images = [...html.matchAll(/<img\b[^>]*>/g)];
    assert.equal(images.length, 1);
    const asset = collapsed ? "redscope-icon.png" : "redscope-logo.png";
    assert.ok(images[0][0].includes('src="/brand/' + asset + '"'));
    assert.ok(images[0][0].includes('alt="RedScope"'));
    assert.ok(images[0][0].includes(collapsed ? 'width="32"' : 'width="180"'));
    assert.doesNotMatch(html, />RedScope</);
    assert.ok(html.includes(collapsed ? "展开侧边栏" : "收起侧边栏"));
    assert.ok(existsSync(new URL("../../public/brand/" + asset, import.meta.url)));
  });
}
