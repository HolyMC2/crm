<!--
  Forms — public lead-capture forms (native Web Forms targeting CRM Lead/Deal).
  The list is the queue: which forms are live, how many people used them lately,
  what those submissions became, and the actions to share or change each one.
  Data: crm.api.form.list_forms (manager-only, like the rest of the forms API).
-->
<template>
  <div class="relative flex min-h-0 w-full flex-1 flex-col bg-surface-base">
    <FormsEncuestasTabs />
    <!-- a phone has the title in the shell bar and «Nuevo formulario» as the FAB -->
    <div
      v-if="!isMobile"
      class="flex min-h-13 flex-none flex-wrap items-center justify-between gap-2 border-b border-outline-gray-1 px-5 py-2"
    >
      <div class="flex items-center gap-2">
        <h1 class="text-[0.9375rem] font-bold text-ink-gray-9">
          {{ __('Forms') }}
        </h1>
        <span
          v-if="rows.length"
          class="rounded-full bg-surface-gray-2 px-[9px] py-0.5 text-[0.71875rem] font-semibold text-ink-gray-6"
          >{{ rows.length }}</span
        >
      </div>
      <button
        class="flex items-center gap-1.5 rounded-6 px-3.5 py-[7px] text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-4"
        @click="openNew(null)"
      >
        <LucidePlus class="size-3.5" />
        {{ __('New form') }}
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div
        v-if="forms.loading && !forms.data"
        class="flex justify-center py-16"
      >
        <LoadingIndicator class="size-5 text-ink-gray-5" />
      </div>

      <!-- first run: the empty page is the template picker -->
      <div
        v-else-if="!rows.length"
        class="mx-auto flex max-w-3xl flex-col gap-5 px-5 py-10"
      >
        <div>
          <h2 class="text-xl font-semibold text-ink-gray-9">
            {{ __('Collect leads from a link') }}
          </h2>
          <p class="mt-1.5 max-w-xl text-p-base text-ink-gray-6">
            {{
              __(
                'Make a form, share its link or QR code on Instagram, WhatsApp or a flyer, and every answer lands in your CRM with an owner and a next step.',
              )
            }}
          </p>
        </div>
        <TemplateGrid :templates="templates.data || []" @pick="openNew" />
        <MetaLeadForms
          v-if="addonAvailable"
          class="mt-4"
          :rows="leadSources.data?.meta_lead_forms || []"
        />
      </div>

      <div
        v-else
        class="mx-auto flex max-w-5xl flex-col gap-3 p-4 sm:p-5"
        :class="isMobile ? 'pb-24' : ''"
      >
        <article
          v-for="f in rows"
          :key="f.name"
          class="rounded-7 border border-outline-gray-2 bg-surface-base transition-colors hover:border-outline-gray-3"
        >
          <div class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <RouterLink
              :to="{ name: 'Form', params: { formId: f.name } }"
              class="min-w-0 flex-1 rounded-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-4"
            >
              <div class="flex items-center gap-2">
                <span
                  class="size-2 shrink-0 rounded-full"
                  :class="
                    f.published ? 'bg-surface-green-3' : 'bg-surface-gray-4'
                  "
                  aria-hidden="true"
                />
                <h2
                  class="line-clamp-2 min-w-0 break-words text-base font-semibold text-ink-gray-9"
                >
                  {{ f.title }}
                </h2>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                  :class="
                    f.published
                      ? 'bg-surface-green-2 text-ink-green-7'
                      : 'bg-surface-gray-2 text-ink-gray-6'
                  "
                  >{{ f.published ? __('Published') : __('Draft') }}</span
                >
              </div>
              <!-- Phone: one line of what matters; the link lives in «Copiar enlace». -->
              <div class="mt-1 text-p-sm text-ink-gray-5 sm:hidden">
                {{ __('{0} envíos en 30 días', [f.stats?.last_30_days || 0]) }}
                ·
                {{
                  f.document_type === 'CRM Deal'
                    ? __('creates deals')
                    : __('creates leads')
                }}
              </div>
              <div
                class="mt-1 hidden truncate text-p-sm text-ink-gray-5 sm:block"
              >
                /crm-form/{{ f.route }} ·
                {{
                  f.document_type === 'CRM Deal'
                    ? __('creates deals')
                    : __('creates leads')
                }}
              </div>
              <div v-if="chips(f).length" class="mt-2 flex flex-wrap gap-1.5">
                <span
                  v-for="c in chips(f)"
                  :key="c.key"
                  class="inline-flex items-center gap-1 rounded-5 px-1.5 py-0.5 text-xs"
                  :class="
                    c.warn
                      ? 'bg-surface-amber-2 text-ink-amber-9'
                      : 'bg-surface-gray-2 text-ink-gray-7'
                  "
                >
                  <component :is="c.icon" class="size-3" />
                  {{ c.label }}
                </span>
              </div>
            </RouterLink>

            <!-- numbers: recent use first, then what it turned into -->
            <dl
              class="hidden grid-cols-3 gap-4 text-center sm:grid sm:w-72 sm:shrink-0"
            >
              <div>
                <dt class="text-xs text-ink-gray-5">{{ __('7 days') }}</dt>
                <dd class="text-lg font-semibold tabular-nums text-ink-gray-9">
                  {{ f.stats?.last_7_days || 0 }}
                </dd>
              </div>
              <div>
                <dt class="text-xs text-ink-gray-5">{{ __('30 days') }}</dt>
                <dd class="text-lg font-semibold tabular-nums text-ink-gray-9">
                  {{ f.stats?.last_30_days || 0 }}
                </dd>
              </div>
              <div>
                <dt class="text-xs text-ink-gray-5">{{ __('Total') }}</dt>
                <dd class="text-lg font-semibold tabular-nums text-ink-gray-9">
                  {{ f.stats?.total || 0 }}
                </dd>
              </div>
            </dl>
          </div>

          <div
            class="flex items-center justify-between gap-2 border-t border-outline-gray-1 px-4 py-2 sm:flex-wrap"
          >
            <div class="min-w-0 flex-1 text-p-sm text-ink-gray-6 sm:flex-none">
              <template v-if="f.stats?.last_submission">
                {{
                  __('Last submission {0}', [
                    relativeTime(f.stats.last_submission),
                  ])
                }}
                <template v-if="outcomeText(f)">
                  · {{ outcomeText(f) }}</template
                >
              </template>
              <template v-else>{{ __('No submissions yet') }}</template>
            </div>
            <!-- Phone: one ⋯ opens every action in a sheet (three buttons ran
                 off the card at 305px) -->
            <button
              v-if="isMobile"
              type="button"
              class="-my-1 -mr-2 flex size-11 items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
              :aria-label="__('More actions for {0}', [f.title])"
              data-testid="form-actions"
              @click="openActions(f)"
            >
              <span
                class="lucide-ellipsis-vertical size-5"
                aria-hidden="true"
              />
            </button>
            <div v-else class="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                :icon-left="LucideLink"
                :label="__('Copy link')"
                @click="copyLink(f)"
              />
              <Button
                size="sm"
                variant="ghost"
                :label="__('QR code')"
                @click="
                  $router.push({
                    name: 'Form',
                    params: { formId: f.name },
                    query: { tab: 'share' },
                  })
                "
              >
                <template #prefix><LucideQrCode class="size-4" /></template>
              </Button>
              <Dropdown align="end" :options="rowMenu(f)">
                <Button
                  size="sm"
                  variant="ghost"
                  :icon="LucideEllipsis"
                  :aria-label="__('More actions for {0}', [f.title])"
                  @click="isConfirmingDelete = false"
                />
              </Dropdown>
            </div>
          </div>
        </article>

        <MetaLeadForms
          v-if="addonAvailable"
          class="mt-4"
          :rows="leadSources.data?.meta_lead_forms || []"
        />
      </div>
    </div>
    <Fab
      v-if="isMobile && rows.length"
      :label="__('Nuevo formulario')"
      @click="openNew(null)"
    />
  </div>

  <NewFormDialog v-model="showNew" :initial-template="newTemplate" />
  <template v-if="isMobile">
    <BottomSheet
      :open="!!actionsFor"
      :title="actionsFor?.title || ''"
      flush
      @update:open="(open) => !open && (actionsFor = null)"
    >
      <ListRow
        v-for="a in phoneActions"
        :key="a.key"
        :icon="a.icon"
        :title="a.label"
        :subtitle-tone="a.danger ? 'danger' : ''"
        :subtitle="a.hint || ''"
        @click="runPhoneAction(a.key)"
      />
    </BottomSheet>
    <BottomSheet
      :open="!!qrFor"
      :title="__('Código QR')"
      @update:open="(open) => !open && (qrFor = null)"
    >
      <div class="flex flex-col items-center gap-3 pb-2">
        <p class="text-center text-p-sm text-ink-gray-6">{{ qrFor?.title }}</p>
        <div
          class="flex size-56 items-center justify-center rounded-6 border border-outline-gray-2 bg-white p-2"
        >
          <img
            v-if="qrSrc"
            :src="qrSrc"
            :alt="__('QR code for {0}', [qrFor?.title || ''])"
            class="size-full"
            data-testid="form-qr"
          />
          <LoadingIndicator v-else class="size-5 text-ink-gray-5" />
        </div>
        <Button
          size="md"
          :label="__('Descargar PNG')"
          :icon-left="LucideDownload"
          :disabled="!qrSvg"
          @click="downloadQrPng"
        />
      </div>
    </BottomSheet>
  </template>
