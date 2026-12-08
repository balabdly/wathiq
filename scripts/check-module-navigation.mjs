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


const tabShell = readFileSync(join(root, 'src/components/layout/AppShellNavigation.tsx'), 'utf8')
const globalTheme = readFileSync(join(root, 'src/app/globals.css'), 'utf8')
assert.match(tabShell, /className="wq-tab-zone wq-unified-tab-zone"/, 'Every app must use the shared pill-tab component')
assert.match(tabShell, /className="wq-module-navigation wq-unified-navigation"/, 'Every app must use the same tab navigation wrapper')
assert.match(tabShell, /appId=\{active.id\} appIcon=\{active.icon\}/, 'All apps must receive semantic tab icons')
assert.doesNotMatch(tabShell, /projectPills/, 'The styling must not be restricted to projects')
assert.match(globalTheme, /\.wq-unified-tab-zone \.wq-tab-scroll/, 'Shared pill tab styling must exist')
assert.match(globalTheme, /\.wq-unified-tab-zone \.wq-tab-entry\.is-active/, 'Active dropdown pill must use the common active style')
assert.match(globalTheme, /@media \(max-width: 768px\)/, 'Mobile tab navigation must remain supported')
console.log('All app tabs use one semantic-icon pill design.')


const financeStart = source.indexOf("id: 'finance'")
const inventoryStart = source.indexOf("id: 'inventory'", financeStart)
assert(financeStart >= 0 && inventoryStart > financeStart, 'Finance and inventory apps must exist')
const finance = source.slice(financeStart, inventoryStart)
const financeMainTabs = finance.split('subGroups:')[0]
assert.match(financeMainTabs, /label: 'المشتريات', href: '\/finance\/purchases'/, 'Purchases must be a main tab of Finance')
assert.match(finance, /prefix: '\/finance\/purchases'[\s\S]*href: '\/finance\/purchases\/orders'/, 'Purchases dropdown must preserve orders')
for (const part of ['vendors', 'invoices', 'returns', 'debitnotes']) {
  assert(finance.includes(`href: '/finance/purchases/${part}'`), `Purchases must preserve ${part}`)
}
assert(!modules.includes('purchases'), 'Purchases must not appear as an independent application icon')
assert.match(finance, /permission: 'finance'/, 'Purchases tab must inherit existing Finance access gate')
console.log('Purchases navigation verified: finance tab, complete dropdown, no independent home icon.')
