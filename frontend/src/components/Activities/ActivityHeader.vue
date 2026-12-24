<template>
  <!-- The kinds of activity as chips, by name, and one round button that makes the
       one on screen (every kind on «Todo»). -->
  <div
    v-if="chips"
    class="activity-chips mx-auto flex w-full max-w-5xl flex-none items-center gap-2 py-1 pr-3 sm:pr-5"
  >
    <FilterChips
      class="min-w-0 flex-1 sm:pl-1"
      :label="__('Activity')"
      :chips="kindChips"
      :model-value="tabIndex ? String(tabIndex) : ''"
      @update:model-value="(i) => (tabIndex = Number(i) || 0)"
    />
    <Dropdown v-if="creates.length > 1" :options="creates" align="end">
      <button
        type="button"
        :class="createClass"
        :title="__('New')"
        :aria-label="__('New')"
        data-testid="activity-new"
      >
        <span class="lucide-plus size-5" aria-hidden="true" />
      </button>
    </Dropdown>
    <button
      v-else
      type="button"
      :class="createClass"
      :title="creates[0].label"
      :aria-label="creates[0].label"
      data-testid="activity-new"
      @click="creates[0].onClick()"
    >
      <span class="lucide-plus size-5" aria-hidden="true" />
    </button>
  </div>
  <div
    v-else-if="title !== 'Data'"
    class="activity-header mx-4 my-3 flex items-center justify-between text-lg-medium sm:mx-10 sm:mb-4 sm:mt-8"
  >
    <div class="flex h-8 items-center text-2xl-semibold text-ink-gray-8">
      {{
        title == 'WhatsApp' && activeChannelTab === 'messenger'
          ? __('Messenger')
          : __(title)
      }}
    </div>
    <Button
      v-if="title == 'Emails'"
      variant="solid"
      :label="__('New Email')"
      :iconLeft="LucidePlus"
      @click="emailBox.show = true"
    />
    <Button
      v-else-if="title == 'Comments'"
      variant="solid"
      :label="__('New Comment')"
      :iconLeft="LucidePlus"
      @click="emailBox.showComment = true"
    />
    <MultiActionButton
      v-else-if="title == 'Calls'"
      variant="solid"
      :options="callActions"
    />
    <Button
      v-else-if="title == 'Events'"
      variant="solid"
      @click="modalRef.showEvent()"
    >
      <template #prefix>
        <EventIcon class="h-4 w-4" />
      </template>
      <span>{{ __('Schedule an Event') }}</span>
    </Button>
    <Button
      v-else-if="title == 'Notes'"
      variant="solid"
      :label="__('New Note')"
      :iconLeft="LucidePlus"
      @click="modalRef.showNote()"
    />
    <Button
      v-else-if="title == 'Tasks'"
      variant="solid"
      :label="__('New Task')"
      :iconLeft="LucidePlus"
      @click="modalRef.showTask()"
    />
    <Button
      v-else-if="title == 'Attachments'"
      variant="solid"
      :label="__('Upload Attachment')"
      :iconLeft="LucidePlus"
      @click="showFilesUploader = true"
    />
    <!-- manual mode: templates live in the manual composer below; no API send here -->
    <span
      v-else-if="
        title == 'WhatsApp' &&
        whatsappManual &&
        activeChannelTab !== 'messenger'
      "
    />
    <div
      v-else-if="title == 'WhatsApp' && activeChannelTab !== 'messenger'"
      class="flex gap-2 shrink-0"
    >
      <Button
        :label="__('Send Template')"
        @click="showWhatsappTemplates = true"
      />
    </div>
    <Dropdown v-else :options="defaultActions" @click.stop>
      <template #default="{ open }">
        <Button
          variant="solid"
          class="flex items-center gap-1"
          :label="__('New')"
          :iconLeft="LucidePlus"
          :iconRight="open ? LucideChevronUp : LucideChevronDown"
        />
      </template>
    </Dropdown>
  </div>
</template>
<script setup>
import MultiActionButton from '@/components/MultiActionButton.vue'
import Email2Icon from '@/components/Icons/Email2Icon.vue'
import CommentIcon from '@/components/Icons/CommentIcon.vue'
import EventIcon from '@/components/Icons/EventIcon.vue'
import PhoneIcon from '@/components/Icons/PhoneIcon.vue'
import NoteIcon from '@/components/Icons/NoteIcon.vue'
import TaskIcon from '@/components/Icons/TaskIcon.vue'
import AttachmentIcon from '@/components/Icons/AttachmentIcon.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import { globalStore } from '@/stores/global'
import { whatsappManual, whatsappTabEnabled } from '@/composables/whatsapp'
import { callEnabled } from '@/composables/telephony'
import { Dropdown } from 'frappe-ui'
import { FilterChips } from '@/components/ui'
import { computed, h } from 'vue'
import LucidePlus from '~icons/lucide/plus'
import LucideChevronUp from '~icons/lucide/chevron-up'
import LucideChevronDown from '~icons/lucide/chevron-down'

