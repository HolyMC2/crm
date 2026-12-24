// Another app's page (Escáner, Desk, a processor's checkout) in this tab.
//
// A BottomSheet owns one history entry and walks back over it when it closes
// (components/ui/sheetHistory.js). On a phone, a page load started by the same
// tap that closes a sheet is aborted when that back lands, so the button seems
// to do nothing. leaveTo waits for the back, then loads the page. With no sheet
// closing it loads at once. Pages of this app use the router instead.
import { nextTick } from 'vue'
import { settle } from '@/components/ui/sheetHistory'

/** The sheet this tap closed (in Vue's next flush) has walked back. Signing out waits for it too: it ends in a page load. */
export async function sheetClosed() {
  await nextTick()
  await settle()
}

export async function leaveTo(href) {
  await sheetClosed()
  window.location.assign(href)
}
