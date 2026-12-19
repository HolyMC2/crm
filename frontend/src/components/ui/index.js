// Vendored from muelle/workspace/packages/ui@0.6.0 (2f14e58e8d64). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
// The Muelle shell's shared screen kit: the crm shell, Taller and Clínica
// build their lists, records and sheets from it. Do and don't for each:
// crm/docs/design/MOBILE_REFERENCES.md «Componentes»; live demo at /crm/_ui.
// An app wires its translation, statuses and bell once with configureUi.
// MediaViewer, PhotoEditor and the picture helpers (imageFiles, imageEdit) are
// not listed here: a screen imports them by path, the two components on
// demand, so the pages that never open a photo do not carry them. The same
// for the decision card and its gesture (DecideCard.vue, swipe.js): only the
// pages that decide carry them.
export { default as AppBar } from './AppBar.vue'
export { default as BottomSheet } from './BottomSheet.vue'
export { default as Button } from './Button.vue'
export { default as ChipDrill } from './ChipDrill.vue'
export { default as ChipGroup } from './ChipGroup.vue'
export { default as DateField } from './DateField.vue'
export { default as EmptyState } from './EmptyState.vue'
export { default as ExpandTransition } from './ExpandTransition.vue'
export { default as Fab } from './Fab.vue'
export { default as Field } from './Field.vue'
export { default as FilterChips } from './FilterChips.vue'
export { default as KpiGrid } from './KpiGrid.vue'
export { default as KpiTile } from './KpiTile.vue'
export { default as ListGroup } from './ListGroup.vue'
export { default as ListRow } from './ListRow.vue'
export { default as PageHeader } from './PageHeader.vue'
export { default as PaneState } from './PaneState.vue'
export { default as RecentPicks } from './RecentPicks.vue'
export { default as SearchPanel } from './SearchPanel.vue'
export { default as Segmented } from './Segmented.vue'
export { default as StatusChip } from './StatusChip.vue'
export { default as Switch } from './Switch.vue'
export { default as ToolDock } from './ToolDock.vue'
export { chipClass, dotBinding } from './chipClass'
export {
  dockRoom,
  primaryDock,
  primaryDockExtended,
  primaryDockRoom,
  watchDockRoom,
} from './primaryDock'
export { pageToolsDocked, searchDockActive } from './toolDock'
export { installSheetHistory } from './sheetHistory'
export {
  canReturnToReferrer,
  configureUi,
  initials,
  isMobile,
  statusLabel,
  statusTone,
  t,
} from './host'
