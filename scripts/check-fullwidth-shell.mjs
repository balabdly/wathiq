import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const layout = readFileSync('src/app/(dashboard)/layout.tsx', 'utf8')
const topbar = readFileSync('src/components/layout/Topbar.tsx', 'utf8')
const styles = readFileSync('src/app/globals.css', 'utf8')
const launcher = readFileSync('src/components/dashboard/ModuleLauncher.tsx', 'utf8')

assert.match(layout, /className="wq-shell wq-no-sidebar-shell"/)
assert.doesNotMatch(layout, /<Sidebar\b|<AppDock\b|<aside\b|<Menu\b|wq-mobile-drawer|wq-sidebar-desktop|wq-menu-btn/, 'No sidebar or drawer should mount in the dashboard')
assert.match(layout, /<Topbar\s*\/>/)
assert.match(layout, /<ModuleTabs\s*\/>/, 'Keep the established module navigation')
assert.match(topbar, /className="wq-account-trigger"/)
assert.match(topbar, /className="wq-account-signout"/)
assert.match(topbar, /await signOut\(\)/, 'Use the existing Supabase + cookie logout path')
assert.match(topbar, /router\.replace\('\/login'\)/)
assert.match(topbar, /reset\(\)/, 'Clear authenticated client state on successful logout')
assert.doesNotMatch(topbar, /wq-branch-switcher|setActiveBranch|branches\.map|branches\.length/, 'Branch management must remain deferred')
assert.match(topbar, /getAllowedWathiqApps\(currentUser, tenant\)/, 'Search must honor permissions')
assert.match(styles, /\.wq-no-sidebar-shell \.wq-main\s*\{[\s\S]*?width:\s*100%/, 'Use the full viewport width')
assert.match(styles, /\.wq-no-sidebar-shell \.wq-content\s*\{[\s\S]*?max-width:\s*none/, 'Do not constrain the launcher container')
assert.match(styles, /\.wq-account-popover\s*\{[\s\S]*?left:\s*0/, 'The account menu must align left in RTL layout')
assert.match(styles, /@media \(max-width:\s*520px\)/, 'Keep mobile icon grid')
assert.match(launcher, /getAllowedWathiqApps/, 'Keep app-level permissions')
console.log('Shell verified: full-width launcher, no sidebar/drawer, top-left account and secure logout, branches deferred.')

const moduleShell = readFileSync('src/components/layout/AppShellNavigation.tsx', 'utf8')
assert.equal((topbar.match(/href="\/dashboard"/g) || []).length, 1,
  'The visible topbar must have exactly one link to the home launcher')
assert.match(topbar, /className="wq-topbar-home"/, 'The home icon remains at the upper right')
assert.doesNotMatch(topbar, /className="wq-apps-trigger"/, 'Remove the redundant Apps button from the topbar')
const moduleSection = moduleShell.split('export function ModuleTabs()')[1]
assert.ok(moduleSection, 'Contextual module tabs must still exist')
assert.doesNotMatch(moduleSection, /wq-back-to-apps|href="\/dashboard"/,
  'Section headers must not duplicate the home launcher link')
assert.match(moduleSection, /active\.tabs\.filter\(tab => canSeeAppTab\(tab, currentUser\)\)/,
  'Keep the active app tabs with permission filtering')
assert.match(moduleSection, /<TabRow tabs=\{tabs\}/,
  'Render permitted app tabs in the shared shell')
console.log('Only one visible home affordance remains (upper-right home icon).')
