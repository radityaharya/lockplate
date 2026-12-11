/**
 * Shared page scaffolding. Every authenticated screen is built from these so
 * the whole app reads as one system. Spec: docs/design/UNSLOP_SPEC.md.
 */
import * as React from 'react'
import { Tabs as BaseTabs } from '@base-ui/react/tabs'
import { Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

/* ------------------------------------------------------------------ Page */

/** Main-pane page container: 32px gutters, 28px top, max width for readability. */
export function Page({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex min-h-full flex-col px-4 pt-5 pb-16 sm:px-8 sm:pt-7', className)}
      {...props}
    />
  )
}

/** Wide variant for full-bleed data views (matrix). Same gutters, no max width. */
export function PageWide({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex min-h-full flex-col px-4 pt-5 pb-8 sm:px-8 sm:pt-7', className)}
      {...props}
    />
  )
}

interface PageHeaderProps {
  /** Page title. Plain text, sentence case, no icon. */
  title: React.ReactNode
  /** Optional muted context shown before the title, e.g. mount path `secret /`. */
  context?: React.ReactNode
  /** One short line. Omit unless it adds information the title doesn't. */
  description?: React.ReactNode
  /** Right-aligned actions: `pill`/`secondary` buttons, at most one primary. */
  actions?: React.ReactNode
  className?: string
}

/** `transit /` before `Transit` is noise; only show mount context when it adds information. */
function sameAsTitle(context: React.ReactNode, title: React.ReactNode): boolean {
  if (typeof context !== 'string' || typeof title !== 'string') return false
  const norm = (v: string) => v.replace(/[\s/]+/g, '').toLowerCase()
  return norm(context) === norm(title)
}

export function PageHeader({ title, context, description, actions, className }: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="flex min-w-0 items-baseline gap-2 text-2xl font-semibold tracking-tight text-fg">
          {context && !sameAsTitle(context, title) ? (
            <span className="shrink-0 font-mono text-base font-normal text-fg-subtle">
              {context}
            </span>
          ) : null}
          <span className="truncate">{title}</span>
        </h1>
        {description ? <p className="mt-1 text-sm text-fg-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}

/* ------------------------------------------------------------- Page tabs */

/**
 * Underline tabs for switching page sub-views. Full-width hairline under the
 * row; active tab gets a 2px accent bar. Use the stock `Tabs` root.
 */
export function PageTabsList({ className, ...props }: React.ComponentProps<typeof BaseTabs.List>) {
  const ref = React.useRef<HTMLDivElement>(null)
  // Keep the active tab visible when the row scrolls horizontally (mobile).
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => {
      const active = el.querySelector<HTMLElement>('[data-active]')
      active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    sync()
    const mo = new MutationObserver(sync)
    mo.observe(el, { attributes: true, subtree: true, attributeFilter: ['data-active'] })
    return () => mo.disconnect()
  }, [])
  return (
    <div className="relative -mx-4 mt-5 sm:-mx-8">
      <BaseTabs.List
        ref={ref}
        className={cn(
          // Phones: mask the right edge as a cue that more tabs scroll into view.
          'flex items-end gap-1 overflow-x-auto border-b border-hairline px-2 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_left,transparent,black_2rem)] sm:px-6',
          className,
        )}
        {...props}
      />
    </div>
  )
}

export function PageTabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof BaseTabs.Tab>) {
  return (
    <BaseTabs.Tab
      className={cn(
        'relative inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 px-2.5 text-sm text-fg-muted outline-none transition-colors select-none',
        'hover:text-fg focus-visible:text-fg',
        'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent',
        'data-[active]:text-fg data-[active]:after:bg-accent',
        '[&_svg]:size-4 [&_svg]:text-fg-subtle',
        className,
      )}
      {...props}
    />
  )
}

export function PageTabsPanel({
  className,
  ...props
}: React.ComponentProps<typeof BaseTabs.Panel>) {
  return <BaseTabs.Panel className={cn('pt-6 outline-none', className)} {...props} />
}

/* --------------------------------------------------------------- Section */

interface SectionProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
}

