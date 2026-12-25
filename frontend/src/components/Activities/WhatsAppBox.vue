<template>
  <!-- what the team writes for itself: which of its two kinds, and the way back
       to the customer (never offered where there is no record to keep it) -->
  <div
    v-if="mode !== 'reply'"
    class="flex items-center gap-1.5 px-2 pt-2 sm:px-10"
    role="radiogroup"
    :aria-label="__('Solo para el equipo')"
    data-testid="composer-team"
  >
    <button
      v-for="m in TEAM_MODES"
      :key="m.value"
      type="button"
      role="radio"
      :aria-checked="mode === m.value"
      :class="[
        chipClass(mode === m.value),
        mode !== m.value && '!bg-[var(--chat-chip)]',
      ]"
      @click="mode = m.value"
    >
      {{ __(m.label) }}
    </button>
    <button
      type="button"
      class="press ml-auto flex size-9 items-center justify-center rounded-full bg-[var(--chat-chip)] text-[var(--chat-meta)]"
      :title="__('Volver a responder al cliente')"
      :aria-label="__('Volver a responder al cliente')"
      data-testid="composer-to-reply"
      @click="toReply"
    >
      <span class="lucide-x size-5" aria-hidden="true" />
    </button>
  </div>

  <!-- Saved replies and templates live in the «/» menu (the «Respuestas y
       plantillas» button opens it). Where that menu is not available (no
       addon, an unknown number's thread) the same button opens this panel. -->
  <div
    v-if="mode === 'reply' && quickBarOpen && !slashEnabled"
    class="flex flex-wrap items-center gap-1.5 px-2 pt-2 sm:px-10"
    data-testid="quick-panel"
  >
    <button
      v-for="(qr, i) in quickReplies.data || []"
      :key="`qr-${i}`"
      type="button"
      class="chat-pill press truncate"
      :title="qr.text"
      @click="insertQuickReply(qr), (quickBarOpen = false)"
    >
      {{ qr.label }}
    </button>
    <button
      v-for="t in replyOnly ? [] : quickTemplates.data || []"
      :key="`tpl-${t.name}`"
      type="button"
      class="chat-pill press truncate"
      :title="t.template"
      @click="emit('pickTemplate', t.name), (quickBarOpen = false)"
    >
      {{ templateLabel(t.name) }}
    </button>
    <button
      type="button"
      class="chat-pill press flex items-center"
      :title="__('Edit quick replies')"
      :aria-label="__('Edit quick replies')"
      @click="openEditor"
    >
      <LucidePen class="size-4" />
    </button>
  </div>

  <!-- ✨ suggestions (tap to insert into the composer; verbatim send attributes canned:ai) -->
  <div
    v-if="suggestions.length"
    class="flex flex-wrap items-center gap-1.5 px-2 pt-2 sm:px-10"
  >
    <button
      v-for="(sg, i) in suggestions"
      :key="'sg' + i"
      type="button"
      class="chat-pill press line-clamp-2 text-left !text-[var(--chat-ink)]"
      :title="sg"
      @click="useSuggestion(sg)"
    >
      {{ sg }}
    </button>
    <button
      type="button"
      class="chat-pill press flex items-center"
      :title="__('Descartar sugerencias')"
      :aria-label="__('Descartar sugerencias')"
      @click="suggestions = []"
    >
      <span class="lucide-x size-4" aria-hidden="true" />
    </button>
  </div>

  <!-- unresolved {{variables}} of the template just inserted -->
  <div v-if="mode === 'reply' && holes.length" class="px-2 pt-2 sm:px-10">
    <TemplateHoles
      :holes="holes"
      :template="holesTemplate"
      :context="doc.name || ''"
      @fill="onHoleFill"
      @dismiss="holes = []"
    />
  </div>

  <!-- WhatsApp's 24 h: past them only an approved template goes out, so the way to
       send one is right here instead of a message that comes back refused -->
  <div
    v-if="mode === 'reply' && replyWindowNotice"
    class="flex flex-wrap items-center justify-center gap-1.5 px-2 pt-2 sm:px-10"
    data-testid="composer-window"
  >
    <span class="chat-pill !text-ink-amber-9">{{
      replyWindowNotice.text
    }}</span>
    <button
      v-if="replyWindowNotice.closed"
      type="button"
      class="press rounded-full bg-[var(--chat-action)] px-3 py-1.5 text-sm font-medium text-[var(--chat-action-ink)]"
      data-testid="composer-window-template"
      @click="emit('openTemplates')"
    >
      {{ __('Elegir plantilla') }}
    </button>
  </div>

  <!-- the field and its one round button, as WhatsApp has them: it records while
       there is nothing to send and sends once there is -->
  <div
    class="relative flex items-end gap-1.5 px-2 pb-2 pt-1.5 sm:gap-2 sm:px-10 sm:pb-3"
    v-bind="$attrs"
    data-testid="composer-drop"
    @dragenter.prevent="onDragOver"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <SlashCommandMenu
      v-if="slashEnabled && slashOpen"
      :items="slashItems"
      :active-index="slashIndex"
      :loading="catalogLoading"
      :catalog="catalog"
      :reference-doctype="doctype"
      :reference-name="doc.name || ''"
      channel="whatsapp"
      :manage-label="__('Edit quick replies')"
      @hover="setSlashIndex"
      @pick="(item) => slash.pick(item)"
      @manage="slash.close(), openEditor()"
    />
    <input ref="fileInput" type="file" class="hidden" @change="onFilePicked" />
    <!-- camera-direct (spec 1.3): capture="environment" opens the rear camera,
         one tap for a photo of the equipo -->
    <input
      ref="cameraInput"
      type="file"
      accept="image/*"
      capture="environment"
      class="hidden"
      @change="onCameraCapture"
    />
    <div
      class="chat-field"
      :data-mode="mode"
      :data-drop="dropping || undefined"
    >
      <!-- the message being answered -->
      <div
        v-if="mode === 'reply' && reply?.message"
        class="chat-quote !mb-0 !flex items-start gap-2"
        data-testid="composer-quote"
      >
        <div class="min-w-0 flex-1">
          <div class="font-semibold text-[var(--chat-accent)]">
            {{ reply.type == 'Incoming' ? reply.from_name : __('You') }}
          </div>
          <div class="line-clamp-2" v-html="sanitizeHTML(reply.message)" />
        </div>
        <button
          type="button"
          class="press -mr-1 flex size-7 flex-none items-center justify-center rounded-full text-[var(--chat-meta)]"
          :title="__('Quitar la cita')"
          :aria-label="__('Quitar la cita')"
          @click="reply = {}"
        >
          <span class="lucide-x size-4" aria-hidden="true" />
        </button>
      </div>
      <!-- pending attach (a picked file, a catálogo photo), sent with the edited text;
           a picked photo shows at once and uploads behind, a thin line over its foot
           the progress -->
      <div
        v-if="mode === 'reply' && (picked || whatsapp.attach)"
        class="flex items-center"
      >
        <span
          class="relative inline-flex max-w-full items-center gap-2 overflow-hidden bg-[var(--chat-quote)] py-1 pr-2.5 text-xs text-[var(--chat-ink)]"
          :class="[
            picked?.thumb
              ? 'rounded-5 pl-1'
              : picked?.error
                ? 'rounded-5 pl-2.5'
                : 'rounded-full pl-2.5',
            picked?.error && 'flex-wrap',
          ]"
          data-testid="pending-attach"
        >
          <img
            v-if="picked?.thumb"
            :src="picked.thumb"
            :alt="attachKindLabel(picked.kind || 'image')"
            class="size-16 flex-none rounded-4 bg-surface-gray-4 object-cover"
            decoding="async"
            @error="picked.thumb = ''"
          />
          <span
            v-else
            class="lucide-file size-4 flex-none text-[var(--chat-meta)]"
            aria-hidden="true"
          />
          <span v-if="picked?.error" class="min-w-0 flex-1 basis-48">
            <span class="font-semibold text-ink-red-7">{{
              __('Not uploaded.')
            }}</span>
            {{ picked.error }}
          </span>
          <!-- the picture says what goes; without one, its kind -->
          <span v-else-if="!picked?.thumb" class="min-w-0 flex-1">
            {{
              attachKindLabel(
                picked?.kind || whatsapp.content_type || 'image',
              ) || attachKindLabel('document')
            }}
          </span>
          <!-- on a phone the reason takes the line and these go under it -->
          <span class="ml-auto flex items-center gap-2">
            <Button
              v-if="picked?.error && !picked.final"
              variant="ghost"
              size="sm"
              @mousedown.prevent
              @click="retryPicked"
            >
              {{ __('Retry') }}
            </Button>
            <button
              type="button"
              class="press -m-2 p-2 text-[var(--chat-meta)]"
              :aria-label="__('Quitar adjunto')"
              :title="__('Quitar adjunto')"
              @click="removeAttachment"
            >
              <span class="lucide-x block size-4" aria-hidden="true" />
            </button>
          </span>
          <span
            v-if="picked && !picked.url && !picked.error"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="Math.round(picked.progress * 100)"
            :aria-label="__('Subiendo archivo…')"
            class="absolute h-0.5 overflow-hidden rounded-full bg-[var(--chat-quote)]"
            :class="
              picked.thumb
                ? 'bottom-2 left-2 w-14'
                : 'bottom-0.5 left-3 right-3'
            "
          >
            <span
              class="block h-full rounded-full bg-[var(--chat-action)]"
              :style="{
                width: `${Math.max(4, Math.round(picked.progress * 100))}%`,
              }"
            />
          </span>
        </span>
      </div>

      <!-- the recording takes the field's place; the field is hidden, not
           unmounted, so stopping is one frame -->
      <div
        v-if="mode === 'reply' && recording"
        class="flex min-h-11 items-center gap-2 sm:min-h-10"
      >
        <button
          type="button"
          class="chat-tool"
          :title="__('Cancelar')"
          :aria-label="__('Cancelar')"
          @click="cancelRecording"
        >
          <span class="lucide-trash-2 size-5.5" aria-hidden="true" />
        </button>
        <span
          class="size-2.5 flex-none animate-pulse rounded-full bg-surface-red-7"
          aria-hidden="true"
        />
        <span class="num flex-none">
          {{ Math.floor(recSecs / 60) }}:{{
            String(recSecs % 60).padStart(2, '0')
          }}
        </span>
        <span
          class="min-w-0 flex-1 truncate pr-3 text-sm text-[var(--chat-meta)]"
          >{{ __('Grabando nota de voz…') }}</span
        >
      </div>
      <div
        v-show="!(mode === 'reply' && recording)"
        class="flex min-h-11 items-end sm:min-h-10"
      >
        <!-- with a mouse «+» goes first, as WhatsApp Web has it -->
        <Dropdown
          v-if="mode === 'reply' && !isMobile"
          :options="attachOptions"
          side="top"
        >
          <button
            type="button"
            class="chat-tool"
            :title="__('Adjuntar')"
            :aria-label="__('Adjuntar')"
          >
            <span class="lucide-plus size-5.5" aria-hidden="true" />
          </button>
        </Dropdown>
        <IconPicker
          v-if="mode === 'reply'"
          v-slot="{ togglePopover }"
          v-model="emoji"
          @update:modelValue="
            () => {
              content += emoji
              composerEl()?.focus()
              capture('whatsapp_emoji_added')
            }
          "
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
          v-if="mode !== 'comment'"
          ref="textareaRef"
          v-model="content"
          rows="1"
          enterkeyhint="send"
          class="chat-write scb"
          :placeholder="placeholder"
          :aria-label="placeholder"
          @focus="markRead"
          @blur="slash.close()"
          @input="onTyping"
          @paste="onPaste"
          @click="onCaretMove"
          @keydown="onSlashKeydown"
          @keydown.enter.stop="(e) => onEnter(e)"
        />
        <!-- Internal comment: mention-capable rich editor so @mentions notify
             (notify_mentions parses <span class="mention" data-id>…). Plain Enter
             is left to the editor (newline / pick mention); Ctrl/Cmd+Enter sends.
             Capture phase so we intercept before tiptap's own Enter handling. -->
        <div
          v-else
          class="min-w-0 flex-1 px-3 py-2"
          :title="__('Ctrl/⌘+Enter to send')"
          @keydown.ctrl.enter.capture.prevent.stop="dispatchSend()"
          @keydown.meta.enter.capture.prevent.stop="dispatchSend()"
        >
          <TextEditor
            :key="commentEditorKey"
            :content="commentHtml"
            :editable="true"
            :editor-class="['prose-sm max-w-none min-h-6']"
            :mentions="users"
            :placeholder="placeholder"
            @change="commentHtml = $event"
          />
        </div>
        <template v-if="mode === 'reply'">
          <ChatMuelle
            :draft="rewriter?.options || []"
            :field="fieldHelp"
            :busy="suggestLoading || !!rewriter?.busy"
          />
          <RewriteMenu
            v-if="aiEnabled && onRecord"
            ref="rewriter"
            bare
            :text="content"
            :reference-doctype="doctype"
            :reference-name="doc.name || ''"
            @update="setRewritten"
          />
          <template v-if="!isMobile">
            <button
              v-if="hasReplies"
              type="button"
              class="chat-tool"
              :title="__('Respuestas y plantillas (o escribe /)')"
              :aria-label="__('Respuestas y plantillas')"
              :aria-expanded="slashOpen || quickBarOpen"
              data-testid="replies-button"
              @mousedown.prevent
              @click="openReplies"
            >
              <span
                class="lucide-message-square-text size-5"
                aria-hidden="true"
              />
            </button>
            <button
              v-if="!replyOnly"
              type="button"
              class="chat-tool"
              :title="__('Private note')"
              :aria-label="__('Private note')"
              data-testid="composer-note"
              @click="toNote"
            >
              <span class="lucide-sticky-note size-5" aria-hidden="true" />
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              class="chat-tool"
              :title="__('Adjuntar')"
              :aria-label="__('Adjuntar')"
              data-testid="composer-attach"
              @click="openAttach"
            >
              <span class="lucide-paperclip size-5.5" aria-hidden="true" />
            </button>
            <!-- it leaves the room to the words once there are some -->
            <button
              v-if="!content"
              type="button"
              class="chat-tool large-text:!hidden"
              :title="__('Tomar foto')"
              :aria-label="__('Tomar foto')"
              @click="cameraInput?.click()"
            >
              <span class="lucide-camera size-5.5" aria-hidden="true" />
            </button>
          </template>
        </template>
      </div>
    </div>
    <button
      type="button"
      class="chat-send press"
      :data-mode="mode"
      :disabled="round.disabled"
      :title="round.label"
      :aria-label="round.label"
      data-testid="composer-send"
      @mousedown.prevent
      @click="round.go"
    >
      <span :class="[round.icon, 'size-5.5']" aria-hidden="true" />
      <span class="sr-only">{{ round.label }}</span>
    </button>
  </div>
  <ChatAttachSheet
    v-if="attachMounted"
    v-model:open="attachOpen"
    :options="attachOptions"
  />

  <!-- quick replies editor -->
  <Dialog v-model="showEditor" :title="__('Quick replies')" size="lg">
    <template #default>
      <p class="mb-3 text-sm text-ink-gray-5">
        {{
          __(
            'Shared with your whole team. Click a chip to drop its text into the reply box.',
          )
        }}
      </p>
      <div class="flex flex-col gap-2">
        <div v-for="(row, i) in draft" :key="i" class="flex items-start gap-2">
          <TextInput
            v-model="row.label"
            type="text"
            class="w-40 shrink-0"
            :placeholder="__('Label')"
          />
          <Textarea
            v-model="row.text"
            class="w-full"
            :rows="2"
            :placeholder="__('Message text…')"
          />
          <Button
            variant="ghost"
            :icon="LucideTrash2"
            class="mt-1 shrink-0"
            @click="draft.splice(i, 1)"
          />
        </div>
        <Button
          variant="subtle"
          :icon-left="LucidePlus"
          :label="__('Add quick reply')"
          class="self-start"
          @click="draft.push({ label: '', text: '' })"
        />
      </div>
    </template>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="showEditor = false" />
        <Button
          variant="solid"
          :label="__('Save')"
          :loading="quickRepliesSave.loading"
          @click="saveQuickReplies"
        />
      </div>
    </template>
  </Dialog>

  <!-- / palette follow-ups: document send + save as template -->
  <SendDocumentDialog
    v-if="commandsEnabled"
    v-model="docDialog.open"
    :reference-doctype="doctype"
    :reference-name="doc.name || ''"
    :doctype="docDialog.doctype"
    :open-on="docDialog.docname"
    :open-as="docDialog.mode"
    channel="whatsapp"
    :catalog="catalog"
    :send="deliverDocument"
    @sent="onDocumentSent"
  />
  <CobrarSheet
    v-if="charge.mounted"
    v-model:open="charge.open"
    :deal="doc.name || ''"
    channel="whatsapp"
    :recipient="toOverride || doc.mobile_no || ''"
    :catalog="catalog"
    @sent="onDocumentSent"
    @page="openPage"
  />
  <SaveTemplateDialog
    v-if="commandsEnabled"
    v-model="saveDialog.open"
    :body="saveDialog.body"
    @saving="(row) => putTemplate(row)"
    @saved="(row, local) => putTemplate(row, local)"
    @refused="(local) => putTemplate(null, local)"
  />
  <TallerPhotoSheet
    v-if="tallerPhotos.mounted"
    v-model:open="tallerPhotos.open"
    :doctype="doctype"
    :name="doc.name || ''"
    :to="toOverride || doc.mobile_no || ''"
    :account="whatsappAccount"
    :preselect="tallerPhotos.preselect"
    @sent="onTallerPhotosSent"
  />
