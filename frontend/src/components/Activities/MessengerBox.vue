<!--
  Messenger composer. Replies through the UNIFIED inbox endpoint
  doco_marketing.api.inbox.send_message(channel='messenger') — resolves the PSID,
  posts via the Page (24h window: free RESPONSE inside, else HUMAN_AGENT tag),
  records the Outgoing row + touchpoint, publishes realtime. Same emoji + attach UI
  as WhatsAppBox (IconPicker + FileUploader/Dropdown) for a consistent composer.
-->
<template>
  <div class="px-2 pb-2 pt-1.5 sm:px-10 sm:pb-3">
    <div v-if="holes.length" class="mb-1.5">
      <TemplateHoles
        :holes="holes"
        :template="holesTemplate"
        :context="docname"
        @fill="onHoleFill"
        @dismiss="holes = []"
      />
    </div>
    <!-- Meta's window: what a reply may say now -->
    <div class="mb-1.5 flex justify-center">
      <p
        class="chat-pill text-center"
        :class="window24h && !window24h.open && '!text-ink-amber-9'"
      >
        {{
          window24h?.open
            ? __(
                'Ventana de 24 h abierta · respuesta gratis ({0} h restantes)',
                [window24h.hoursLeft],
              )
            : window24h
              ? __(
                  'Fuera de la ventana de 24 h — Meta solo entrega con etiqueta de agente humano (sin promociones).',
                )
              : __(
                  'Fuera de la ventana de 24 h, Meta solo permite mensajes con etiqueta de agente humano.',
                )
        }}
      </p>
    </div>
    <div class="relative flex items-end gap-1.5 sm:gap-2">
      <SlashCommandMenu
        v-if="slashEnabled && slashOpen"
        class="!left-0"
        :items="slashItems"
        :active-index="slashIndex"
        :loading="catalogLoading"
        :catalog="catalog"
        :reference-doctype="doctype"
        :reference-name="docname"
        channel="messenger"
        @hover="setSlashIndex"
        @pick="(item) => slash.pick(item)"
      />
      <div class="chat-field">
        <div class="flex min-h-11 items-end sm:min-h-10">
          <FileUploader @success="(file) => uploadFile(file)">
            <template #default="{ openFileSelector }">
              <Dropdown :options="uploadOptions(openFileSelector)">
                <button
                  type="button"
                  class="chat-tool"
                  :title="__('Adjuntar')"
                  :aria-label="__('Adjuntar')"
                >
                  <span class="lucide-plus size-5.5" aria-hidden="true" />
                </button>
              </Dropdown>
            </template>
          </FileUploader>
          <IconPicker
            v-slot="{ togglePopover }"
            v-model="emoji"
            @update:modelValue="onEmoji"
          >
            <button
              type="button"
              class="chat-tool"
              :title="__('Emojis')"
              :aria-label="__('Emojis')"
              @click="togglePopover"
            >
              <span class="lucide-smile size-5.5" aria-hidden="true" />
            </button>
          </IconPicker>
          <textarea
            ref="textareaRef"
            v-model="text"
            rows="1"
            :placeholder="__('Mensaje')"
            :aria-label="__('Mensaje')"
            class="chat-write scb"
            @input="(e) => syncSlash(e.target)"
            @click="(e) => syncSlash(e.target)"
            @blur="slash.close()"
            @keydown="onKeydown"
          />
          <ChatMuelle />
          <CannedReplyPicker channel="Messenger" align="end" @pick="onCanned" />
          <button
            type="button"
            class="chat-tool"
            :title="__('Catálogo (o escribe /cat)')"
            :aria-label="__('Catálogo')"
            @click="emit('catalog', '')"
          >
            <span class="lucide-package size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <button
        type="button"
        class="chat-send press"
        :disabled="busy || !text.trim()"
        :title="__('Enviar')"
        :aria-label="__('Enviar')"
        @click="send"
      >
        <span class="lucide-send-horizontal size-5.5" aria-hidden="true" />
      </button>
    </div>
    <SendDocumentDialog
      v-if="commandsEnabled"
      v-model="docDialog.open"
      :reference-doctype="doctype"
      :reference-name="docname"
      :doctype="docDialog.doctype"
      :open-on="docDialog.docname"
      :open-as="docDialog.mode"
      channel="messenger"
      :catalog="catalog"
      @sent="() => emit('sent')"
    />
    <CobrarSheet
      v-if="charge.mounted"
      v-model:open="charge.open"
      :deal="docname"
      channel="messenger"
      :catalog="catalog"
      @sent="() => emit('sent')"
      @page="openPage"
    />
    <SaveTemplateDialog
      v-if="commandsEnabled"
      v-model="saveDialog.open"
      :body="saveDialog.body"
      @saved="() => loadCatalog({ fresh: true })"
    />
  </div>
