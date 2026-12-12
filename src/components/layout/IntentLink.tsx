'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<typeof Link>, 'href' | 'prefetch' | 'onPointerEnter' | 'onFocus'> & {
  href: string
}

/** Warm the chosen route without preloading every application on page load. */
export default function IntentLink({ href, ...props }: Props) {
  const router = useRouter()

  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') router.prefetch(href)
      }}
      onFocus={() => router.prefetch(href)}
    />
  )
}
