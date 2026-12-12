// Next's static App Router export embeds a series of inline data pushes.
// Preserve their order in one parser-blocking same-origin file per document.
// Use a content hash because _next/static is cached immutably on Pages.
import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { parse } from "parse5"

function collectInlineScripts(node, scripts) {
  if (node.tagName === "script" && !node.attrs.some((attr) => attr.name === "src")) {
    scripts.push(node.sourceCodeLocation)
  }
  for (const child of node.childNodes ?? []) collectInlineScripts(child, scripts)
}

const root = path.resolve("out")
const folder = "_next/static/bootstrap"
await mkdir(path.join(root, folder), { recursive: true })
const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".html"))
for (const file of files) {
  const page = path.join(root, file)
  const html = await readFile(page, "utf8")
  const scripts = []
  collectInlineScripts(parse(html, { sourceCodeLocationInfo: true }), scripts)
  if (!scripts.length) continue
  const lines = scripts.map(({ startTag, endTag }) => {
    const code = html.slice(startTag.endOffset, endTag.startOffset)
    if (!/^(?:\(self\.__next_f=|self\.__next_f\.push\()/.test(code)) {
      throw new Error(`Unexpected inline script in ${file}. Check the Next.js export format.`)
    }
    return code
  })
  const source = lines.join(";\n")
  const hash = createHash("sha256").update(source).digest("hex").slice(0, 24)
  const url = `${folder}/${hash}.js`
  await writeFile(path.join(root, url), source)
  let output = html
  for (let i = scripts.length - 1; i >= 0; i--) {
    const { startOffset, endOffset } = scripts[i]
    const replacement = i === scripts.length - 1 ? `<script src="/${url}"></script>` : ""
    output = output.slice(0, startOffset) + replacement + output.slice(endOffset)
  }
  await writeFile(page, output)
}
console.log(`[cloudflare] checked ${files.length} exported pages for inline scripts`)
