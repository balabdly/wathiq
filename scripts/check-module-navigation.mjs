import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const root = process.cwd()
const source = readFileSync(join(root, 'src/lib/app-navigation.ts'), 'utf8')
const modules = [...source.matchAll(/id: '([^']+)', label:/g)].map(match => match[1])
const hrefs = [...source.matchAll(/href: '(\/[^']+)'/g)].map(match => match[1])
assert(modules.length >= 10, 'The unified navigation must cover all core ERP apps')
assert.equal(new Set(modules).size, modules.length, 'App module IDs must be unique')
assert(hrefs.length >= 60, 'Navigation should include the existing subpages')
for (const href of new Set(hrefs)) {
  assert(!href.includes('['), `Navigation may only contain concrete paths: ${href}`)
  const path = join(root, 'src/app/(dashboard)', href, 'page.tsx')
  assert(existsSync(path), `Top tab points to a missing page: ${href}`)
}
for (const path of ['src/components/layout/AppShellNavigation.tsx', 'src/components/dashboard/ModuleLauncher.tsx']) {
  assert(existsSync(join(root, path)), `Missing navigation component: ${path}`)
}
console.log(`Validated ${modules.length} ERP apps and ${new Set(hrefs).size} real routes`)
