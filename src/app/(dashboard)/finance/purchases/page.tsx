import { redirect } from 'next/navigation'

export default function PurchasesIndexPage() {
  redirect('/finance/purchases/orders')
}