</template>

<script setup>
import IconPicker from '@/components/IconPicker.vue'
import SlashCommandMenu from '@/components/Composer/SlashCommandMenu.vue'
import SendDocumentDialog from '@/components/Composer/SendDocumentDialog.vue'
import { linkIn } from '@/components/chat/linkProgress'
import SaveTemplateDialog from '@/components/Composer/SaveTemplateDialog.vue'
import TemplateHoles from '@/components/Composer/TemplateHoles.vue'
import {
  useSlashMenu,
  stripSlash,
  fillHole,
  templateLabel,
} from '@/composables/slashCommands'
import {
  useComposerCommands,
  renderTemplate,
  sendDocument,
} from '@/composables/composerCommands'
import { sanitizeHTML } from '@/utils'
import { useTelemetry } from '@framework/ui'
import {
  createResource,
  call,
  Textarea,
  TextInput,
  Dialog,
  Dropdown,
  Button,
  toast,
} from 'frappe-ui'
import ChatMuelle from '@/components/chat/ChatMuelle.vue'
import { chipClass } from '@/components/ui'
import { mediaKind, prepareImage } from '@/components/ui/imageFiles'
import '@/components/chat/chat.css'
import { useTapWrites } from '@/composables/useTapWrites'
import { TextEditor } from '@/components/Controls/lazyTextEditor'
import { usersStore } from '@/stores/users'
import { isMobile } from '@/composables/breakpoint'
import {
  notifyTyping,
  aiEnabled,
  composerDraft,
  hasTaller,
  tallerPhotosRequest,
} from '@/composables/inbox'
import { addonAvailable } from '@/utils/crmCapabilities'
import {
  discardOutbox,
  keepReply,
  keepReplyFile,
  loadOutboxSheet,
  replyUploaded,
  sendKept,
  waitKept,
} from '@/composables/outbox'
import {
  conversationKey,
  localNow,
  lost as answerLost,
  queueSends,
  sendMessage,
  updateSend,
} from '@/composables/threadSends'
import { displayName } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { replyWindow, windowNotice } from '@/utils/messengerOrigin'
import { ahead, noSignal } from '@/utils/signal'
import { useNow } from '@vueuse/core'
import { uploadReply } from '@/utils/uploadReply'
import {
  ref,
  reactive,
  nextTick,
  watch,
  computed,
  onBeforeUnmount,
  defineAsyncComponent,
} from 'vue'
import LucidePen from '~icons/lucide/pen'
import LucideTrash2 from '~icons/lucide/trash-2'
import LucidePlus from '~icons/lucide/plus'
import { afterThread } from '@/utils/threadGate'
import { sendCustomerSignal } from '@/composables/customerSignals'
import {
  attachKind,
  attachKindLabel,
  attachProblem,
  firstFile,
} from '@/utils/composerAttach'

