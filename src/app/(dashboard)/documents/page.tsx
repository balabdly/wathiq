import DocumentRegister from '@/components/documents/DocumentRegister'

export default async function DocumentsPage({ searchParams }: {
  searchParams: Promise<{ quotation?: string }>
}) {
  const { quotation } = await searchParams
  const id = Number(quotation)
  return <DocumentRegister view="outgoing" quotationId={Number.isSafeInteger(id) && id > 0 ? id : undefined} />
}
