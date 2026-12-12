import { cn } from '@/lib/utils'

/** Small authored mark: a vault door — square body, offset bolt. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      className={cn('size-5 shrink-0 text-fg', className)}
    >
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="10" cy="10" r="3.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 10h4.5" stroke="var(--brand-accent)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
