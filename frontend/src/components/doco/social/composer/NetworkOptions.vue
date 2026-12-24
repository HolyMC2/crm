<!--
  NetworkOptions — the composer's row over its buttons. While the post can change it opens
  «Más opciones»: the piece of the story, the video in Instagram's carousel, the branch's
  place, collaborators and a poll or a question, only those the chosen networks take, and
  says what the post already carries. Once the post is out it says what a network left out
  of it and opens «Borrar de las redes».
  Server: doco_marketing api/social_options.py.
-->
<template>
  <div
    v-if="editable ? any : live.length || told.length || opened"
    class="flex-none border-t border-outline-gray-1 px-4 py-1"
    data-testid="network-options"
  >
    <button
      v-if="editable"
      type="button"
      class="state-layer -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-2.5 rounded-6 px-2 text-left"
      data-testid="more-options"
      @click="open = true"
    >
      <span
        class="lucide-sliders-horizontal size-5 flex-none text-ink-gray-7"
        aria-hidden="true"
      />
      <span class="flex-none text-[0.875rem] font-semibold text-ink-gray-9">{{
        __('Más opciones')
      }}</span>
      <span
        class="min-w-0 flex-1 truncate text-right text-[0.8125rem]"
        :class="missing ? 'text-ink-red-7' : 'text-ink-gray-7'"
        >{{ missing || words }}</span
      >
      <span
        class="lucide-chevron-right size-4 flex-none text-ink-gray-6"
        aria-hidden="true"
      />
    </button>
    <template v-else>
      <p
        v-for="line in told"
        :key="line"
        role="status"
        class="py-1 text-[0.8125rem] text-ink-gray-8"
        data-testid="left-out"
      >
        {{ line }}
      </p>
      <Button
        v-if="live.length && out.can_delete"
        class="my-1 min-h-10"
        theme="red"
        icon-left="lucide-trash-2"
        :label="__('Borrar de las redes')"
        data-testid="open-delete"
        @click="open = true"
      />
    </template>
    <NetworkOptionsSheet
      v-if="editable && opened"
      v-model:open="open"
      :form="form"
      :options="options"
      :groups="groups"
      :place="place"
      @change="change"
      @media="(rows) => (form.media = rows)"
      @place="(next) => (place = next)"
    />
    <RemoveFromNetworks
      v-else-if="opened"
      v-model:open="open"
      :name="form.name"
      :rows="out.channels"
      @removed="onRemoved"
      @closed="onClosed"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import Button from '@/components/ui/Button.vue'
import {
  carried,
  groupsFor,
  missingIn,
  noOptions,
} from '@/composables/postOptions'

const NetworkOptionsSheet = defineAsyncComponent(
  () => import('./NetworkOptionsSheet.vue'),
)
const RemoveFromNetworks = defineAsyncComponent(
  () => import('./RemoveFromNetworks.vue'),
)

const API = 'doco_marketing.api.social_options.'
const props = defineProps({ editable: { type: Boolean, default: false } })
/** The composer's form; `options` joins it once somebody touches one. */
const form = defineModel({ type: Object, required: true })
const emit = defineEmits(['changed'])

const open = ref(false)
const opened = ref(false) // a sheet mounts with its first opening
watch(open, (on) => (opened.value ||= on))

const options = ref(noOptions())
const place = ref({ name: '', can_set: false })
const out = ref({ channels: [], can_delete: false })

const groups = computed(() =>
  groupsFor(form.value.channels || [], form.value.media, place.value),
)
const any = computed(() => Object.values(groups.value).some(Boolean))
const missing = computed(() => missingIn(options.value, form.value))
const words = computed(() =>
  carried(options.value, groups.value, form.value, place.value).join(', '),
)
/** The networks that still have it and can be asked to delete it. */
const live = computed(() =>
  out.value.channels.filter((c) => c.state === 'live' && !c.by_hand),
)
// Each line names its network: the same one for a post and its Reel is said once.
const told = computed(() => [
  ...new Set(
    out.value.channels
      .filter((c) => c.state !== 'gone')
      .flatMap((c) => c.left_out),
  ),
])

function change(patch) {
  options.value = { ...options.value, ...patch }
  form.value.options = options.value
}

let asked = 0
async function read() {
  const mine = ++asked
  const { name, shop, source } = form.value
  if (props.editable) {
    out.value = { channels: [], can_delete: false }
    if (!name && !shop) return
    const got = await ask('get', name ? { name } : { shop })
    if (mine !== asked || !got) return
    place.value = got.place
    options.value = form.value.options || got.options
  } else if (name && source !== 'TikTok') {
    const got = await ask('networks', { name })
    if (mine === asked && got) out.value = got
  }
}
// Without an answer (an older server, no signal) the post is written as always.
const ask = (method, args) => call(API + method, args).catch(() => null)

// The composer puts another object in `form` each time it reads a post again.
watch([form, () => form.value.shop, () => props.editable], read, {
  immediate: true,
})

const removed = ref(false)
function onRemoved(state) {
  out.value = state
  removed.value = true
}
// Only now: with the last network gone the row would leave, and take its open sheet along.
function onClosed() {
  opened.value = false
  if (removed.value) emit('changed')
  removed.value = false
}
</script>