</template>

<script setup>
import ChatMuelle from '@/components/chat/ChatMuelle.vue'
import { ref, watch, nextTick, defineAsyncComponent } from 'vue'
import { call, toast, FileUploader, Dropdown } from 'frappe-ui'
import IconPicker from '@/components/IconPicker.vue'
import CannedReplyPicker from '@/components/doco/inbox/CannedReplyPicker.vue'
import SlashCommandMenu from '@/components/Composer/SlashCommandMenu.vue'
import SendDocumentDialog from '@/components/Composer/SendDocumentDialog.vue'
import SaveTemplateDialog from '@/components/Composer/SaveTemplateDialog.vue'
import TemplateHoles from '@/components/Composer/TemplateHoles.vue'
import { useSlashMenu, stripSlash, fillHole } from '@/composables/slashCommands'
import {
  useComposerCommands,
  renderTemplate,
} from '@/composables/composerCommands'
import LucideImage from '~icons/lucide/image'
import LucideVideo from '~icons/lucide/video'
import LucideFile from '~icons/lucide/file'

const props = defineProps({
  doctype: { type: String, required: true },
  docname: { type: String, required: true },
  // { open: bool, hoursLeft?: int } | null — live Messenger 24h policy window.
  // null when we can't tell (no inbound yet); drives the composer note.
  window24h: { type: Object, default: null },
})
const emit = defineEmits(['sent', 'sending', 'failed', 'catalog'])
const CAT_RE = /^\/cat(alogo|álogo)?\b\s*/i

const text = ref('')
const busy = ref(false)
const emoji = ref('')
const fileType = ref('')
const textareaRef = ref(null)

// Messenger's canned replies double as the palette's local quick replies, so
// they still show when the command catalog cannot be loaded.
const cannedReplies = ref([])
let cannedLoaded = false
function loadCannedReplies() {
  if (cannedLoaded) return
  cannedLoaded = true
  call('doco_marketing.api.inbox.get_canned_replies', { channel: 'Messenger' })
    .then((rows) => {
      cannedReplies.value = (rows || []).map((r) => ({
        label: r.title,
        text: r.body,
      }))
    })
    .catch(() => {
      cannedLoaded = false
    })
}
const commands = useComposerCommands({
  channel: 'messenger',
  reference: () => ({ doctype: props.doctype, name: props.docname }),
  quickReplies: () => cannedReplies.value,
})
const {
  catalog,
  catalogLoading,
  loadCatalog,
  docDialog,
  charge,
  saveDialog,
  enabled: commandsEnabled,
} = commands
const slashEnabled = commandsEnabled
const slash = useSlashMenu({
  source: () => commands.items.value,
  onPick: onSlashPick,
})
const { open: slashOpen, ranked: slashItems, activeIndex: slashIndex } = slash
const setSlashIndex = (i) => (slashIndex.value = i)
const holes = ref([])
const holesTemplate = ref('')
watch(text, (v) => {
  if (!v) holes.value = []
})

function syncSlash(el) {
  if (!slashEnabled.value || !el) return slash.close()
  slash.update(el.value, el.selectionStart)
  if (!slashOpen.value) return
  loadCannedReplies()
  if (!catalog.value && !catalogLoading.value) loadCatalog()
}

function onKeydown(e) {
  if (slashOpen.value && slash.onKeydown(e)) return
  if (slashOpen.value && catalogLoading.value && e.key === 'Enter') {
    e.preventDefault()
    return
  }
  if (
    e.key === 'Enter' &&
    !e.shiftKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.metaKey
  ) {
    e.preventDefault()
    send()
  }
}