</template>

<script setup>
import {
  Button,
  Dropdown,
  LoadingIndicator,
  call,
  createResource,
  toast,
} from 'frappe-ui'
import { useTelemetry } from '@framework/ui'
import LucidePlus from '~icons/lucide/plus'
import LucideQrCode from '~icons/lucide/qr-code'
import LucideUser from '~icons/lucide/user'
import LucideMegaphone from '~icons/lucide/megaphone'
import LucideBell from '~icons/lucide/bell'
import LucideShieldCheck from '~icons/lucide/shield-check'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'
import TemplateGrid from '@/components/Forms/TemplateGrid.vue'
import FormsEncuestasTabs from '@/components/encuestas/FormsEncuestasTabs.vue'
import MetaLeadForms from '@/components/Forms/channels/MetaLeadForms.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import { addonAvailable } from '@/utils/crmCapabilities'
import NewFormDialog from '@/components/Forms/NewFormDialog.vue'
import { outcome, publicUrl } from '@/components/Forms/formModel'
import { formPhoneActions } from '@/components/Forms/formPhoneActions'
import { usersStore } from '@/stores/users'
import { ConfirmDelete, copyToClipboard } from '@/utils'
import { relativeTime } from '@/utils/display'
import { isMobile } from '@/composables/breakpoint'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import Fab from '@/components/ui/Fab.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import LucidePen from '~icons/lucide/pen'
import LucideInbox from '~icons/lucide/inbox'
import LucideExternalLink from '~icons/lucide/external-link'
import LucideCopy from '~icons/lucide/copy'
import LucideLink from '~icons/lucide/link'
import LucideEllipsis from '~icons/lucide/ellipsis'
import LucideDownload from '~icons/lucide/download'

