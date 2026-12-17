// The documentos engine's shared record parts for the richer purchase pages
// (Compra orden, Compra solicitud, Gasto factura; Shell SPEC §6 DD2/DD5/DD6/DD7):
// the «⋯» tools sheet, the stepper, «Creado desde», Conexiones and Actividad.
// Those pages keep their own payload and layout; the kit loads the engine's
// record bundle after the page has painted (A2) and runs the same tools as
// DocumentoRecord. One composable, two small components (head and body).
import { errorText as sentenceOf } from '@/utils/errorText'
import { getActivePinia } from 'pinia'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { isWide } from '@/composables/breakpoint'
import { docApi, errorText } from '@/documentos/api'
import {
  askCancellation,
  cashPlan as planFor,
  cashStatus,
  planMissing,
  signPosting,
} from '@/documentos/cajaAbierta'
import { loadProfile } from '@/documentos/profiles'
import { sessionStore } from '@/stores/session'
import {
  documentRoute,
  floorRoute,
  listRoute,
  profileFor,
} from '@/documentos/registry'
import {
  confirmCopy,
  copyText,
  deskUrl,
  shareDocument,
  shellUrl,
  toolsFor,
  uploadAttachment,
} from '@/documentos/tools'
import { feminineNoun, kindLabel } from '@/utils/display'
import { provideSalaRecord } from '@/salas/record'
import { useAssistantContext } from '@/components/assistant/screenContext'

// Packages that land on their own (same discovery as DocumentoRecord).
const AVISAME = import.meta.glob('../avisame.js')
const AJUSTES = import.meta.glob('../../ajustes/ajustes.js')
const PENDIENTES = import.meta.glob('../../pendientes/RecordPendientes.vue')
const ASSISTANT = import.meta.glob('../../assistant/useAssistant.js')

