import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const registry = readFileSync('src/lib/app-navigation.ts', 'utf8')
const monitoring = readFileSync('src/app/(dashboard)/projects/monitoring/page.tsx', 'utf8')
const sidebar = readFileSync('src/components/layout/Sidebar.tsx', 'utf8')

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
console.log('Project navigation passed: 5 primary tabs, standalone teams, lessons under closure, read-only portfolio dashboard.')