function focusAt(caret) {
  nextTick(() => {
    textareaRef.value?.focus?.()
    if (caret != null) textareaRef.value?.setSelectionRange?.(caret, caret)
  })
}

async function onSlashPick(item, parsed) {
  if (!item.available) {
    toast.error(item.reason || __('No disponible en esta conversación'))
    return
  }
  const rest = stripSlash(text.value, parsed)
  const kind = item.payload?.kind
  if (kind === 'templates') {
    text.value = rest ? `/ ${rest}` : '/'
    slash.update(text.value, 1)
    slash.scope.value = 'templates'
    focusAt(1)
    return
  }
  slash.close()
  text.value = rest
  if (kind === 'catalog') {
    text.value = ''
    emit('catalog', rest)
    return
  }
  if (kind === 'document') return commands.openDocument(item.payload.doctype)
  if (kind === 'charge') return commands.openCharge()
  if (kind === 'save_template') return commands.openSaveTemplate(rest)
  let body = item.payload.text || item.payload.body || ''
  if (item.type === 'template') {
    const r = await renderTemplate(item.payload, props.doctype, props.docname)
    body = r.text
    holes.value = r.holes
    holesTemplate.value = item.payload.id
  }
  onCanned(body)
}

function onHoleFill({ key, value }) {
  text.value = fillHole(text.value, key, value)
  holes.value = holes.value.filter((h) => h.key !== key)
  focusAt()
}

function onEmoji() {
  text.value += emoji.value
  textareaRef.value?.focus?.()
}
function onCanned(body) {
  text.value = text.value.trim() ? text.value + '\n' + body : body
  textareaRef.value?.focus?.()
}

function uploadOptions(openFileSelector) {
  return [
    {
      label: __('Imagen'),
      icon: LucideImage,
      onClick: () => {
        fileType.value = 'image'
        openFileSelector('image/*')
      },
    },
    {
      label: __('Video'),
      icon: LucideVideo,
      onClick: () => {
        fileType.value = 'video'
        openFileSelector('video/*')
      },
    },
    {
      label: __('Documento'),
      icon: LucideFile,
      onClick: () => {
        fileType.value = 'document'
        openFileSelector()
      },
    },
    ...(commandsEnabled.value && props.doctype === 'CRM Deal'
      ? [
          {
            label: __('Cotización o recibo'),
            icon: 'lucide-receipt',
            onClick: () => commands.openDocument(),
          },
          {
            label: __('Cobrar'),
            icon: 'lucide-circle-dollar-sign',
            onClick: () => commands.openCharge(),
          },
        ]
      : []),
  ]
}
const CobrarSheet = defineAsyncComponent(
  () => import('@/components/Composer/CobrarSheet.vue'),
)
const openPage = (name) =>
  commands.openDocument('Quotation', { docname: name, mode: 'page' })

async function uploadFile(file) {
  if (busy.value || !file?.file_url) return
  busy.value = true
  try {
    await call('doco_marketing.api.inbox.send_message', {
      reference_doctype: props.doctype,
      reference_name: props.docname,
      channel: 'messenger',
      attach: file.file_url,
    })
    emit('sent')
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo enviar el adjunto'))
  } finally {
    busy.value = false
  }
}

async function send() {
  const content = text.value.trim()
  if (CAT_RE.test(content)) {
    emit('catalog', content.replace(CAT_RE, ''))
    text.value = ''
    return
  }
  if (!content || busy.value) return
  busy.value = true
  // Optimistic-reply (#21): parent owns the pending bubble, keyed by this token.
  const clientToken = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  emit('sending', { clientToken, content })
  try {
    const serverId = await call('doco_marketing.api.inbox.send_message', {
      reference_doctype: props.doctype,
      reference_name: props.docname,
      channel: 'messenger',
      content,
    })
    text.value = ''
    emit('sent', { clientToken, serverId })
  } catch (e) {
    emit('failed', { clientToken })
    toast.error(e?.messages?.[0] || __('No se pudo enviar el mensaje'))
  } finally {
    busy.value = false
  }
}
</script>
