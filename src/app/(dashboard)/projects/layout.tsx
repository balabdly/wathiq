/**
 * Keep stage-specific layouts and detail workspaces, but render only one
 * primary lifecycle navigation bar in the global app shell.
 * ProjectsLifecycleShell previously duplicated the same four stage tabs.
 */
export default function ProjectsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
