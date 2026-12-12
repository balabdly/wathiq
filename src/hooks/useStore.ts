import { create } from 'zustand'
import { createBrowserClient } from '@supabase/ssr'

export type DisplayView = 'list' | 'cards' | 'kanban'
export type DisplayPrefs = {
  projects:  DisplayView
  visits:    DisplayView
  tasks:     DisplayView
  employees: DisplayView
  materials: DisplayView
}
const DEFAULT_PREFS: DisplayPrefs = {
  projects: 'list', visits: 'list', tasks: 'list',
  employees: 'list', materials: 'list',
}
import { persist } from 'zustand/middleware'
import type { Tenant, Employee, Branch, Project, Visit, Material, StockLedger, Warehouse, Purchase, Client } from '@/types'
import {
  DEFAULT_DASHBOARD_SECTIONS,
  mergeDashboardSections,
  type DashboardSectionKey,
  type DashboardSections,
} from '@/lib/dashboard-sections'

type HREmployeeSummary = {
  id: number
  tenant_id: string
  name: string
  employee_id?: number | null
  employee_number?: string | null
  job_title?: string | null
  department?: string | null
  is_active?: boolean
}

function employeeWithoutPassword(user: Employee): Employee {
  const sanitized: Employee & { password?: unknown } = { ...user }
  delete sanitized.password
  return sanitized
}

interface AppState {
  // ── Auth ──
  currentUser: Employee | null
  tenant: Tenant | null
  activeBranch: Branch | null
  branches: Branch[]
  setCurrentUser: (user: Employee | null) => void
  setTenant: (tenant: Tenant | null) => void
  setActiveBranch: (branch: Branch) => void
  setBranches: (branches: Branch[]) => void
  // ── Data ──
  projects: Project[]
  visits: Visit[]
  materials: Material[]
  warehouses: Warehouse[]
  stockLedger: StockLedger[]
  purchases: Purchase[]
  employees: Employee[]
  hrEmployees: HREmployeeSummary[]
  clients: Client[]
  // ── Setters ──
  setProjects: (projects: Project[]) => void
  setVisits: (visits: Visit[]) => void
  setMaterials: (materials: Material[]) => void
  setWarehouses: (warehouses: Warehouse[]) => void
  setStockLedger: (ledger: StockLedger[]) => void
  setPurchases: (purchases: Purchase[]) => void
  setEmployees: (employees: Employee[]) => void
  setHREmployees: (employees: HREmployeeSummary[]) => void
  setClients: (clients: Client[]) => void
  // ── UI ──
  isLoading: boolean
  setLoading: (v: boolean) => void
  isSidebarOpen: boolean
  setSidebarOpen: (v: boolean) => void
  activeHRTab: string
  setActiveHRTab: (tab: string) => void
  // ── Display Prefs ──
  displayPrefs: DisplayPrefs
  setDisplayPrefs: (prefs: Partial<DisplayPrefs>) => void
  updateDisplayPref: (key: keyof DisplayPrefs, value: DisplayView) => void
  // ── Dashboard Sections ──
  dashboardSections: DashboardSections
  setDashboardSections: (sections: Partial<DashboardSections>) => void
  setDashboardSection: (key: DashboardSectionKey, visible: boolean) => void
  resetDashboardSections: () => void
  // ── Reset ──
  reset: () => void
}

const _sb = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      // Auth
      currentUser: null,
      tenant: null,
      activeBranch: null,
      branches: [],
      setCurrentUser: (user) => set({ currentUser: user ? employeeWithoutPassword(user) : null }),
      setTenant: (tenant) => set({ tenant }),
      setActiveBranch: (branch) => set({ activeBranch: branch }),
      setBranches: (branches) => set({ branches }),
      // Data
      projects: [],
      visits: [],
      materials: [],
      warehouses: [],
      stockLedger: [],
      purchases: [],
      employees: [],
      hrEmployees: [],
      clients: [],
      // Setters
      setProjects: (projects) => set({ projects }),
      setVisits: (visits) => set({ visits }),
      setMaterials: (materials) => set({ materials }),
      setWarehouses: (warehouses) => set({ warehouses }),
      setStockLedger: (stockLedger) => set({ stockLedger }),
      setPurchases: (purchases) => set({ purchases }),
      setEmployees: (employees) => set({ employees }),
      setHREmployees: (hrEmployees) => set({ hrEmployees }),
      setClients: (clients) => set({ clients }),
      // UI
      isLoading: false,
      setLoading: (isLoading) => set({ isLoading }),
      isSidebarOpen: true,
      setSidebarOpen: (isSidebarOpen) => set({ isSidebarOpen }),
      activeHRTab: 'employees',
      setActiveHRTab: (activeHRTab) => set({ activeHRTab }),
      // Display Prefs
      displayPrefs: DEFAULT_PREFS,
      setDisplayPrefs: (prefs) => set(state => ({ displayPrefs: { ...state.displayPrefs, ...prefs } })),
      updateDisplayPref: (key, value) => set(state => ({ displayPrefs: { ...state.displayPrefs, [key]: value } })),
      dashboardSections: DEFAULT_DASHBOARD_SECTIONS,
      setDashboardSections: (sections) => set(state => ({
        dashboardSections: mergeDashboardSections({ ...state.dashboardSections, ...sections }),
      })),
      setDashboardSection: (key, visible) => set(state => ({
        dashboardSections: { ...state.dashboardSections, [key]: visible },
      })),
      resetDashboardSections: () => set({ dashboardSections: DEFAULT_DASHBOARD_SECTIONS }),
      // Reset
      reset: () => set({
        currentUser: null, tenant: null, activeBranch: null,
        projects: [], visits: [], materials: [], warehouses: [],
        stockLedger: [], purchases: [], employees: [], hrEmployees: [], clients: [],
      }),
    }),
    {
      name: 'wathiq-store',
      // لا نحفظ permissions في localStorage — تُجلب دائماً من DB
      partialize: (state) => ({
        currentUser: state.currentUser
          ? { ...employeeWithoutPassword(state.currentUser), permissions: [] } // نحفظ بدون permissions
          : null,
        tenant: state.tenant,
        activeBranch: state.activeBranch,
        branches: state.branches,
        displayPrefs: state.displayPrefs,
        dashboardSections: state.dashboardSections,
      }),
      onRehydrateStorage: () => async (state) => {
        if (!state?.currentUser?.id) return
        if ('password' in state.currentUser) state.setCurrentUser(state.currentUser)
        try {
          const { data } = await _sb
            .from('employees')
            .select('permissions, role')
            .eq('id', state.currentUser.id)
            .single()
          if (data) {
            state.setCurrentUser({
              ...state.currentUser,
              permissions: data.permissions || [],
              role: data.role,
            })
          }
        } catch {}
      },
    }
  )
)
