export default function DashboardLoading() {
  return (
    <div className="wq-page-skeleton" aria-label="جارٍ تحميل محتوى النظام" aria-busy="true" role="status">
      <div className="wq-skeleton wq-skeleton-hero" />
      <div className="wq-skeleton-cards">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="wq-skeleton wq-skeleton-card" />
        ))}
      </div>
      <div className="wq-skeleton" style={{ height: 210 }} />
    </div>
  )
}