const router = useRouter()
const { capture } = useTelemetry()
const { getUser } = usersStore()

const forms = createResource({ url: 'crm.api.form.list_forms', auto: true })
const templates = createResource({
  url: 'crm.api.form.get_form_templates',
  cache: 'crm-form-templates',
  auto: true,
})
const rows = computed(() => forms.data || [])

// addon: Facebook/Messenger lead forms and per-channel submission counts
const leadSources = createResource({
  url: 'doco_marketing.api.form_channels.lead_sources',
  auto: addonAvailable.value,
})
const byChannel = computed(() =>
  Object.fromEntries(
    (leadSources.data?.forms || []).map((f) => [f.name, f.by_channel || {}]),
  ),
)

const showNew = ref(false)
// null opens the picker; a key (or '' for blank) jumps to naming it
const newTemplate = ref(null)
function openNew(key) {
  newTemplate.value = key === undefined ? null : key
  showNew.value = true
}

function chips(f) {
  const a = f.after_submit || {}
  const out = []
  if (f.incompatible_fields)
    out.push({
      key: 'outside',
      icon: LucideTriangleAlert,
      label: __('Made outside the builder: {0} fields to clean up', [
        f.incompatible_fields,
      ]),
      warn: true,
    })
  if (a.assign_to)
    out.push({
      key: 'owner',
      icon: LucideUser,
      label: getUser(a.assign_to)?.full_name || a.assign_to,
    })
  if (a.notify)
    out.push({
      key: 'notify',
      icon: LucideBell,
      label: __('{0} notified', [a.notify]),
    })
  if (a.campaign)
    out.push({ key: 'campaign', icon: LucideMegaphone, label: __('Follow-up') })
  const viaWhatsApp = byChannel.value[f.name]?.whatsapp
  if (viaWhatsApp)
    out.push({
      key: 'whatsapp',
      icon: WhatsAppIcon,
      label: __('{0} via WhatsApp', [viaWhatsApp]),
    })
  if (a.consent)
    out.push({
      key: 'consent',
      icon: LucideShieldCheck,
      label: __('Asks consent'),
    })
  return out
}

function outcomeText(f) {
  const o = outcome(f.stats, f.document_type)
  if (!o) return ''
  if (f.document_type === 'CRM Lead')
    return o.won
      ? __('{0}% became deals, {1} won', [o.rate, o.won])
      : __('{0}% became deals', [o.rate])
  return __('{0}% won', [o.rate])
}

function copyLink(f) {
  copyToClipboard(publicUrl(window.location.origin, f.route))
  capture('form_embed_copied', { embed_type: 'link', source: 'list' })
}