const props = defineProps({
  doctype: { type: String, default: '' },
  // The record's name, known before the record itself (`doc`) has loaded.
  docname: { type: String, default: '' },
  // When the Deal has multiple Contacts, the parent tab strip overrides the
  // `to` number per active tab. Falls back to doc.mobile_no for single-Contact
  // Deals + all Leads (their .mobile_no IS the chat target).
  toOverride: { type: String, default: '' },
  // Whom that number belongs to, as the thread names them; empty = the record's name.
  toName: { type: String, default: '' },
  // The business number the customer wrote to; empty = the default outgoing account.
  whatsappAccount: { type: String, default: '' },
  // Unassigned/orphan threads: only the WhatsApp reply applies (no reference doc
  // for notes/comments/templates). Sends a reference-less WhatsApp Message to the
  // number; it stays in the "Sin asignar" thread until the number is converted.
  replyOnly: { type: Boolean, default: false },
})

const emit = defineEmits([
  'pickTemplate',
  'activity',
  'catalog',
  'openTemplates',
])

// /cat <query> (or /catálogo) in the composer opens the catalog picker instead of sending.
const CAT_RE = /^\/cat(alogo|álogo)?\b\s*/i
function maybeCatalog() {
  if (!addonAvailable.value) return false
  const txt = (content.value || '').trim()
  if (mode.value === 'reply' && CAT_RE.test(txt)) {
    emit('catalog', txt.replace(CAT_RE, ''))
    content.value = ''
    return true
  }
  return false
}

const doc = defineModel({ type: Object, default: () => ({}) })
const whatsapp = defineModel('whatsapp', { type: Object, default: () => ({}) })
const reply = defineModel('reply', { type: Object, default: () => ({}) })

const { capture } = useTelemetry()

const textareaRef = ref(null)
const composerEl = () => textareaRef.value
const emoji = ref('')
// The saved replies' panel, for composers without the «/» menu (see openReplies).
const quickBarOpen = ref(false)

const content = ref('')
const fileType = ref('')

// Internal-comment rich editor (mentions). Remount via key to clear after send.
const commentHtml = ref('')
const commentEditorKey = ref(0)

const { users: usersList, getUser } = usersStore()
const users = computed(
  () =>
    usersList.data?.crmUsers
      ?.filter((u) => u.enabled)
      .map((u) => ({ label: u.full_name.trimEnd(), value: u.name })) || [],
)

const commentEmpty = computed(
  () => !commentHtml.value || commentHtml.value === '<p></p>',
)

const mode = ref('reply')
// What the team writes for itself: a note pinned over the thread, or a comment
// that can name a teammate.
const TEAM_MODES = [
  { value: 'note', label: 'Private note' },
  { value: 'comment', label: 'Internal' },
]
// Each keeps its own words: a note for the team never waits in the field that
// answers the customer, one tap from being sent.
const drafts = { reply: '', note: '', comment: '' }
watch(
  mode,
  (now, before) => {
    drafts[before] = content.value
    content.value = drafts[now]
    drafts[now] = ''
  },
  { flush: 'sync' },
)
function toNote() {
  mode.value = 'note'
  show()
}
function toReply() {
  mode.value = 'reply'
  show()
}

// the field grows with its words, up to about six lines
function fitWords() {
  const el = composerEl()
  if (!el) return
  el.style.height = 'auto'
  if (el.scrollHeight) el.style.height = `${el.scrollHeight}px`
}
watch([content, mode], () => nextTick(fitWords))

const onRecord = computed(() =>
  ['CRM Deal', 'CRM Lead'].includes(props.doctype),
)
const canSuggest = computed(
  () => aiEnabled.value && !props.replyOnly && onRecord.value,
)

const placeholder = computed(() => {
  if (mode.value === 'note') return __('Private note — only your team sees it…')
  if (mode.value === 'comment') return __('Internal comment for your team…')
  return __('Mensaje')
})

// The last message this number sent, and whether WhatsApp still lets us write freely.
const digits = (v) => String(v || '').replace(/\D/g, '')
const now = useNow({ interval: 60000 })
const replyWindowNotice = computed(() => {
  // an unknown number's chat says it itself, with its own way on
  if (props.replyOnly || !onRecord.value) return null
  const rows = whatsapp.value?.data
  if (!Array.isArray(rows)) return null
  const peer = digits(props.toOverride).slice(-10)
  const win = replyWindow(
    rows
      .filter(
        (m) =>
          m?.type === 'Incoming' && (!peer || digits(m.from).endsWith(peer)),
      )
      .map((m) => ({ direction: 'in', timestamp: m.creation })),
    now.value.getTime(),
    'whatsapp',
  )
  if (win.state === 'template')
    return {
      closed: true,
      text: __('Pasaron 24 h: WhatsApp solo deja enviarle una plantilla.'),
    }
  const notice = windowNotice(win, now.value.getTime())
  return notice && notice.tone !== 'gray' ? notice : null
})

