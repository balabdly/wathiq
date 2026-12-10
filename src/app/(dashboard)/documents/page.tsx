import DocumentRegister from '@/components/documents/DocumentRegister'

export default function DocumentsPage() {
  return <div className="space-y-4" dir="rtl">
    <div><h1>الوثائق والاتصالات الإدارية</h1><p>سجل الوثائق القانونية والصادر والوارد والمراسلات الداخلية</p></div>
    <DocumentRegister />
  </div>
}
