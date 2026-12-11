export { KvMatrixWorkspace, type KvMatrixWorkspaceProps } from './secret-matrix-table'
export {
  buildEnvCapabilityPaths,
  buildEnvSubPath,
  buildEnvWritePayload,
  buildMatrixRows,
  countStagedChanges,
  extractAppMetadata,
  isProductionEnv,
  mergeStagedChanges,
  normalizeSecretData,
  parseEnvCapabilities,
  setStagedCellValue,
  type BuildMatrixRowsParams,
  type EnvCapabilities,
  type MatrixDiffStatus,
  type SecretCellState,
  type SecretMatrixRow,
  type StagedChanges,
  type StagedChangesSummary,
} from './matrix-builder'
export { AddEnvDialog, type AddEnvDialogProps } from './add-env-dialog'
export { AddSecretDialog, type AddSecretDialogProps } from './add-secret-dialog'
export {
  MetadataDrawer,
  type MetadataDrawerProps,
  type MetadataDrawerTarget,
} from './metadata-drawer'
export { StagedChangesDock, type StagedChangesDockProps } from './staged-changes-dock'
