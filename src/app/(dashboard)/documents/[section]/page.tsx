import { notFound } from 'next/navigation'
import DocumentRegister from '@/components/documents/DocumentRegister'
import LetterTemplates from '@/components/documents/LetterTemplates'

export default async function CorrespondenceSection({ params }: {
  params: Promise<{ section: string }>
}) {
  const { section } = await params
  if (section === 'templates') return <LetterTemplates />
  if (section !== 'incoming' && section !== 'topics' && section !== 'register') notFound()
  return <DocumentRegister view={section} />
}