/** `doctype`: the record's doctype; `name`: a getter of its name; `title`: a getter of the party or name the worker reads; `changed`: what to run after a tool changed the document (the page reloads its own payload); `modified`: a getter of the page's own `modified`, so the kit follows the page's saves; `pageTools`: a getter of the page's own tools for «⋯» (toolsFor entries: { key, label, icon, allowed, reason, hint }), run by `onPageTool(key)`. */
export function useRecordKit(
  doctype,
  { name, title, changed, modified, pageTools, onPageTool } = {},
) {
  const route = useRoute()
  const router = useRouter()
  const record = ref(null)
  const profile = shallowRef(null)
  const busy = ref(false)
  const open = ref('') // tools · comment · assign · print · confirm · avisame · correo
  const confirmKind = ref('')
  const confirmError = ref('')
  const cashPlan = shallowRef(null)
  const cashValues = ref({ reason: '', password: '' })
  const avisame = ref(false)
  const ajustes = shallowRef(null)
  const assistant = shallowRef(null)

  const recordName = computed(() => String(name?.() || ''))
  // The record island's room door (crm.salas) reads which record this is.
  provideSalaRecord(doctype, recordName)
  const entry = computed(() => profileFor(doctype))
  const kind = kindLabel(doctype) || doctype
  const noun = feminineNoun(kind)
    ? `la ${kind.toLowerCase()}`
    : `el ${kind.toLowerCase()}`
  const who = computed(() => title?.() || record.value?.header?.title || '')
  const scopeLabel = computed(() =>
    who.value ? `${noun} de ${who.value}` : noun,
  )
  const scopeTitle = computed(() =>
    who.value ? `${kind} de ${who.value}` : kind,
  )
  const link = computed(() => shellUrl(route.path))

  // «Pregúntale a Muelle» opens about THIS record: the sheet sends its
  // doctype and name, never just the screen's title (a bill is not «Gastos»).
  useAssistantContext(() =>
    recordName.value && recordName.value !== 'nuevo'
      ? { doctype, name: recordName.value, title: scopeTitle.value }
      : null,
  )

  const stages = computed(() =>
    record.value && profile.value?.stages
      ? profile.value.stages(record.value) || null
      : null,
  )

  const extra = computed(() => {
    const out = [...(pageTools?.() || [])]
    if (ajustes.value)
      out.push({
        key: 'ajustes',
        label: 'Ficha completa',
        icon: 'lucide-sliders-horizontal',
        allowed: true,
        hint: 'Cada campo con lo que hace',
      })
    if (Object.keys(PENDIENTES).length)
      out.push({
        key: 'pendiente',
        label: 'Nuevo pendiente',
        icon: 'lucide-circle-check',
        allowed: true,
        hint: 'Queda ligado a este documento',
      })
    if (assistant.value?.assistantEnabled?.value)
      out.push({
        key: 'preguntar',
        label: 'Pregúntale a Muelle sobre esta ficha',
        icon: 'lucide-sparkles',
        allowed: true,
      })
    // «Enviar por correo» (the PDF and a template), as on DocumentoRecord.
    const email = record.value?.actions?.email
    if (email)
      out.push({
        key: 'correo',
        label: 'Enviar por correo',
        icon: 'lucide-mail',
        allowed: !!email.allowed,
        reason: email.reason || '',
        hint: 'Con el PDF y una plantilla',
      })
    return out
  })
  const tools = computed(() =>
    record.value
      ? toolsFor(record.value, {
          wide: isWide.value,
          avisame: avisame.value,
          extra: extra.value,
        })
      : [],
  )
  const confirmCopyFor = computed(() => {
    const copy = confirmCopy(confirmKind.value, {
      noun,
      title: who.value,
      doctype,
    })
    return cashPlan.value && copy ? { ...copy, ...cashPlan.value } : copy
  })

  let seq = 0
  // Why the last load failed: «⋯» says it instead of doing nothing.
  let failure = ''
  async function load() {
    if (!recordName.value || recordName.value === 'nuevo') return
    const mine = ++seq
    try {
      const [loaded, own] = await Promise.all([
        docApi('record', { doctype, name: recordName.value }),
        profile.value
          ? profile.value
          : loadProfile({ doctype, entry: entry.value }),
      ])
      if (mine !== seq) return
      profile.value = own
      record.value = loaded
      failure = ''
      loadExtras()
    } catch (error) {
      // The page shows its own errors; the kit only stays out of the way.
      if (mine === seq) {
        record.value = null
        failure = errorText(error)
      }
    }
  }

  async function loadExtras() {
    const [av] = Object.values(AVISAME)
    if (av && !avisame.value) {
      try {
        avisame.value = ((await av()).AVISAME_DOCTYPES || []).includes(doctype)
      } catch {
        avisame.value = false
      }
    }
    const [aj] = Object.values(AJUSTES)
    if (aj && !ajustes.value) {
      try {
        ajustes.value = (await aj()).ajustesRoute || null
      } catch {
        ajustes.value = null
      }
    }
    const [as] = Object.values(ASSISTANT)
    if (as && !assistant.value) {
      try {
        assistant.value = await as()
      } catch {
        assistant.value = null
      }
    }
  }

  function setActivity(activity) {
    if (record.value && activity) record.value = { ...record.value, activity }
  }

  async function after(message) {
    if (message) toast.success(message)
    await load()
    await changed?.()
  }

  function currentUser() {
    return getActivePinia() ? sessionStore().user || '' : ''
  }

  async function readCashPlan(kindKey) {
    const target = recordName.value
    const status = await cashStatus(doctype, target)
    if (recordName.value !== target || confirmKind.value !== kindKey)
      return null
    cashPlan.value = planFor(status, currentUser(), kindKey)
    return cashPlan.value
  }

  async function ask(kindKey) {
    confirmKind.value = kindKey
    confirmError.value = ''
    cashPlan.value = null
    cashValues.value = { reason: '', password: '' }
    if (kindKey === 'submit' || kindKey === 'cancel') {
      busy.value = true
      open.value = 'confirm'
      try {
        await readCashPlan(kindKey)
      } finally {
        busy.value = false
      }
      return
    }
    open.value = 'confirm'
  }

  async function cashStep(plan, kindKey) {
    const reason = cashValues.value.reason.trim()
    if (plan.mode === 'espera' || plan.mode === 'nadie') {
      open.value = ''
      return true
    }
    if (plan.mode === 'pedir') {
      const out = await askCancellation(doctype, recordName.value, reason)
      open.value = ''
      toast.success(
        out?.already_requested
          ? 'Ya estaba pedida; el supervisor la firma en Control de efectivo'
          : `Pedida; avisamos a ${out?.notified === 1 ? '1 supervisor' : `${out?.notified || 0} supervisores`}`,
      )
      return true
    }
    if (plan.mode === 'firmar') {
      try {
        await signPosting(
          doctype,
          recordName.value,
          kindKey,
          reason,
          cashValues.value.password,
        )
      } finally {
        cashValues.value = { ...cashValues.value, password: '' }
      }
    }
    return false
  }

  async function doConfirm() {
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
      await docApi('act', { doctype, name: recordName.value, action })
      open.value = ''
      if (action === 'delete') {
        toast.success('Borrador eliminado')
        return router.replace(
          entry.value ? listRoute(entry.value) : floorRoute(doctype),
        )
      }
      await after(action === 'submit' ? 'Confirmado' : 'Cancelado')
    } catch (e) {
      confirmError.value = errorText(e)
      if (action === 'submit' || action === 'cancel') {
        const before = cashPlan.value
        if ((await readCashPlan(action)) && !before) confirmError.value = ''
      }
    } finally {
      busy.value = false
    }
  }

  const fileInput = ref(null)
  async function onFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    busy.value = true
    try {
      await uploadAttachment({ doctype, name: recordName.value, file })
      await after('Archivo adjuntado')
    } catch (e) {
      toast.error(sentenceOf(e, 'No se pudo subir el archivo.'))
    } finally {
      busy.value = false
    }
  }

  function onShared(result) {
    if (result === 'copied') toast.success('Enlace copiado')
    else if (result === 'failed') toast.error('No se pudo compartir.')
  }

  async function onTool(key) {
    if ((pageTools?.() || []).some((tool) => tool.key === key))
      return onPageTool?.(key)
    const nuevo = (query) => {
      const to = documentRoute(doctype, 'nuevo', { hint: record.value?.doc })
      router.push({
        path: to?.path || floorRoute(doctype, 'nuevo').path,
        query,
      })
    }
    switch (key) {
      case 'assign':
      case 'comment':
      case 'print':
      case 'avisame':
      case 'tag':
      case 'team':
      case 'correo':
        open.value = key
        break
      case 'attach':
        fileInput.value?.click()
        break
      case 'share':
        onShared(
          await shareDocument({
            doctype,
            name: recordName.value,
            title: `${kind} ${recordName.value}`,
            url: link.value,
          }),
        )
        break
      case 'duplicate':
        nuevo({ duplicar: recordName.value })
        break
      case 'amend':
        nuevo({ modificar: recordName.value })
        break
      case 'link':
        if (await copyText(link.value)) toast.success('Enlace copiado')
        else toast.error('No se pudo copiar el enlace')
        break
      case 'cancel':
      case 'delete':
        await ask(key)
        break
      case 'ajustes':
        router.push(ajustes.value(doctype, recordName.value))
        break
      case 'pendiente':
        router.push({
          path: '/pendientes',
          query: {
            create: 1,
            reference_type: doctype,
            reference_name: recordName.value,
            reference_label: scopeTitle.value,
            return_to: `/crm${route.fullPath}`,
          },
        })
        break
      case 'preguntar':
        assistant.value?.openAssistant?.({ text: '' })
        break
      case 'desk':
        window.open(deskUrl(doctype, recordName.value), '_blank', 'noopener')
        break
    }
  }

  // After the page painted: the bundle carries Conexiones (get_open_count), so
  // it must never hold up the page's own first paint.
  onMounted(() => {
    const later =
      globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 200))
    later(() => load())
  })
  watch(
    () => modified?.(),
    (now, before) => {
      if (now && before && now !== before && record.value) load()
    },
  )
  // A new order gets its name on save (no name → a name): load then too.
  watch(recordName, (now, before) => {
    if (now && now !== before && now !== 'nuevo') {
      record.value = null
      load()
    }
  })

  watch(open, (now, prev) => {
    if (prev === 'confirm' && now !== 'confirm')
      cashValues.value = { reason: '', password: '' }
  })

  return {
    doctype,
    kind,
    record,
    stages,
    profile,
    printFormats: computed(() => profile.value?.printFormats || null),
    tools,
    busy,
    open,
    confirmCopyFor,
    confirmError,
    cashPlan,
    cashValues,
    scopeLabel,
    scopeTitle,
    noun,
    link,
    recordName,
    fileInput,
    avisame,
    load,
    onTool,
    onFile,
    onShared,
    doConfirm,
    setActivity,
    after,
    // Before the bundle is in (or after it failed): load it, then open.
    openTools: async () => {
      if (!recordName.value || recordName.value === 'nuevo') return
      if (!record.value) await load()
      if (record.value) open.value = 'tools'
      else
        toast.error(
          failure
            ? `No se pudieron abrir las herramientas. ${failure}`
            : 'No se pudieron abrir las herramientas.',
        )
    },
  }
}
