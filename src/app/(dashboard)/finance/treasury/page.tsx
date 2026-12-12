import { redirect } from 'next/navigation'

export default function TreasuryIndexPage() {
  redirect('/finance/treasury/accounts')
}
