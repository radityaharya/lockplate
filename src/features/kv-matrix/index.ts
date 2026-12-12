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
  type SharedCellEntry,
  type StagedChanges,
  type StagedChangesSummary,
} from './matrix-builder'
export { StagedChangesDock, type StagedChangesDockProps } from './staged-changes-dock'
export {
  SecretGeneratorPopover,
  estimateEntropyBits,
  generateCryptoSecret,
  type GeneratorOptions,
  type GeneratorPreset,
  type SecretGeneratorPopoverProps,
} from './secret-generator-popover'
export {
  InsightsPanel,
  analyzeMatrixHealth,
  type HealthAnalysis,
  type HealthCategory,
  type HealthCounts,
  type HealthFinding,
  type HealthSeverity,
  type InsightsPanelProps,
} from './health-scanner-drawer'
export {
  ActivityPanel,
  buildActivityTimeline,
  type ActivityPanelProps,
  type ActivityTimelineEntry,
} from './activity-drawer'
export { ConnectPopover, type ConnectPopoverProps } from './connect-popover'
export { AddEnvPopover, type AddEnvPopoverProps } from './add-env-popover'
export { SharePopover, type SharePopoverProps } from './share-popover'
export {
  SharedLinksPopover,
  SharedConsumersStrip,
  type SharedLinksPopoverProps,
  type SharedConsumersStripProps,
} from './shared-links-popover'
export { RowDetailPanel, type RowDetailPanelProps } from './row-detail-panel'
export { SettingsTab, type SettingsTabProps } from './settings-tab'
export {
  saveAppUiMetadata,
  saveKeyUiMetadata,
  saveEnvOrder,
  readEnvOrder,
  type MetadataSaveContext,
  type MetadataPanelTarget,
} from './metadata-panel'
