<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 公共函数规范

- 所有公共函数（包括导出函数和对外公开的方法）必须有文档注释，说明用途、参数、返回值，以及适用的异常或副作用。
- 所有公共函数必须有对应的测试用例，覆盖正常行为、关键边界条件和适用的异常场景。
- 新增或修改公共函数时，必须同步新增或更新文档注释和测试用例，并确保相关测试通过。
