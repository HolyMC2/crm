// 💰 Documentos (ERP_INTEGRATION_SPEC P1) — one shared summary resource per deal
// so the context panel and the header saldo chip fetch once and stay in sync.
// Data: doco_marketing.api.sales_docs.get_deal_sales_summary (neutral doco
// crm_deal joins — works with or without taller). Gated by salesDocsEnabled.

import { computed } from 'vue'
import { call, createResource } from 'frappe-ui'
import { salesDocsEnabled } from '@/composables/inbox'
import { pageRead } from '@/utils/recordPage'

export const salesSummary = createResource({
  url: 'doco_marketing.api.sales_docs.get_deal_sales_summary',
})

let loadedFor = null
export function ensureSalesSummary(deal) {
  if (!salesDocsEnabled.value || !deal) return
  if (loadedFor === deal) return
  loadedFor = deal
  salesSummary.data = null
  salesSummary.loading = true
  // Deal 360's page read carries the first one (utils/recordPage).
  pageRead('doco_marketing.api.sales_docs.get_deal_sales_summary', {
    deal,
  }).then((hit) => {
    if (loadedFor !== deal) return
    if (hit) {
      // the panel shows a summary only for the deal it was read for
      salesSummary.params = { deal }
      salesSummary.data = hit.data
      salesSummary.loading = false
    } else salesSummary.submit({ deal })
  })
}
// erp realtime ping / manual refresh. With a deal argument it re-targets first.
export function reloadSalesSummary(deal) {
  if (!salesDocsEnabled.value) return
  if (deal && deal !== loadedFor) return ensureSalesSummary(deal)
  if (loadedFor) salesSummary.submit({ deal: loadedFor })
}

// A quote write's answer carries the quote's total: its row shows it at once,
// before the summary read after the run of writes.
export function quoteTotalAnswered(deal, quotation, total) {
  const data = salesSummary.data
  if (
    loadedFor !== deal ||
    !data?.quotations?.some((q) => q.name === quotation)
  )
    return
  salesSummary.data = {
    ...data,
    quotations: data.quotations.map((q) =>
      q.name === quotation ? { ...q, grand_total: total } : q,
    ),
  }
}

export const salesRollup = computed(() => salesSummary.data?.rollup || null)
export const salesOutstanding = computed(() =>
  Number(salesRollup.value?.outstanding || 0),
)

// Thin wrappers over doco_marketing.api.sales_docs.*; every mutation refreshes
// the shared summary so the panel/chip repaint without extra plumbing.
async function _quoteCall(method, params) {
  const out = await call(`doco_marketing.api.sales_docs.${method}`, params)
  reloadSalesSummary(params.deal)
  return out
}
export function addItemsToQuotation(deal, items) {
  return _quoteCall('add_items_to_quotation', {
    deal,
    items: JSON.stringify(items),
  })
}
export function getQuotationDetail(deal, quotation) {
  return call('doco_marketing.api.sales_docs.get_quotation_detail', {
    deal,
    quotation,
  })
}
export function acceptQuotation(deal, quotation) {
  return _quoteCall('accept_quotation', { deal, quotation })
}
