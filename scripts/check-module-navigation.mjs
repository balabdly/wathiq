import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { WATHIQ_APPS, canSeeAppTab, getActiveTab, getActiveWathiqApp, getAllowedWathiqApps } from '../src/lib/app-navigation.ts'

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
assert.match(tabShell, /className="wq-unified-tab-zone"/, 'Every app must use the shared pill-tab component')
assert.match(tabShell, /className="wq-module-navigation wq-unified-navigation"/, 'Every app must use the same tab navigation wrapper')
assert.match(tabShell, /appId=\{active.id\} appIcon=\{active.icon\}/, 'All apps must receive semantic tab icons')
assert.doesNotMatch(tabShell, /projectPills/, 'The styling must not be restricted to projects')
assert.match(globalTheme, /\.wq-unified-tab-zone \.wq-tab-scroll/, 'Shared pill tab styling must exist')
assert.match(globalTheme, /\.wq-module-subtabs a\[aria-current\]/, 'Nested links must highlight the current page')
assert.doesNotMatch(tabShell, /wq-tab-dropdown|isFinance/, 'All modules use the same navigation without nested dropdowns')
assert.match(globalTheme, /@media \(max-width: 768px\)/, 'Mobile tab navigation must remain supported')
console.log('All app tabs use one semantic-icon pill design.')

for (const app of WATHIQ_APPS) {
  for (const tab of app.tabs) {
    assert.equal(getActiveWathiqApp(tab.href)?.id, app.id, tab.href)
    assert.equal(getActiveTab(app.tabs, tab.href, app.subGroups)?.href, tab.href, tab.href)
    if (tab.destination) {
      const group = app.subGroups?.find(group => group.prefix === tab.href)
      assert(group?.tabs.some(child => child.href === tab.destination), tab.destination)
      assert.equal(getActiveTab(app.tabs, tab.destination, app.subGroups)?.href, tab.href, tab.destination)
    }
  }
  for (const group of app.subGroups ?? []) {
    assert(app.tabs.some(tab => tab.href === group.prefix), group.prefix)
    for (const child of group.tabs) {
      assert.equal(getActiveWathiqApp(child.href)?.id, app.id, child.href)
      assert.equal(getActiveTab(app.tabs, child.href, app.subGroups)?.href, group.prefix, child.href)
      assert.equal(getActiveTab(group.tabs, child.href)?.href, child.href, child.href)
    }
  }
}


const hr = WATHIQ_APPS.find(app => app.id === 'hr')
assert(hr)
const hrTab = path => getActiveTab(hr.tabs, path, hr.subGroups)?.href
assert.equal(hrTab('/hr/employees/123'), '/hr')
assert.equal(hrTab('/hr/leaves'), '/hr/attendance')
assert.equal(hrTab('/hr/disciplinary'), '/hr')
assert.equal(hrTab('/hr/terminations'), '/hr')
const hrReports = hr.tabs.find(tab => tab.href === '/hr/reports')
assert(hrReports)
assert.equal(canSeeAppTab(hrReports, { permissions: ['hr'] }), false)
assert.equal(canSeeAppTab(hrReports, { permissions: ['hr', 'reports'] }), true)
assert.equal(canSeeAppTab(hrReports, { role: 'مدير عام' }), true)


assert.equal(getActiveWathiqApp('/finance/invoices/clients/42')?.id, 'sales')
assert.equal(getActiveWathiqApp('/finance/purchases/vendors/42')?.id, 'purchases')
assert.equal(getActiveWathiqApp('/finance/accounting/journal')?.id, 'finance')
const financeApps = ['sales', 'purchases', 'finance']
const visibleFinanceApps = (permissions, tenant) =>
  getAllowedWathiqApps({ permissions }, tenant).map(app => app.id).filter(id => financeApps.includes(id))
assert.deepEqual(visibleFinanceApps(['finance']), financeApps)
assert.deepEqual(visibleFinanceApps(['finance'], { modules: { finance: false } }), [])
assert.deepEqual(visibleFinanceApps(['purchases']), [])