/** A titled block on the canvas. No border, no background — hierarchy via type and spacing. */
export function Section({
  title,
  description,
  actions,
  className,
  children,
  ...props
}: SectionProps) {
  return (
    <section className={cn('flex flex-col gap-3', className)} {...props}>
      {title || actions ? (
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title ? <h2 className="text-base font-medium text-fg">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-fg-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}

/* ---------------------------------------------------------- PropertyList */

export interface Property {
  label: React.ReactNode
  value: React.ReactNode
  /** Render the value in JetBrains Mono (IDs, paths, versions, TTLs). */
  mono?: boolean
}

/**
 * Label/value grid for metadata (token info, key params, role config).
 * Replaces "KPI box" grids and uppercase-label cards.
 */
export function PropertyList({
  items,
  columns = 2,
  className,
}: {
  items: Property[]
  columns?: 1 | 2 | 3
  className?: string
}) {
  return (
    <dl
      className={cn(
        'grid gap-x-8 gap-y-3 rounded-lg border border-hairline px-4 py-3.5',
        columns === 1 && 'grid-cols-1',
        columns === 2 && 'grid-cols-1 sm:grid-cols-2',
        columns === 3 && 'grid-cols-1 sm:grid-cols-3',
        className,
      )}
    >
      {items.map((item, i) => (
        <div key={i} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-fg-muted">{item.label}</dt>
          <dd className={cn('min-w-0 truncate text-sm text-fg', item.mono && 'font-mono')}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/* ------------------------------------------------------------ DataTable */

/** Bordered table container. Put a plain <table> inside with the Th/Tr/Td helpers. */
export function TableShell({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('overflow-hidden rounded-lg border border-hairline bg-row', className)}
      {...props}
    />
  )
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-collapse text-sm', className)} {...props} />
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('bg-surface-elevated', className)} {...props} />
}

export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'h-9 px-3 text-left align-middle text-xs font-medium whitespace-nowrap text-fg-muted',
        className,
      )}
      {...props}
    />
  )
}

export function Tr({
  className,
  interactive,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) {
  return (
    <tr
      className={cn(
        'group/row h-10 border-t border-hairline transition-colors',
        interactive && 'cursor-pointer hover:bg-row-hover',
        className,
      )}
      {...props}
    />
  )
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3 align-middle text-fg', className)} {...props} />
}

/** Cell content that only appears on row hover (copy, history, kebab). */
export function RowActions({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100',
        className,
      )}
      {...props}
    />
  )
}

/* ------------------------------------------------------------ EmptyState */

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-2 rounded-lg border border-dashed border-hairline-strong px-6 pt-6 pb-8',
        className,
      )}
    >
      <div className="text-fg-subtle [&_svg]:size-5">{icon ?? <Inbox />}</div>
      <p className="text-sm font-medium text-fg">{title}</p>
      {description ? <p className="max-w-md text-sm text-fg-muted">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

/* ---------------------------------------------------------------- Status */

const ENV_RULES: Array<[RegExp, 'dev' | 'staging' | 'prod']> = [
  [/^(dev|development|local)$/i, 'dev'],
  [/^(stg|stage|staging|qa|uat|preview)$/i, 'staging'],
  [/^(prd|prod|production|live)$/i, 'prod'],
]

export type EnvTone = 'dev' | 'staging' | 'prod' | 'other'

export function envTone(env: string): EnvTone {
  for (const [re, tone] of ENV_RULES) if (re.test(env)) return tone
  return 'other'
}

/** Background class for a 6px env dot. */
export function envDotClass(env: string): string {
  const tone = envTone(env)
  if (tone === 'dev') return 'bg-env-dev'
  if (tone === 'staging') return 'bg-env-staging'
  if (tone === 'prod') return 'bg-env-prod'
  return 'bg-fg-subtle'
}

/** Border-top class for the 2px env rule on matrix column headers. */
export function envRuleClass(env: string): string {
  const tone = envTone(env)
  if (tone === 'dev') return 'border-t-env-dev'
  if (tone === 'staging') return 'border-t-env-staging'
  if (tone === 'prod') return 'border-t-env-prod'
  return 'border-t-fg-subtle'
}

export function Dot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-block size-1.5 shrink-0 rounded-full', className)} />
  )
}

/** Env name with its colour dot. Use everywhere an env is named outside the matrix header. */
export function EnvLabel({ env, className }: { env: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-sm text-fg', className)}>
      <Dot className={envDotClass(env)} />
      {env}
    </span>
  )
}

/* --------------------------------------------------------- EnvSegmented */

/**
 * The one environment switcher. Use it wherever a view is scoped to a single
 * environment (History, Activity, Compare filters). Optional per-option counts.
 */
export function EnvSegmented({
  value,
  onChange,
  options,
  counts,
  allLabel,
  className,
}: {
  value: string
  onChange: (value: string) => void
  options: string[]
  counts?: Record<string, number>
  /** When set, prepends an "all" option with value ''. */
  allLabel?: string
  className?: string
}) {
  const items = allLabel ? ['', ...options] : options
  return (
    <div
      role="radiogroup"
      className={cn(
        'inline-flex h-8 max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-hairline bg-surface p-0.5',
        className,
      )}
    >
      {items.map((opt) => {
        const active = value === opt
        const count = counts?.[opt === '' ? '__all' : opt]
        return (
          <button
            key={opt || '__all'}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt)}
            className={cn(
              'inline-flex h-full shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              active ? 'bg-surface-hover text-fg' : 'text-fg-muted hover:text-fg',
            )}
          >
            {opt ? <Dot className={envDotClass(opt)} /> : null}
            {opt || allLabel}
            {count !== undefined ? (
              <span className="font-mono text-2xs text-fg-subtle tabular-nums">{count}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
