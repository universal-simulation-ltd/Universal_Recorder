import type { ReactNode } from 'react'

/** A translated sentence with its **bold** words. */
export function rich(text: string): ReactNode {
  return text.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))
}
