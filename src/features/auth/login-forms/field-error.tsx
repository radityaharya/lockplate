import { formatFormError } from '@/lib/utils'

export function FieldError({ touched, error }: { touched: boolean; error: unknown }) {
  if (!touched || !error) return null
  return <p className="text-xs text-danger">{formatFormError(error)}</p>
}
