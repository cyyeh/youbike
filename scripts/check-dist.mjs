import { readdir, readFile } from 'node:fs/promises'

const sourceFiles = (await readdir('dist', { recursive: true }))
  .filter((file) => /\.(html|js|css)$/i.test(file))
const resourceRules = [
  [/(?:\b(?:src|href)\s*=\s*|url\(\s*|@import\s*)['"]?(?:https?:)?\/\//i, 'external resource'],
  [/(?:['"`]|url\(\s*)data:[a-z][\w.+-]*\//i, 'data URI'],
  [/(?:['"`]|url\(\s*)blob:/i, 'blob URI'],
]
const htmlRules = [
  [/<script\b(?![^>]*\bsrc\s*=)[^>]*>/i, 'inline script'],
  [/<style\b|<[a-z][^>]*\s(?:style|on[a-z]+)\s*=/i, 'inline style or event handler'],
  [/\brel\s*=\s*['"]?manifest\b/i, 'manifest'],
]
const jsRules = [
  [/\beval\s*\(|\bnew\s+(?:SharedWorker|Worker|Function)\s*\(/, 'dynamic code or worker'],
]
const violations = []
for (const file of sourceFiles) {
  const source = await readFile(`dist/${file}`, 'utf8')
  const rules = [...resourceRules, ...(file.endsWith('.html') ? htmlRules : file.endsWith('.js') ? jsRules : [])]
  for (const [pattern, name] of rules) {
    if (pattern.test(source)) violations.push(`${file}: ${name}`)
  }
}
if (!sourceFiles.includes('index.html') || violations.length) {
  throw new Error(violations.join('\n') || 'Missing dist/index.html')
}
console.log(`CSP asset scan passed (${sourceFiles.length} HTML/JS/CSS files)`)
