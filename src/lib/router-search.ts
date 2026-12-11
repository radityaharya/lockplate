import { z } from 'zod'

export const matrixTabSchema = z.enum([
  'secrets',
  'compare',
  'history',
  'activity',
  'insights',
  'settings',
])

export type MatrixTab = z.infer<typeof matrixTabSchema>

export const matrixSearchSchema = z.object({
  tab: matrixTabSchema.optional().catch('secrets'),
  q: z.string().optional().catch(undefined),
  diff: z.enum(['all', 'differs', 'missing']).optional().catch('all'),
  tag: z.string().optional().catch(undefined),
  path: z.string().optional().catch(undefined),
  from: z.string().optional().catch(undefined),
  to: z.string().optional().catch(undefined),
  histEnv: z.string().optional().catch(undefined),
  drawer: z
    .enum(['versions', 'promote', 'import', 'metadata', 'audit'])
    .optional()
    .catch(undefined),
  env: z.string().optional().catch(undefined),
  key: z.string().optional().catch(undefined),
  vA: z.coerce.number().int().positive().optional().catch(undefined),
  vB: z.coerce.number().int().positive().optional().catch(undefined),
})

export type MatrixSearch = z.infer<typeof matrixSearchSchema>

export const browseSearchSchema = z.object({
  path: z.string().optional().catch(''),
  secret: z.string().optional().catch(undefined),
})

export type BrowseSearch = z.infer<typeof browseSearchSchema>

export const accessSearchSchema = z.object({
  tab: z.enum(['session', 'capabilities', 'policies', 'mounts']).optional().catch('session'),
  policy: z.string().optional().catch(undefined),
})

export type AccessSearch = z.infer<typeof accessSearchSchema>

export const transitSearchSchema = z.object({
  key: z.string().optional().catch(undefined),
  op: z.enum(['encrypt', 'decrypt', 'sign', 'hmac']).optional().catch('encrypt'),
})

export type TransitSearch = z.infer<typeof transitSearchSchema>

export const pkiSearchSchema = z.object({
  tab: z.enum(['issue', 'certs', 'roles']).optional().catch('issue'),
  role: z.string().optional().catch(undefined),
  serial: z.string().optional().catch(undefined),
})

export type PkiSearch = z.infer<typeof pkiSearchSchema>

export const dbSearchSchema = z.object({
  role: z.string().optional().catch(undefined),
})

export type DbSearch = z.infer<typeof dbSearchSchema>
