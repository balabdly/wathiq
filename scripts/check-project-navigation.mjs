import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const registry = readFileSync('src/lib/app-navigation.ts', 'utf8')
const monitoring = readFileSync('src/app/(dashboard)/projects/monitoring/page.tsx', 'utf8')
const sidebar = readFileSync('src/components/layout/Sidebar.tsx', 'utf8')
const projectLayout = readFileSync('src/app/(dashboard)/projects/layout.tsx', 'utf8')
const navigation = readFileSync('src/components/layout/AppShellNavigation.tsx', 'utf8')
const theme = readFileSync('src/app/globals.css', 'utf8')

const projectsStart = registry.indexOf("id: 'projects'")
const teamsStart = registry.indexOf("id: 'teams'", projectsStart)
const financeStart = registry.indexOf("id: 'finance'", teamsStart)
assert(projectsStart >= 0 && teamsStart > projectsStart && financeStart > teamsStart)

const projects = registry.slice(projectsStart, teamsStart)
const mainTabs = projects.split('subGroups:')[0]
const topTabs = [...mainTabs.matchAll(/\{ label: '([^']+)', href: '([^']+)' \}/g)]
assert.deepEqual(topTabs.map(x => x[1]), [
  'لوحة المشاريع', 'مرحلة البدء', 'مرحلة التخطيط', 'مرحلة التنفيذ', 'مرحلة الإغلاق',
], 'Project app must expose exactly five ordered main tabs')
assert.deepEqual(topTabs.map(x => x[2]), [
  '/projects/monitoring', '/projects/initiation/projects', '/projects/planning',
  '/projects/execution', '/projects/close',
])

const teams = registry.slice(teamsStart, financeStart)
assert.match(teams, /href: '\/projects\/teams'/, 'Teams must be an independent home app')
assert.match(teams, /permission: 'teams'/)
assert.match(registry, /teams: projects/, 'Teams must inherit the current projects access gate')
assert.match(registry, /prefix: '\/projects\/close'[\s\S]*href: '\/projects\/lessons'/)
assert.match(registry, /prefix: '\/projects\/planning'[\s\S]*href: '\/projects\/risks'/)
assert.match(registry, /prefix: '\/projects\/execution'[\s\S]*href: '\/projects\/field-memos'/)

assert(!monitoring.includes('cleanupLegacyMonitoringProjects'), 'Opening dashboard must never delete projects')
assert(!monitoring.includes('filter(isLifecycleProject)'), 'Dashboard should include all project stages')
assert.match(sidebar, /NavDirectLink href="\/projects\/teams"/)
assert.doesNotMatch(projectLayout, /import\\s+ProjectsLifecycleShell/)
assert.doesNotMatch(projectLayout, /<ProjectsLifecycleShell[\\s>]/)
assert.match(navigation, /projectPills=\\{active\\.id === 'projects'\\}/)
assert.match(navigation, /PROJECT_STAGE_ICONS/)
assert.match(theme, /\\.wq-projects-tab-zone \\.wq-tab-scroll/)
assert.match(theme, /\\.wq-projects-tab-zone \\.wq-tab-entry\\.is-active/)
console.log('Project navigation passed: five icon-pill tabs, project dropdowns, no redundant lifecycle shell, teams and lessons preserved.')