async function setPublished(f, value) {
  try {
    await call('crm.api.form.set_published', {
      name: f.name,
      published: value ? 1 : 0,
    })
    if (value) capture('form_published', { source: 'list' })
    toast.success(value ? __('Form published') : __('Form unpublished'))
  } catch (e) {
    toast.error(e?.messages?.[0] || __('Could not update form'))
  } finally {
    forms.reload()
  }
}

async function duplicate(f) {
  try {
    const doc = await call('crm.api.form.duplicate_form', { name: f.name })
    toast.success(__('Copy created as a draft'))
    // The builder is desk-only (Shell D3): on a phone the copy shows in the list.
    if (isMobile.value) forms.reload()
    else router.push({ name: 'Form', params: { formId: doc.name } })
  } catch (e) {
    toast.error(e?.messages?.[0] || __('Could not duplicate form'))
  }
}

const isConfirmingDelete = ref(false)
// Phone: the row's actions as one sheet; delete asks once more in place.
const actionsFor = ref(null)
const confirmingPhoneDelete = ref(false)
function openActions(f) {
  confirmingPhoneDelete.value = false
  actionsFor.value = f
}
function closeActions() {
  actionsFor.value = null
}
// The builder is desk-only (Shell D3), so the phone sheet never routes there
// (components/Forms/formPhoneActions.js lists what it offers).
const phoneActions = computed(() =>
  formPhoneActions(actionsFor.value, {
    confirmingDelete: confirmingPhoneDelete.value,
  }),
)
async function runPhoneAction(key) {
  const f = actionsFor.value
  if (!f) return
  if (key === 'delete' && !confirmingPhoneDelete.value) {
    confirmingPhoneDelete.value = true
    return
  }
  closeActions()
  if (key === 'copy') copyLink(f)
  else if (key === 'qr') openQr(f)
  else if (key === 'public')
    window.open(publicUrl(window.location.origin, f.route), '_blank')
  else if (key === 'publish') setPublished(f, !f.published)
  else if (key === 'duplicate') duplicate(f)
  else if (key === 'delete') {
    await call('crm.api.form.delete_form', { name: f.name })
    forms.reload()
    toast.success(__('Form deleted'))
  }
}

// Phone: the form's QR in a sheet (same server SVG as the builder's Share tab).
const qrFor = ref(null)
const qrSvg = ref('')
const qrSrc = computed(() =>
  qrSvg.value
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg.value)}`
    : '',
)
let qrSeq = 0
async function openQr(f) {
  const seq = ++qrSeq
  qrFor.value = f
  qrSvg.value = ''
  try {
    const svg = await call('crm.api.form.get_form_qr', {
      name: f.name,
      url: publicUrl(window.location.origin, f.route),
    })
    if (seq === qrSeq) qrSvg.value = svg
  } catch (e) {
    if (seq === qrSeq) {
      qrFor.value = null
      toast.error(e?.messages?.[0] || __('Could not make the QR code'))
    }
  }
}
// print-ready PNG: the SVG drawn onto a 1024px canvas
function downloadQrPng() {
  const f = qrFor.value
  const img = new Image()
  img.onload = () => {
    const size = 1024
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(img, 0, 0, size, size)
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = `${f?.route || 'form'}-plain-qr.png`
    a.click()
    capture('form_qr_downloaded', { channel: 'plain', source: 'list' })
  }
  img.src = qrSrc.value
}

function rowMenu(f) {
  return [
    {
      label: __('Edit'),
      icon: LucidePen,
      onClick: () => router.push({ name: 'Form', params: { formId: f.name } }),
    },
    {
      label: __('Submissions'),
      icon: LucideInbox,
      onClick: () =>
        router.push({
          name: 'Form',
          params: { formId: f.name },
          query: { tab: 'submissions' },
        }),
    },
    {
      label: __('Open public page'),
      icon: LucideExternalLink,
      onClick: () =>
        window.open(publicUrl(window.location.origin, f.route), '_blank'),
    },
    {
      label: f.published ? __('Unpublish') : __('Publish'),
      icon: f.published ? 'eye-off' : 'eye',
      onClick: () => setPublished(f, !f.published),
    },
    {
      label: f.incompatible_fields
        ? __('Duplicate as a clean form')
        : __('Duplicate'),
      icon: LucideCopy,
      onClick: () => duplicate(f),
    },
    ...ConfirmDelete({
      isConfirmingDelete,
      onConfirmDelete: async () => {
        await call('crm.api.form.delete_form', { name: f.name })
        forms.reload()
        toast.success(__('Form deleted'))
      },
    }),
  ]
}
</script>
