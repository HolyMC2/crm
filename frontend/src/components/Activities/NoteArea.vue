<template>
  <div
    class="activity group flex h-48 cursor-pointer flex-col justify-between gap-2 rounded-5 bg-surface-gray-1 px-4 py-3 hover:bg-surface-gray-2"
  >
    <div class="flex items-center justify-between">
      <div class="truncate text-lg-medium text-ink-gray-8">
        {{ words.title }}
      </div>
      <span
        v-if="note.source === 'conversation'"
        class="shrink-0 rounded-4 bg-surface-gray-3 px-1.5 py-0.5 text-xs text-ink-gray-6"
        :title="
          __('Private note from the inbox. Open it to reply or add another.')
        "
      >
        {{ __('Inbox') }}
      </span>
      <Dropdown
        v-else
        :options="[
          {
            label: __('Delete'),
            icon: LucideTrash2,
            onClick: () => deleteNote(note.name),
          },
        ]"
        class="h-6 w-6"
        @click.stop
      >
        <Button
          icon="lucide-more-horizontal"
          variant="ghost"
          class="!h-6 !w-6 hover:bg-surface-gray-2"
          @click.stop.prevent
        />
      </Dropdown>
    </div>
    <TextEditor
      v-if="words.content"
      :content="words.content"
      :editable="false"
      editor-class="prose-sm text-p-sm max-w-none text-ink-gray-5 focus:outline-none"
      class="flex-1 overflow-hidden"
    />
    <div class="mt-1 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 truncate">
        <UserAvatar :user="note.owner" size="xs" />
        <div
          class="truncate text-sm text-ink-gray-8"
          :title="getUser(note.owner).full_name"
        >
          {{ getUser(note.owner).full_name }}
        </div>
      </div>
      <Tooltip :text="formatTimestampFull(note.modified)">
        <div class="truncate text-sm text-ink-gray-7">
          {{ __(timeAgo(note.modified)) }}
          <span class="text-ink-gray-4"
            >· {{ formatDateTime(note.modified) }}</span
          >
        </div>
      </Tooltip>
    </div>
  </div>
</template>
<script setup>
import UserAvatar from '@/components/UserAvatar.vue'
import { timeAgo, formatDateTime, formatTimestampFull } from '@/utils'
import { Tooltip, Dropdown, call, toast } from 'frappe-ui'
import { TextEditor } from '@/components/Controls/lazyTextEditor'
import { readableNote } from '@/utils/saleNote'
import { usersStore } from '@/stores/users'
import { computed } from 'vue'
import LucideTrash2 from '~icons/lucide/trash-2'

const props = defineProps({
  note: { type: Object, default: () => ({}) },
})
const words = computed(() => readableNote(props.note))

const notes = defineModel({ type: Object })

const { getUser } = usersStore()

async function deleteNote(name) {
  await toast.promise(
    call('frappe.client.delete', {
      doctype: 'FCRM Note',
      name,
    }),
    {
      loading: __('Deleting note...'),
      success: __('Note deleted'),
      error: __('Failed to delete note'),
    },
  )
  notes.value?.reload()
}
</script>
