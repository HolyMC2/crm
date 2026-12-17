import { getActivePinia } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { toast } from 'frappe-ui'
import { docApi, errorText } from '@/documentos/api'
import {
  askCancellation,
  cashPlan as planFor,
  cashStatus,
  planMissing,
  signPosting,
} from '@/documentos/cajaAbierta'
import { sessionStore } from '@/stores/session'

/**
 * Shared confirm/cancel state for a document whose cash may sit in an open
 * register or a safe (posawesome cash_resources). Used by both DocumentoRecord
 * and useRecordKit so every SPA confirm/cancel sheet offers the same signing
 * or supervisor-request step.
 */
export function useCashConfirm({
  doctype,
  name,
  isOpen,
  close,
  busy,
  confirmKind,
  confirmError,
}) {
  const cashPlan = shallowRef(null)
  const cashValues = ref({ reason: '', password: '' })

  const readDoctype = () =>
    typeof doctype === 'function' ? doctype() : doctype
  const readName = () => (typeof name === 'function' ? name() : name)
  const currentUser = () => (getActivePinia() ? sessionStore().user || '' : '')

  async function readCashPlan(kind) {
    const dt = readDoctype()
    const target = readName()
    const status = await cashStatus(dt, target)
    if (
      readDoctype() !== dt ||
      readName() !== target ||
      confirmKind.value !== kind
    )
      return null
    cashPlan.value = planFor(status, currentUser(), kind)
    return cashPlan.value
  }

  async function ask(kind, openSheet) {
    confirmKind.value = kind
    confirmError.value = ''
    cashPlan.value = null
    cashValues.value = { reason: '', password: '' }
    if (kind === 'submit' || kind === 'cancel') {
      busy.value = true
      openSheet()
      try {
        await readCashPlan(kind)
      } finally {
        busy.value = false
      }
      return
    }
    openSheet()
  }

  async function cashStep(plan, kind) {
    const dt = readDoctype()
    const target = readName()
    const reason = cashValues.value.reason.trim()
    if (plan.mode === 'espera' || plan.mode === 'nadie') {
      close()
      return true
    }
    if (plan.mode === 'pedir') {
      const out = await askCancellation(dt, target, reason)
      close()
      toast.success(
        out?.already_requested
          ? 'Ya estaba pedida; el supervisor la firma en Control de efectivo'
          : `Pedida; avisamos a ${out?.notified === 1 ? '1 supervisor' : `${out?.notified || 0} supervisores`}`,
      )
      return true
    }
    if (plan.mode === 'firmar') {
      try {
        await signPosting(dt, target, kind, reason, cashValues.value.password)
      } finally {
        cashValues.value = { ...cashValues.value, password: '' }
      }
    }
    return false
  }

  async function runConfirm(onSuccess) {
    const action = confirmKind.value
    const plan = cashPlan.value
    const missing = planMissing(plan, cashValues.value)
    if (missing) {
      confirmError.value = missing
      return
    }
    busy.value = true
    confirmError.value = ''
    try {
      if (plan && (await cashStep(plan, action))) return
      await docApi('act', { doctype: readDoctype(), name: readName(), action })
      close()
      await onSuccess(action)
    } catch (e) {
      confirmError.value = errorText(e)
      // The guard moved under the sheet (a turn opened, a signature expired):
      // show the step it asks for now, in place of its raw refusal.
      if (action === 'submit' || action === 'cancel') {
        const before = cashPlan.value
        if ((await readCashPlan(action)) && !before) confirmError.value = ''
      }
    } finally {
      busy.value = false
    }
  }

  watch(isOpen, (now, prev) => {
    if (prev && !now) cashValues.value = { reason: '', password: '' }
  })

  return { cashPlan, cashValues, readCashPlan, ask, runConfirm }
}
