import { redirect } from 'next/navigation'

export default function ExpensesIndexPage() {
  redirect('/finance/expenses/list')
}
