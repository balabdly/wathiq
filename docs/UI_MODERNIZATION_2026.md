# Wathiq ERP — UI Modernization (December 2026)

## Goal
Modernize the entire application in Arabic RTL using the supplied reference as design direction (not a literal copy), while preserving every existing route, workflow, authorization rule, API, database operation, and project/financial function.

## Implemented foundation on this design branch
- A modern, responsive application shell with fixed desktop sidebar, accessible mobile drawer, top navigation, and consistent spacing.
- Topbar search restricted to routes the current user's permissions and tenant modules allow. Shortcut: Ctrl/Cmd+K.
- Permission-aware application launcher on the dashboard, respecting existing department customization flags.
- Consistent design tokens, soft cards, icon gradients, colors, typography, and improved sign-in styling.
- Existing financial summary, department KPIs, alerts, deadlines, and invoices remain in place.
- Existing detailed navigation and branch selector are retained.
- No changes made to authentication endpoints, tenant data, RLS, database schema, financial logic, or ZATCA integration.

## Follow-on UI migration (not yet implemented)
1. Create reusable design primitives for page headings, KPI tiles, filter bars, data tables, forms, confirmation dialogs, and empty/loading states; replace one-off styles gradually.
2. Migrate projects, operations, monitoring, and field visits pages.
3. Migrate finance and purchasing screens **without** changing totals, tax handling, journal logic or invoice payloads.
4. Migrate HR, attendance, payroll, and staff self-service pages; keep permission checks.
5. Migrate inventory, assets, fleet, QHSE, reports, and settings.
6. Check all states on wide desktop, laptop, tablet and 360px mobile, including keyboard navigation and print styles.

## Regression criteria before release
- Login, logout, session restore and tenant/branch selection.
- Role-scoped navigation and access control; no unauthorized shortcuts.
- Project creation and lifecycle, task handling, visits, QHSE and reports.
- HR employee actions, attendance, leave and payroll.
- Invoicing, tax calculations, purchases, journal posting and financial reports.
- Inventory receipt/issue/transfer, asset actions, fleet operations.
- Modal dialogs, file uploads, table filtering, Excel exports, and all print forms.
- Responsive layouts, contrast, focus states, ESC mobile drawer, search.
- Build/test jobs: npm ci; npx tsc --noEmit; npm run test:financial; npm run lint; npm run build.

## Release guardrail
Design branch: design/modern-erp-ui-20261208.
Based on: security/hardening-phase-1-20261027.
Do **not** merge into main, change production environment variables, or deploy to production until all checks and an explicit functional review pass. The existing CI workflow runs on this branch for validation.
