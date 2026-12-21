import { reactive } from 'vue'

export const helpSheet = reactive({
  open: false,
  wanted: false,
})

let loading
export function loadHelpSheet() {
  return (loading ||= import('./MuelleHelpSheet.vue'))
}

export function openHelpSheet() {
  helpSheet.wanted = true
  helpSheet.open = true
}

export function closeHelpSheet() {
  helpSheet.open = false
}

export function resetHelpSheetForTests() {
  helpSheet.open = false
  helpSheet.wanted = false
}
