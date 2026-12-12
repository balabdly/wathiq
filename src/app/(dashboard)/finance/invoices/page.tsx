import { redirect } from 'next/navigation'

export default function SalesIndexPage() {
  redirect('/finance/invoices/list')
}