// The round button: what it does now, with its icon. A second tap right after a
// send lands on the mic that took its place: it was meant for the send.
const DOUBLE_TAP_MS = 400
let sentAt = -DOUBLE_TAP_MS
function sendTapped() {
  sentAt = performance.now()
  dispatchSend()
}
function micTapped() {
  if (performance.now() - sentAt > DOUBLE_TAP_MS) startRecording()
}
const round = computed(() => {
  if (mode.value !== 'reply')
    return {
      label: mode.value === 'note' ? __('Save note') : __('Comment'),
      icon: 'lucide-check',
      disabled:
        mode.value === 'comment' ? commentEmpty.value : !content.value.trim(),
      go: dispatchSend,
    }
  const send = { label: __('Enviar'), icon: 'lucide-send-horizontal' }
  if (recording.value)
    return { ...send, disabled: recUploading.value, go: sendRecording }
  const nothing =
    !content.value.trim() && !picked.value && !whatsapp.value.attach
  // the mic hides where this browser records nothing Meta takes
  if (nothing && recMime)
    return {
      label: __('Grabar nota de voz'),
      icon: 'lucide-mic',
      go: micTapped,
    }
  return { ...send, disabled: nothing, go: sendTapped }
})

const quickReplies = createResource({
  url: 'crm.api.whatsapp.get_quick_replies',
  cache: 'whatsapp_quick_replies',
})

const quickTemplates = createResource({
  url: 'crm.api.whatsapp.get_quick_templates',
  params: { reference_doctype: props.doctype },
  cache: ['whatsapp_quick_templates', props.doctype],
})
// after the conversation's messages (utils/threadGate); a revisit shows the
// cached chips at once while they refresh
afterThread(() => {
  quickReplies.fetch()
  quickTemplates.fetch()
  ahead(loadOutboxSheet)
})

// Track a quick reply dropped into an empty composer, so a verbatim send can be
// attributed as canned (doco_automation_source="canned:<label>"). Cleared the
// moment the agent edits or types anything else.
const lastCanned = ref(null)
function insertQuickReply(qr) {
  const text = typeof qr === 'string' ? qr : qr.text
  const wasEmpty = !content.value
  content.value = content.value
    ? `${content.value.replace(/\s*$/, '')} ${text}`
    : text
  lastCanned.value =
    wasEmpty && typeof qr !== 'string' ? { label: qr.label, text } : null
  nextTick(() => composerEl()?.focus())
  capture('whatsapp_quick_reply_used')
}
// Drop the canned tag the moment the agent edits the inserted text — so a sent
// message is only attributed canned when it goes out verbatim.
watch(content, (v) => {
  if (lastCanned.value && (v || '').trim() !== lastCanned.value.text.trim())
    lastCanned.value = null
  if (!v) holes.value = []
})

// «Respuestas y plantillas»: the «/» menu where it exists (saved replies,
// templates and commands in one searchable list), else the replies' panel.
// Always offered while replying: it is also where the saved replies are edited.
const hasReplies = computed(() => mode.value === 'reply')
function openReplies() {
  if (!slashEnabled.value) {
    quickBarOpen.value = !quickBarOpen.value
    return
  }
  if (slashOpen.value) return slash.close()
  if (!content.value.startsWith('/'))
    content.value = content.value ? `/ ${content.value}` : '/'
  focusComposer(1)
  nextTick(() => syncSlash(composerEl()))
}