const props = defineProps({
  tabs: { type: Array, default: () => [] },
  title: { type: String, default: '' },
  convIsMessenger: { type: Boolean, default: false },
  activeChannelTab: { type: String, default: 'whatsapp' },
  doc: { type: Object, default: () => ({}) },
  modalRef: { type: Object, default: () => ({}) },
  whatsappBox: { type: Object, default: () => ({}) },
  /** The tabs as chips in one line with the create button (the Bandeja's «Actividad»). */
  chips: { type: Boolean, default: false },
})

const { makeCall } = globalStore()

const tabIndex = defineModel({ type: Number })
const showWhatsappTemplates = defineModel('showWhatsappTemplates', {
  type: Boolean,
})
const showFilesUploader = defineModel('showFilesUploader', { type: Boolean })
const emailBox = defineModel('emailBox', { type: Object, default: () => ({}) })

const createClass =
  'press flex size-10 flex-none items-center justify-center rounded-full bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
// Literal icon classes: one built at runtime is never generated.
const KIND_ICONS = {
  Emails: 'lucide-mail',
  Comments: 'lucide-message-circle',
  Calls: 'lucide-phone',
  Tasks: 'lucide-circle-check',
  Notes: 'lucide-sticky-note',
}
const kindChips = computed(() =>
  props.tabs.map((tab, i) => ({
    value: i ? String(i) : '',
    label: i ? tab.label : __('Todas'),
    icon: KIND_ICONS[tab.name],
  })),
)
const creates = computed(() => {
  const one = {
    Emails: [__('New Email'), () => (emailBox.value.show = true)],
    Comments: [__('New Comment'), () => (emailBox.value.showComment = true)],
    Notes: [__('New Note'), () => props.modalRef.showNote()],
    Tasks: [__('New Task'), () => props.modalRef.showTask()],
  }[props.title]
  if (one) return [{ label: one[0], onClick: one[1] }]
  return props.title === 'Calls' ? callActions.value : defaultActions.value
})

const defaultActions = computed(() => {
  let actions = [
    {
      icon: h(Email2Icon, { class: 'h-4 w-4' }),
      label: __('Email'),
      onClick: () => (emailBox.value.show = true),
    },
    {
      icon: h(CommentIcon, { class: 'h-4 w-4' }),
      label: __('Comment'),
      onClick: () => (emailBox.value.showComment = true),
    },
    {
      icon: h(EventIcon, { class: 'h-4 w-4' }),
      label: __('Schedule an Event'),
      onClick: () => props.modalRef.showEvent(),
    },
    {
      icon: h(PhoneIcon, { class: 'h-4 w-4' }),
      label: __('Log a Call'),
      onClick: () => props.modalRef.createCallLog(),
    },
    {
      icon: h(PhoneIcon, { class: 'h-4 w-4' }),
      label: __('Make a Call'),
      onClick: () => makeCall(props.doc.mobile_no),
      condition: () => callEnabled.value,
    },
    {
      icon: h(NoteIcon, { class: 'h-4 w-4' }),
      label: __('Note'),
      onClick: () => props.modalRef.showNote(),
    },
    {
      icon: h(TaskIcon, { class: 'h-4 w-4' }),
      label: __('Task'),
      onClick: () => props.modalRef.showTask(),
    },
    {
      icon: h(AttachmentIcon, { class: 'h-4 w-4' }),
      label: __('Upload Attachment'),
      onClick: () => (showFilesUploader.value = true),
    },
    {
      icon: h(WhatsAppIcon, { class: 'h-4 w-4' }),
      label: __('WhatsApp Message'),
      onClick: () => (tabIndex.value = getTabIndex('WhatsApp')),
      condition: () => whatsappTabEnabled.value,
    },
  ]
  return actions.filter((action) =>
    action.condition ? action.condition() : true,
  )
})

function getTabIndex(name) {
  return props.tabs.findIndex((tab) => tab.name === name)
}

const callActions = computed(() => {
  let actions = [
    {
      label: __('Log a Call'),
      icon: LucidePlus,
      onClick: () => props.modalRef.createCallLog(),
    },
    {
      label: __('Make a Call'),
      icon: h(PhoneIcon, { class: 'h-4 w-4' }),
      onClick: () => makeCall(props.doc.mobile_no),
      condition: () => callEnabled.value,
    },
  ]

  return actions.filter((action) =>
    action.condition ? action.condition() : true,
  )
})
</script>