// `/` at the start of the message opens commands, templates and quick replies.
// Without the addon (or outside reply mode) none of this renders and the
// composer behaves exactly as before; `/cat` keeps working through maybeCatalog.
const commands = useComposerCommands({
  channel: 'whatsapp',
  reference: () => ({ doctype: props.doctype, name: doc.value?.name }),
  quickReplies: () => quickReplies.data || [],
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
const slashEnabled = computed(
  () => commandsEnabled.value && mode.value === 'reply' && !props.replyOnly,
)
const slash = useSlashMenu({
  source: () => commands.items.value,
  onPick: onSlashPick,
})
const { open: slashOpen, ranked: slashItems, activeIndex: slashIndex } = slash
const setSlashIndex = (i) => (slashIndex.value = i)

// Unresolved {{holes}} of the template last inserted.
const holes = ref([])
const holesTemplate = ref('')

function syncSlash(el) {
  if (!slashEnabled.value || !el) return slash.close()
  slash.update(el.value, el.selectionStart)
  if (slashOpen.value && !catalog.value && !catalogLoading.value) loadCatalog()
}
function onCaretMove(e) {
  syncSlash(e?.target)
}
// Arrow/Tab/Escape while the palette is open; Enter goes through onEnter.
function onSlashKeydown(e) {
  if (e.key === 'Enter' || !slashOpen.value) return
  slash.onKeydown(e)
}

function focusComposer(caret) {
  nextTick(() => {
    const el = composerEl()
    el?.focus()
    if (caret != null) el?.setSelectionRange?.(caret, caret)
  })
}

async function onSlashPick(item, parsed) {
  if (!item.available) {
    toast.error(item.reason || __('No disponible en esta conversación'))
    return
  }
  const rest = stripSlash(content.value, parsed)
  const kind = item.payload?.kind
  if (kind === 'templates') {
    content.value = rest ? `/ ${rest}` : '/'
    slash.update(content.value, 1)
    slash.scope.value = 'templates'
    focusComposer(1)
    return
  }
  slash.close()
  content.value = rest
  if (kind === 'catalog') {
    content.value = ''
    emit('catalog', rest)
    return
  }
  if (kind === 'document') return commands.openDocument(item.payload.doctype)
  if (kind === 'charge') return commands.openCharge()
  if (kind === 'save_template') return commands.openSaveTemplate(rest)
  if (item.type === 'meta') {
    emit('pickTemplate', item.payload.id)
    return
  }
  if (item.type === 'quick') return insertQuickReply(item.payload)
  if (item.type === 'template') {
    const r = await renderTemplate(item.payload, props.doctype, doc.value.name)
    insertQuickReply({
      label: item.payload.title || item.payload.id,
      text: r.text,
    })
    holes.value = r.holes
    holesTemplate.value = item.payload.id
  }
}

// A filled hole keeps the canned attribution: the text is still the template.
function onHoleFill({ key, value }) {
  const next = fillHole(content.value, key, value)
  if (lastCanned.value && content.value.trim() === lastCanned.value.text.trim())
    lastCanned.value = { ...lastCanned.value, text: next }
  content.value = next
  holes.value = holes.value.filter((h) => h.key !== key)
  focusComposer()
}

function onDocumentSent(res) {
  if (res?.inThread) return
  if (res?.channel === 'whatsapp') whatsapp.value?.reload?.()
  else emit('activity')
}

// «Enviar documento» on WhatsApp: the dialog closes at the tap and the document is a
// bubble in the thread, sent in the conversation's order. The answer names its row; a
// refusal takes the bubble away and reopens the dialog with why (the promise rejects).
// A lost answer keeps the bubble until a read of the thread, and «Reintentar» looks
// in the thread before it sends again. Any other channel has no bubble here: null
// hands the send back to the dialog, which shows it going.
function deliverDocument(payload) {
  const key = conversationKey(props.doctype, recordName())
  if (payload.channel !== 'whatsapp' || !key) return null
  const known = new Set((whatsapp.value.data || []).map((row) => row.name))
  let tried = false
  return new Promise((resolve, reject) => {
    queueSends(
      key,
      [
        {
          message: payload.caption || '',
          content_type: payload.asPage ? 'text' : 'document',
          to: payload.to,
          match: { message: payload.caption || '' },
        },
      ],
      async () => {
        if (tried && (await documentInThread(known, payload.asPage)))
          return [{ drop: true }]
        tried = true
        let res
        try {
          res = await sendDocument(payload)
        } catch (error) {
          if (answerLost(error)) throw error
          reject(error)
          return [{ drop: true }]
        }
        resolve({ ...(res || {}), inThread: true })
        const id = res?.sent?.[0] || null
        // its row came with the realtime echo before this answer
        if (id && (whatsapp.value.data || []).some((row) => row.name === id))
          return [{ drop: true }]
        return [{ ok: true, serverId: id }]
      },
    )
  })
}

// After a lost answer: a document this conversation did not have at the tap went out.
async function documentInThread(known, asPage) {
  const rows = await call('crm.api.whatsapp.get_whatsapp_messages', {
    reference_doctype: props.doctype,
    reference_name: doc.value.name,
  })
  const sent = (rows || []).some(
    (row) =>
      row.type === 'Outgoing' &&
      (asPage ? !!linkIn(row.message) : row.content_type === 'document') &&
      !known.has(row.name),
  )
  if (sent) whatsapp.value?.reload?.()
  return sent
}

// «Guardar como plantilla»: the template is in the «/» menu at the tap, the saved row
// takes its place, and a refusal takes it out (the dialog reopens with why).
function putTemplate(row, local = null) {
  const current = catalog.value
  if (!current) return
  const rest = (current.templates || []).filter(
    (t) => t !== local && t.id !== local?.id && t.id !== row?.id,
  )
  catalog.value = { ...current, templates: row ? [...rest, row] : rest }
}

const showEditor = ref(false)
const draft = ref([])

function openEditor() {
  draft.value = (quickReplies.data || []).map((r) => ({ ...r }))
  if (!draft.value.length) draft.value.push({ label: '', text: '' })
  showEditor.value = true
}

const quickRepliesSave = createResource({
  url: 'crm.api.whatsapp.save_quick_replies',
  onSuccess() {
    quickReplies.reload()
    showEditor.value = false
    toast.success(__('Quick replies saved'))
    capture('whatsapp_quick_replies_saved')
  },
  onError(error) {
    toast.error(error.messages?.[0] || __('Failed to save quick replies'))
  },
})

function saveQuickReplies() {
  const cleaned = draft.value
    .map((r) => ({
      label: (r.label || '').trim(),
      text: (r.text || '').trim(),
    }))
    .filter((r) => r.text)
  quickRepliesSave.submit({ quick_replies: JSON.stringify(cleaned) })
}

function show() {
  nextTick(() => composerEl()?.focus())
}

// MediaRecorder → upload_file → the normal attach send path (content_type audio).
// Container preference matters: Meta's media API accepts ogg/opus + mp4/aac but
// NOT webm — prefer the compatible ones and hide the mic when only webm exists.
const recMime = ['audio/ogg;codecs=opus', 'audio/mp4'].find(
  (m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m),
)
const recording = ref(false)
const recUploading = ref(false)
const recSecs = ref(0)
const REC_MAX_SECS = 300
let _rec = null
let _recChunks = []
let _recTimer = null
let _recStream = null

async function startRecording() {
  if (recording.value || !recMime) return
  try {
    _recStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (e) {
    toast.error(__('Permiso de micrófono denegado'))
    return
  }
  // this recording's own parts: a recorder still stopping never writes into the next
  const chunks = []
  _recChunks = chunks
  _rec = new MediaRecorder(_recStream, { mimeType: recMime })
  _rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  _rec.start(1000)
  recording.value = true
  recSecs.value = 0
  _recTimer = setInterval(() => {
    recSecs.value++
    if (recSecs.value >= REC_MAX_SECS) sendRecording() // hard cap — never record forever
  }, 1000)
  capture('whatsapp_voice_record_start')
}

function _teardownRec() {
  clearInterval(_recTimer)
  _recStream?.getTracks().forEach((t) => t.stop())
  _recStream = null
  recording.value = false
}

function removeAttachment() {
  if (picked.value) return dropPicked()
  whatsapp.value.attach = ''
  whatsapp.value.content_type = 'text'
}

function cancelRecording() {
  try {
    if (_rec && _rec.state !== 'inactive') _rec.stop()
  } catch {
    // The browser may have stopped recording already; teardown still releases the stream.
  }
  _teardownRec()
  _recChunks = []
}

// The recording, once the recorder has handed over its last part (or null for an
// accidental tap). The bar leaves at once, and the mic is free for the next one:
// this recording keeps its own parts and stream.
function stopRecording() {
  const rec = _rec
  const chunks = _recChunks
  const stream = _recStream
  _rec = null
  _recChunks = []
  _recStream = null
  clearInterval(_recTimer)
  // A recorder whose track ended (a call took the mic, a headset left) has
  // stopped already: its stop event is gone, and the conversation's sends wait on this.
  const stopped =
    rec.state === 'inactive'
      ? Promise.resolve()
      : new Promise((res) => {
          rec.onstop = res
          rec.onerror = res
        })
  try {
    if (rec.state !== 'inactive') rec.stop()
  } catch {
    // The browser may already be stopping; its onstop handler finishes the recording.
  }
  recording.value = false
  return stopped.then(() => {
    stream?.getTracks().forEach((t) => t.stop())
    const blob = new Blob(chunks, { type: recMime.split(';')[0] })
    return blob.size < 1000 ? null : blob // accidental tap — nothing worth sending
  })
}

function recordingFile(blob) {
  const ext = recMime.startsWith('audio/ogg') ? 'ogg' : 'm4a'
  return new File([blob], `nota-voz-${Date.now()}.${ext}`, { type: blob.type })
}

async function sendRecording() {
  if (!_rec || recUploading.value) return
  const key = conversationKey(props.doctype, recordName())
  if (key) {
    queueVoice(key, stopRecording())
    capture('whatsapp_voice_sent')
    return
  }
  recUploading.value = true
  try {
    const blob = await stopRecording()
    if (!blob) return
    await sendVoiceWithoutThread(recordingFile(blob))
    capture('whatsapp_voice_sent')
  } finally {
    recUploading.value = false
  }
}

// In a conversation's thread the recording is a bubble at the tap and plays from
// it as soon as the recorder hands it over; the upload and the send follow in the
// conversation's order, and «Reintentar» sends the file already uploaded. With no
// answer it waits on this device (composables/outbox).
function queueVoice(key, recorded) {
  const record = recordNow()
  const at = Date.now()
  const name = nameNow()
  const args = replyArgs({ attach: '', content_type: 'audio' })
  const unsent = `nota-voz-${Date.now()}`
  let file = null
  let url = ''
  const [bubble] = queueSends(
    key,
    [
      {
        content_type: 'audio',
        to: args.to,
        match: { message: unsent, attach: unsent },
      },
    ],
    async ([b]) => {
      if (!file) {
        const blob = await recorded
        if (!blob) return [{ drop: true }]
        file = recordingFile(blob)
      }
      const uploaded = (to) => {
        url = to
        updateSend(b, { match: { message: url, attach: url } })
      }
      const id = await keepWithFile({ ...args, attach: url }, file, at, name)
      try {
        if (id) return [await sendKept(id, { file, uploaded })]
        if (!url) uploaded(await uploadReply(file, file.name, record))
      } catch (error) {
        if (url) throw error
        return [{ reason: __('No se pudo subir la nota de voz') }]
      }
      return [await sendMessage({ ...args, message: '', attach: url })]
    },
  )
  recorded.then((blob) => {
    if (blob) updateSend(bubble, { local: URL.createObjectURL(blob) })
  })
}

// camera-direct attach: the captured photo waits over the composer as a pending
// image the agent can caption before sending (NOT auto-sent).
const cameraInput = ref(null)
const fileInput = ref(null)
const recordName = () => props.docname || doc.value?.name || ''
const recordNow = () => ({ doctype: props.doctype, name: recordName() })
// The customer's number, from the thread or from this conversation's record, never the
// one shown before it. '' while neither has loaded: the queue asks the server then.
const sendsTo = () => {
  const loaded =
    !props.docname ||
    String(doc.value?.name || '').toLowerCase() === props.docname.toLowerCase()
  return props.toOverride || (loaded && doc.value?.mobile_no) || ''
}

// The file picked for the reply (the camera, «+», a drop or a paste) shows over the
// composer at once and uploads behind, a photo cut to 2000 px first, one upload after
// another. «Enviar» does not wait: the bubble shows the file and its send waits in
// the conversation's order for the upload (queuePicked). A failed upload keeps the
// file with why and «Reintentar».
const picked = ref(null)
const uploads = useTapWrites()

function pickFile(file, kind = '') {
  if (!file || recording.value) return null
  const photo = mediaKind(file.name, file.type) === 'image'
  // a photo is weighed by what travels, after it is cut down
  const shrink = photo && (!kind || kind === 'image')
  const problem =
    shrink && file.size > 0 ? '' : attachProblem(file, kind || attachKind(file))
  if (problem) {
    toast.error(problem)
    return null
  }
  dropPicked()
  mode.value = 'reply'
  const local = localUrl(file)
  const item = reactive({
    original: file,
    file: shrink ? null : file,
    name: file.name || `archivo-${Date.now()}`,
    kind: kind || attachKind(file),
    chosen: kind,
    local,
    thumb: photo ? local : '',
    url: '',
    progress: 0,
    error: '',
    final: false,
    ready: null,
    abort: null,
    dropped: false,
  })
  picked.value = item
  uploadPicked(item)
  return item
}

function uploadPicked(item) {
  const record = recordNow()
  item.error = ''
  item.final = false
  item.progress = 0
  item.ready = uploads.enqueue(async () => {
    if (item.dropped)
      throw Object.assign(new Error('dropped'), { aborted: true })
    if (!item.file) {
      // as WhatsApp sends a photo: a JPEG, a screenshot included
      item.file = await prepareImage(item.original, { keepPng: false })
      item.cut?.(item.file)
      if (!item.chosen) item.kind = attachKind(item.file)
    }
    const problem = attachProblem(item.file, item.kind)
    if (problem)
      throw Object.assign(new Error(problem), {
        messages: [problem],
        final: true,
      })
    try {
      item.url = await uploadReply(item.file, item.name, record, {
        progress: (p) => (item.progress = p),
        abort: (stop) => (item.abort = stop),
      })
    } finally {
      item.abort = null
    }
    return item.url
  })
  item.ready.catch((error) => {
    if (error?.aborted) return
    item.error = errorText(error, __('No se pudo subir el archivo'))
    item.final = !!error?.final
  })
  return item.ready
}

// «Reintentar» on the chip: the same file up again (its outcome shows on the chip).
function retryPicked() {
  if (picked.value) uploadPicked(picked.value)
}

// ✕ on the chip, or a new file in its place: the upload stops and the picture is freed.
function dropPicked() {
  const item = picked.value
  if (!item) return
  picked.value = null
  item.dropped = true
  item.abort?.()
  if (item.local) URL.revokeObjectURL(item.local)
}

// The file as a picture this page can show now ('' where the browser makes none).
function localUrl(file) {
  try {
    return URL.createObjectURL(file)
  } catch {
    return ''
  }
}

function onCameraCapture(ev) {
  const f = ev.target?.files?.[0]
  ev.target.value = '' // same photo twice must re-fire change
  if (f && pickFile(f)) capture('whatsapp_camera_attach')
}

// «Subir…» in «+» sends as it always did, with what the box holds, now at the tap.
function openPicker(kind, accept = '') {
  fileType.value = kind
  const input = fileInput.value
  if (!input) return
  input.accept = accept
  input.click()
}
function onFilePicked(ev) {
  const f = ev.target?.files?.[0]
  ev.target.value = ''
  if (!f) return
  if (!pickFile(f, fileType.value)) return
  sendWhatsAppMessage()
  capture('whatsapp_upload_file')
}

// A file dropped on the composer or pasted into it waits over the composer, like
// the camera's photo, and goes out with the text. A file can only go to the
// customer, so a note or a comment turns into the reply.
const dropping = ref(false)
let _dropLeave = null
function carriesFiles(ev) {
  return [...(ev.dataTransfer?.types || [])].includes('Files')
}
function onDragOver(ev) {
  if (!carriesFiles(ev) || recording.value) return
  clearTimeout(_dropLeave)
  dropping.value = true
}
function onDragLeave() {
  // dragleave fires when the pointer crosses into a child; settle on the next frame.
  clearTimeout(_dropLeave)
  _dropLeave = setTimeout(() => (dropping.value = false), 60)
}
function onDrop(ev) {
  dropping.value = false
  if (!carriesFiles(ev) || recording.value) return
  const { file, more } = firstFile(ev.dataTransfer)
  attachDropped(file, more, 'drop')
}
function onPaste(ev) {
  if (mode.value !== 'reply' || recording.value) return
  const { file, more } = firstFile(ev.clipboardData)
  if (!file) return // plain text pastes as usual
  ev.preventDefault()
  attachDropped(file, more, 'paste')
}
function attachDropped(file, more, how) {
  if (!pickFile(file)) return
  capture(`whatsapp_${how}_attach`)
  if (more)
    toast.success(__('Va el primer archivo; manda los demás en otro mensaje.'))
  nextTick(() => composerEl()?.focus())
}

// composer draft handoff (catálogo / cobrar): apply once, then clear. The
// pending attach rides whatsapp.attach and goes out WITH the edited text.
watch(composerDraft, (d) => {
  if (!d) return
  mode.value = 'reply'
  content.value = d.text || ''
  if (d.attach) {
    whatsapp.value.attach = d.attach
    whatsapp.value.content_type = d.content_type || 'image'
  }
  if (d.canned && d.text) lastCanned.value = { label: d.canned, text: d.text }
  composerDraft.value = null
  nextTick(() => composerEl()?.focus())
})

// ✨ suggested replies — on-demand local-AI drafts; inserting one marks
// lastCanned('ai: …') so a verbatim send is auditable as AI-assisted.
const suggestions = ref([])
const suggestLoading = ref(false)
async function fetchSuggestions() {
  if (!addonAvailable.value || suggestLoading.value) return
  suggestLoading.value = true
  suggestions.value = []
  try {
    const out = await call('doco_marketing.api.inbox.suggest_replies', {
      doctype: props.doctype,
      name: doc.value.name,
    })
    suggestions.value = Array.isArray(out) ? out : []
    if (!suggestions.value.length)
      toast.error(__('Sin sugerencias — intenta de nuevo'))
    capture('whatsapp_ai_suggest_fetched')
  } catch (e) {
    toast.error(__('No se pudieron generar sugerencias'))
  } finally {
    suggestLoading.value = false
  }
}
function useSuggestion(text) {
  content.value = text
  lastCanned.value = { label: 'ai', text }
  suggestions.value = []
  nextTick(() => composerEl()?.focus())
  capture('whatsapp_ai_suggest_used')
}
// «Mejorar el texto»: the person's own draft, rewritten (or put back by «Deshacer»).
const RewriteMenu = defineAsyncComponent(
  () => import('@/components/doco/inbox/RewriteMenu.vue'),
)
const rewriter = ref(null)
const fieldHelp = computed(() =>
  canSuggest.value
    ? [
        {
          label: __('Sugerir respuestas cortas'),
          icon: 'lucide-message-circle',
          onClick: fetchSuggestions,
        },
      ]
    : [],
)
function setRewritten(text) {
  content.value = text
  nextTick(() => composerEl()?.focus())
  capture('whatsapp_ai_rewrite_used')
}

// collision detection: throttled 'está escribiendo' ping — only for
// conversations (Deal/Lead) and only in reply mode (notes/comments are private)
function onTyping(e) {
  syncSlash(e?.target)
  if (
    mode.value === 'reply' &&
    ['CRM Deal', 'CRM Lead'].includes(props.doctype)
  ) {
    notifyTyping()
    if (content.value.trim()) sendCustomerSignal('typing', customerTarget())
  }
}

// «Escribiendo…» and «Visto» for the customer, when the shop turned them on
// (Ajustes › Bandeja de clientes). The thread's own WhatsApp conversation; the
// server decides whether this person may send them.
function customerTarget() {
  if (!['CRM Deal', 'CRM Lead'].includes(props.doctype) || !doc.value?.name)
    return null
  return {
    reference_doctype: props.doctype,
    reference_name: doc.value.name,
    phone: props.toOverride || doc.value.mobile_no || '',
    ...(props.whatsappAccount
      ? { whatsapp_account: props.whatsappAccount }
      : {}),
  }
}
function markRead() {
  sendCustomerSignal('read', customerTarget())
}
function onVisible() {
  if (!document.hidden) markRead()
}
watch(
  () => [doc.value?.name, props.toOverride, props.whatsappAccount],
  markRead,
  { immediate: true },
)
// A customer message arriving while the chat is open is read too.
watch(
  () =>
    Array.isArray(whatsapp.value?.data)
      ? whatsapp.value.data.filter((row) => row?.type === 'Incoming').length
      : 0,
  (count, before) => count > before && markRead(),
)
document.addEventListener('visibilitychange', onVisible)
onBeforeUnmount(() =>
  document.removeEventListener('visibilitychange', onVisible),
)

function onEnter(event) {
  if (slashOpen.value && slash.onKeydown(event)) return
  // `/cot` + Enter before the catalog arrives must not send "/cot" to the customer.
  if (slashOpen.value && catalogLoading.value && !event.shiftKey)
    return event.preventDefault()
  if (event.shiftKey) return
  event.preventDefault()
  dispatchSend()
}

function dispatchSend() {
  if (maybeCatalog()) return
  // a «/» alone is the menu asked for, never a message
  if (slashEnabled.value && content.value.trim() === '/') {
    focusComposer(1)
    return nextTick(() => syncSlash(composerEl()))
  }
  if (mode.value === 'reply') return sendTextMessage()
  if (mode.value === 'note') {
    if (!content.value.trim()) return
    return saveNote()
  }
  if (commentEmpty.value) return
  return saveComment()
}

function sendTextMessage() {
  if (sendWhatsAppMessage() === false) return
  content.value = ''
  // Keep the cursor in the box: operators fire several messages in a row, and
  // the old blur() forced a click back into the field after every Enter.
  nextTick(() => composerEl()?.focus())
  capture('whatsapp_send_message')
}

// The send's arguments for this conversation and number.
function replyArgs({ message = '', attach = '', content_type, canned = '' }) {
  return {
    reference_doctype: props.doctype,
    reference_name: recordName(),
    message,
    to: sendsTo(),
    attach,
    reply_to: reply.value?.name || '',
    content_type,
    canned,
    whatsapp_account: props.whatsappAccount || '',
  }
}

// False when nothing was sent or queued and the words are still in the box.
function sendWhatsAppMessage() {
  const canned =
    lastCanned.value && content.value.trim() === lastCanned.value.text.trim()
      ? lastCanned.value.label || ''
      : ''
  const sentContent = content.value
  const item = picked.value
  const sentAttach = item ? '' : whatsapp.value.attach || ''
  const sentContentType = item
    ? item.kind
    : whatsapp.value.content_type || 'text'
  const args = replyArgs({
    message: sentContent,
    attach: sentAttach,
    content_type: sentContentType,
    canned,
  })
  const says = sentContent.trim() || sentAttach
  // Kept on this device from the tap until the server answers, whatever the browser
  // says about the network (composables/outbox). A picked file is kept by queuePicked.
  let kept = !item && says ? keepReply({ ...args, _name: nameNow() }) : ''
  if (!kept && !item && says && noSignal.value) {
    toast.error(
      __('This device has no room to keep the message. It is still here.'),
    )
    return false
  }
  content.value = ''
  lastCanned.value = null
  fileType.value = ''
  whatsapp.value.attach = ''
  whatsapp.value.content_type = 'text'
  // the picked file goes with this message: the chip leaves, its upload goes on
  picked.value = null
  // a new empty object would render the whole thread again
  if (reply.value?.name) reply.value = {}
  if (!says && !item) return
  const key = conversationKey(props.doctype, recordName())
  if (!key)
    return item
      ? sendPickedWithoutThread(item, args, sentContent)
      : sendWithoutThread(args, sentContent, kept)
  if (item) return queuePicked(key, item, args)
  // The thread shows it now and the conversation's queue sends it; the server's
  // answer or the next read of the thread puts the bubble right (threadSends).
  const name = nameNow()
  queueSends(
    key,
    [
      {
        id: kept,
        message: sentContent,
        attach: sentAttach,
        content_type: sentContentType,
        to: args.to,
      },
    ],
    // «Reintentar» on a refused one: the same words, kept again
    async () => {
      const id = kept || keepReply({ ...args, _name: name })
      kept = ''
      return [await (id ? sendKept(id) : sendMessage(args))]
    },
  )
}

// Who the message is for, as the list of messages waiting reads it.
const nameNow = () =>
  props.toName || displayName(doc.value, props.doctype, { fallback: '' })

/** Keep a message and its file on this device; '' when it takes only one of them. */
async function keepWithFile(args, file, at, name) {
  const id = keepReply(
    { ...args, _name: name, _file: { name: file.name, type: file.type } },
    at,
  )
  if (!id || (await keepReplyFile(id, file))) return id
  discardOutbox(id)
  return ''
}

// The picked file in the thread at the tap, its own picture on the bubble; the send
// waits for the upload, and «Reintentar» uploads again when that is what failed. With
// no answer the file and its words wait on this device (composables/outbox).
function queuePicked(key, item, args) {
  const at = Date.now()
  const name = nameNow()
  // now, while the file goes up: closing Muelle meanwhile loses neither
  let keeping = keepWithFile(
    { ...args, content_type: item.kind },
    item.file || item.original,
    at,
    name,
  )
  // what waits is what travels: the photo cut down, once it is
  const first = keeping
  if (!item.file)
    item.cut = (file) => first.then((id) => id && keepReplyFile(id, file))
  const [bubble] = queueSends(
    key,
    [
      {
        message: args.message,
        content_type: item.kind,
        to: args.to,
        match: { message: args.message || item.local, attach: item.local },
      },
    ],
    async ([b]) => {
      const id = await (keeping ||= keepWithFile(
        { ...args, attach: item.url, content_type: item.kind },
        item.file || item.original,
        at,
        name,
      ))
      keeping = null
      let url = item.url
      if (!url) {
        try {
          url = await (item.error ? uploadPicked(item) : item.ready)
        } catch (error) {
          if (id && answerLost(error) && !error.aborted && !error.final)
            return [waitKept(id)]
          if (id) discardOutbox(id)
          return [
            {
              reason: errorText(error, __('No se pudo subir el archivo')),
              final: !!error?.final,
            },
          ]
        }
      }
      b.content_type = item.kind
      updateSend(b, { match: { message: args.message || url, attach: url } })
      if (id) {
        replyUploaded(id, url)
        return [await sendKept(id)]
      }
      return [
        await sendMessage({ ...args, attach: url, content_type: item.kind }),
      ]
    },
  )
  updateSend(bubble, { local: item.local })
}

// An unknown number's reply bar has no thread to show it in: the message goes when
// the upload ends; a failed upload puts the file back over the box with why.
async function sendPickedWithoutThread(item, args, sentContent) {
  try {
    const url =
      item.url || (await (item.error ? uploadPicked(item) : item.ready))
    sendWithoutThread(
      { ...args, attach: url, content_type: item.kind },
      sentContent,
    )
    if (item.local) URL.revokeObjectURL(item.local)
  } catch (error) {
    // no answer: the file and its words wait together
    if (answerLost(error) && !error.aborted && !error.final) {
      const id = await keepWithFile(
        { ...args, content_type: item.kind },
        item.file || item.original,
        0,
        nameNow(),
      )
      if (id) {
        if (item.local) URL.revokeObjectURL(item.local)
        return sentOrWaiting(waitKept(id))
      }
    }
    if (sentContent)
      content.value = content.value
        ? `${sentContent}\n${content.value}`
        : sentContent
    // a newer file took its place over the box: the words come back, and why
    if (picked.value) {
      if (item.local) URL.revokeObjectURL(item.local)
      toast.error(errorText(error, __('No se pudo subir el archivo')))
      return
    }
    picked.value = item
  }
}

// The recording of an unassigned number's reply bar: sent, or waiting on this device;
// what the server refused, or the device could not keep, stays over the box as a file.
async function sendVoiceWithoutThread(file) {
  const args = replyArgs({ content_type: 'audio' })
  try {
    const id = await keepWithFile(args, file, 0, nameNow())
    if (id) await sentOrWaiting(await sendKept(id, { file }))
    else {
      const attach = await uploadReply(file, file.name, recordNow())
      await sentOrWaiting(await sendMessage({ ...args, attach }))
    }
  } catch (error) {
    pickFile(file, 'audio')
    toast.error(errorText(error, __('No se pudo subir la nota de voz')))
  }
}
// No bubble shows it there: the thread is read again, or the person is told it waits.
function sentOrWaiting({ waits }) {
  if (!waits) return whatsapp.value.reload?.()
  toast.success(
    __(
      'Offline: your message waits here and goes out when the connection returns.',
    ),
  )
}

// An unassigned number's reply bar has no thread of its own to show it in: send,
// then read its thread again; with no answer it waits on this device, and a refusal
// puts the words back.
async function sendWithoutThread(args, sentContent, kept = '') {
  const id = kept || keepReply({ ...args, _name: nameNow() })
  try {
    await sentOrWaiting(await (id ? sendKept(id) : sendMessage(args)))
  } catch (error) {
    if (sentContent)
      content.value = content.value
        ? `${sentContent}\n${content.value}`
        : sentContent
    toast.error(errorText(error, __('Failed to send WhatsApp message')))
  }
}

/** «Editar» on a message that did not go out: its words (and file) back in the composer, ahead of a new draft. */
function restore(bubble) {
  mode.value = 'reply'
  if (bubble.message)
    content.value = content.value
      ? `${bubble.message}\n${content.value}`
      : bubble.message
  if (bubble.attach && !whatsapp.value.attach) {
    whatsapp.value.attach = bubble.attach
    whatsapp.value.content_type = bubble.content_type
  }
  show()
}

function toHTML(text) {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return `<div>${escaped.replace(/\n/g, '<br>')}</div>`
}

// A note or a comment is on the thread at the tap and the box is free for the next
// one; the saves go one after another, and the answer's row takes the pending one's
// place (no read of the activities). A refusal keeps it there with why, «Reintentar»
// and «Editar» (Activities routes them to retryNote / editNote): the box may hold a
// reply to the customer by then, so the words never go back into it by themselves.
const noteWrites = useTapWrites()
let notesMade = 0

function saveNote() {
  const text = content.value.trim()
  const now = localNow()
  content.value = ''
  keepNote('note', {
    name: `tmp-nota-${Date.now().toString(36)}-${++notesMade}`,
    title: text.split('\n')[0].slice(0, 60) || __('Note'),
    content: toHTML(text),
    owner: getUser()?.name || '',
    creation: now,
    modified: now,
    _words: text,
  })
  capture('whatsapp_note_added')
}

function saveComment() {
  // commentHtml is editor HTML with proper <span class="mention" data-id>…
  // spans, so notify_mentions picks up @mentions and notifies them.
  const html = commentHtml.value
  // the editor follows its content: clearing it costs no new editor, which held
  // the comment off the screen for a frame
  commentHtml.value = ''
  keepNote('comment', {
    name: `tmp-comentario-${Date.now().toString(36)}-${++notesMade}`,
    activity_type: 'comment',
    content: html,
    owner: getUser()?.name || '',
    creation: localNow(),
    attachments: [],
    _words: html,
  })
  capture('whatsapp_comment_added')
}

// The parent shows `row` now and `saving`'s answer after it: the saved row, or a
// refusal carrying `reason`.
function keepNote(kind, row) {
  const reference = { doctype: props.doctype, name: doc.value.name }
  const saving = writeNote(kind, row, reference)
  saving.catch(() => {}) // the parent shows the refusal; none listening is no error
  emit('activity', { kind, row: { ...row, _pending: true }, saving })
}

function writeNote(kind, row, reference) {
  return noteWrites.enqueue(async () => {
    try {
      // after a lost answer the note may be saved already: look before saving again
      const kept =
        row._lost &&
        (await savedMeanwhile(kind, row, reference).catch(() => null))
      return kept || (await insertNote(kind, row, reference))
    } catch (error) {
      if (answerLost(error)) {
        const kept = await savedMeanwhile(kind, row, reference).catch(
          () => null,
        )
        if (kept) return kept
      }
      const reason = errorText(
        error,
        kind === 'note'
          ? __('Failed to add note')
          : __('Failed to add comment'),
      )
      throw Object.assign(new Error(reason), {
        reason,
        lost: answerLost(error),
      })
    }
  })
}

async function insertNote(kind, row, reference) {
  if (kind === 'note') {
    const saved = await call('frappe.client.insert', {
      doc: {
        doctype: 'FCRM Note',
        title: row.title,
        content: row.content,
        reference_doctype: reference.doctype,
        reference_docname: reference.name,
      },
    })
    return noteRow(saved)
  }
  const saved = await call('crm.api.comment.add_comment', {
    reference_doctype: reference.doctype,
    reference_name: reference.name,
    content: row.content,
  })
  return commentRow(saved)
}

// After a lost answer: the record has this note or comment, by its words. A comment
// is looked for in the record's activities: anyone who reads the record reads them.
async function savedMeanwhile(kind, row, reference) {
  if (kind === 'comment') {
    const [versions] = await call('crm.api.activities.get_activities', {
      name: reference.name,
      doctype: reference.doctype,
    })
    const me = getUser()?.name
    const saved = (versions || [])
      .filter(
        (v) =>
          v.activity_type === 'comment' &&
          v.content === row.content &&
          (!me || v.owner === me),
      )
      .sort((a, b) => String(b.creation).localeCompare(String(a.creation)))[0]
    return saved ? commentRow(saved) : null
  }
  const [saved] = await call('frappe.client.get_list', {
    doctype: 'FCRM Note',
    filters: {
      reference_doctype: reference.doctype,
      reference_docname: reference.name,
      title: row.title,
      content: row.content,
    },
    fields: ['name', 'title', 'content', 'owner', 'modified', 'creation'],
    order_by: 'creation desc',
    limit_page_length: 1,
  })
  return saved ? noteRow(saved) : null
}

const noteRow = (d) => ({
  name: d.name,
  title: d.title,
  content: d.content,
  owner: d.owner,
  modified: d.modified,
  creation: d.creation,
})
const commentRow = (d) => ({
  name: d.name,
  activity_type: 'comment',
  creation: d.creation,
  owner: d.owner,
  content: d.content,
  attachments: [],
})

/** «Reintentar» on a note or a comment that was not saved: the same words again. */
function retryNote(row) {
  const kind = row.activity_type === 'comment' ? 'comment' : 'note'
  keepNote(kind, { ...row, _failed: false, _reason: '' })
}

/** «Editar» on a note or a comment that was not saved: its words back in the box, ahead of a new draft. */
function editNote(row) {
  if (row.activity_type === 'comment') {
    mode.value = 'comment'
    commentHtml.value = commentEmpty.value
      ? row._words
      : `${row._words}${commentHtml.value}`
    commentEditorKey.value++
    return
  }
  mode.value = 'note'
  content.value = content.value ? `${row._words}\n${content.value}` : row._words
  show()
}

// What a chat can send besides words: the «+» menu with a mouse, the sheet's tiles
// on a phone (which also holds what the desktop's field has room for).
const attachOptions = computed(() =>
  [
    {
      label: __('Fotos y videos'),
      icon: 'lucide-images',
      tone: 'text-ink-blue-7',
      file: true,
      onClick: () => openPicker('', 'image/*,video/*'),
    },
    {
      label: __('Cámara'),
      icon: 'lucide-camera',
      tone: 'text-ink-red-6',
      file: true,
      onClick: () => cameraInput.value?.click(),
    },
    {
      label: __('Document'),
      icon: 'lucide-file-text',
      tone: 'text-ink-violet-7',
      file: true,
      onClick: () => openPicker('document'),
    },
    tallerPhotosOn.value && {
      label: __('Fotos del taller'),
      icon: 'lucide-wrench',
      tone: 'text-ink-amber-7',
      onClick: () => openTallerPhotos(),
    },
    addonAvailable.value && {
      label: __('Catálogo'),
      icon: 'lucide-package',
      tone: 'text-ink-green-7',
      onClick: () => emit('catalog', ''),
    },
    commandsEnabled.value &&
      onRecord.value && {
        label: __('Cotización o recibo'),
        icon: 'lucide-receipt',
        tone: 'text-ink-green-7',
        onClick: () => commands.openDocument(),
      },
    canCharge.value && {
      label: __('Cobrar'),
      icon: 'lucide-circle-dollar-sign',
      tone: 'text-ink-green-7',
      onClick: () => commands.openCharge(),
    },
    ...(isMobile.value
      ? [
          !props.replyOnly && {
            label: __('Plantilla'),
            icon: 'lucide-layout-template',
            tone: 'text-ink-blue-7',
            onClick: () => emit('openTemplates'),
          },
          {
            label: __('Respuestas'),
            icon: 'lucide-message-square-text',
            tone: 'text-ink-violet-7',
            onClick: openReplies,
          },
          !props.replyOnly && {
            label: __('Private note'),
            icon: 'lucide-sticky-note',
            tone: 'text-ink-amber-7',
            onClick: toNote,
          },
        ]
      : []),
  ].filter(Boolean),
)
const canCharge = computed(
  () => commandsEnabled.value && onRecord.value && props.doctype === 'CRM Deal',
)
const CobrarSheet = defineAsyncComponent(
  () => import('@/components/Composer/CobrarSheet.vue'),
)
// a quote nobody signed is paid from its own page
const openPage = (name) =>
  commands.openDocument('Quotation', { docname: name, mode: 'page' })
const ChatAttachSheet = defineAsyncComponent(
  () => import('@/components/chat/ChatAttachSheet.vue'),
)
const attachMounted = ref(false)
const attachOpen = ref(false)
function openAttach() {
  attachMounted.value = true
  attachOpen.value = true
}

// «Fotos del taller»: the photos the technician uploaded to this conversation's
// repair orders, sent from here without uploading them again. The sheet mounts
// on its first open.
const TallerPhotoSheet = defineAsyncComponent(
  () => import('@/components/doco/TallerPhotoSheet.vue'),
)
const tallerPhotosOn = computed(
  () =>
    hasTaller.value &&
    !props.replyOnly &&
    ['CRM Deal', 'CRM Lead'].includes(props.doctype),
)
const tallerPhotos = reactive({ mounted: false, open: false, preselect: null })
function openTallerPhotos(preselect = null) {
  if (!tallerPhotosOn.value) return
  tallerPhotos.preselect = preselect
  tallerPhotos.mounted = true
  tallerPhotos.open = true
  capture('whatsapp_taller_photos_opened')
}
function onTallerPhotosSent(count) {
  whatsapp.value?.reload?.()
  capture('whatsapp_taller_photos_sent', { count })
}
// The Reparación tab's «Enviar al chat» lands here once this deal's
// conversation mounts: open with that order first, then clear the request.
watch(
  [tallerPhotosRequest, () => doc.value?.name],
  ([request, name]) => {
    if (!request || props.doctype !== 'CRM Deal' || request.deal !== name)
      return
    tallerPhotosRequest.value = null
    openTallerPhotos({ order: request.order, photo: request.photo })
  },
  { immediate: true },
)

watch(reply, (value) => {
  if (value?.message) {
    mode.value = 'reply'
    show()
  }
})

// never leave the mic held open when the thread unmounts mid-recording, nor a
// picked file uploading for a draft that is gone
onBeforeUnmount(() => {
  cancelRecording()
  dropPicked()
})

defineExpose({ show, restore, retryNote, editNote })
</script>
