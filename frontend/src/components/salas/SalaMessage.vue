<template>
  <!-- One message of a room. Mine sit at the right on the secondary container,
       the others at the left on container-high with the sender's name on the
       first of their run; the hour closes a run. Photos and videos are square
       tiles that open the viewer, a voice note plays in place, other files are
       a chip that downloads. A card for me carries its buttons (SalaCard); a
       card for someone else reads as what it asks, of whom and its answer.
       Someone from outside reads with what they are («Proveedor»); a message
       sent outside says under it what became of it for each person. A message
       still on its way says «Enviando…» where its hour goes; one that did not
       go says so, with «Reintentar» when its answer was lost or the server's
       reason and «Editar» when it was refused (while the room takes
       messages). -->
  <div
    class="flex flex-col"
    :class="[
      message.mine ? 'items-end' : 'items-start',
      first ? 'mt-3' : 'mt-0.5',
    ]"
    :data-message="message.name"
    data-testid="sala-message"
  >
    <span
      v-if="first && !message.mine"
      class="mb-0.5 px-3 text-xs font-medium text-ink-gray-6"
      >{{ message.sender_name
      }}<template v-if="message.from_outside">
        · {{ message.from_outside.kind }}</template
      ></span
    >
    <div v-if="message.card" class="w-full max-w-[85%]">
      <SalaCard
        :card="message.card"
        :members="members"
        :error="cardError"
        @answer="(key, value) => $emit('card', message, key, value)"
      />
    </div>
    <div
      v-else
      class="max-w-[85%] rounded-[18px] px-3 py-2"
      :class="[
        message.mine
          ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
          : 'bg-surface-gray-3 text-ink-gray-9',
        message.mine
          ? first
            ? 'rounded-tr-[6px]'
            : ''
          : first
            ? 'rounded-tl-[6px]'
            : '',
      ]"
    >
      <div
        v-if="tiles.length"
        class="mb-1 grid gap-1"
        :class="tiles.length > 1 ? 'grid-cols-2' : 'grid-cols-1'"
      >
        <button
          v-for="(file, i) in tiles"
          :key="file.name"
          type="button"
          class="press relative block size-36 overflow-hidden rounded-5 bg-surface-gray-4 sm:size-44"
          :aria-label="file.kind === 'video' ? 'Ver video' : 'Ver foto'"
          data-testid="sala-tile"
          @click="$emit('view', message, i)"
        >
          <img
            v-if="file.kind === 'image'"
            :src="file.preview || file.url"
            :alt="file.file_name"
            loading="lazy"
            class="size-full object-cover"
          />
          <span
            v-else
            class="flex size-full items-center justify-center text-ink-gray-7"
          >
            <span class="lucide-play size-8" aria-hidden="true" />
          </span>
        </button>
      </div>
      <audio
        v-for="file in audios"
        :key="file.name"
        :src="file.url"
        controls
        preload="none"
        class="mb-1 max-w-full"
      />
      <a
        v-for="file in others"
        :key="file.name"
        :href="file.url"
        target="_blank"
        rel="noopener"
        class="mb-1 flex min-h-11 items-center gap-2 rounded-5 bg-surface-base px-2 text-sm text-ink-gray-9"
        data-testid="sala-file"
      >
        <span class="lucide-file-text size-4 flex-none" aria-hidden="true" />
        <span class="min-w-0 truncate">{{ file.file_name }}</span>
      </a>
      <p
        v-if="parts.length"
        class="whitespace-pre-line break-words text-base leading-snug"
      >
        <template v-for="(part, i) in parts" :key="i">
          <span
            v-if="part.mention"
            class="font-semibold"
            :class="part.me ? 'underline decoration-2 underline-offset-2' : ''"
            >{{ part.text }}</span
          ><template v-else>{{ part.text }}</template>
        </template>
      </p>
    </div>
    <span
      v-for="line in sentOutside"
      :key="line.state"
      class="mt-0.5 max-w-[85%] px-3 text-xs"
      :class="line.state === 'failed' ? 'text-ink-red-6' : 'text-ink-gray-6'"
      data-testid="sala-outside-state"
      >{{ line.text }}</span
    >
    <div
      v-if="message.state === 'failed'"
      class="flex max-w-[85%] items-center gap-1 pl-3"
      role="alert"
      data-testid="sala-not-sent"
    >
      <span class="min-w-0 text-right text-xs text-ink-red-6">{{
        message.error ? `No se mandó: ${message.error}` : 'No se mandó'
      }}</span>
      <button
        v-if="message.lost || editable"
        type="button"
        class="press min-h-11 flex-none rounded-full px-3 text-sm font-medium text-ink-gray-8"
        data-testid="sala-not-sent-action"
        @click="$emit(message.lost ? 'retry' : 'edit', message)"
      >
        {{ message.lost ? 'Reintentar' : 'Editar' }}
      </button>
    </div>
    <span
      v-else-if="message.state === 'sending' && last"
      class="mt-0.5 px-3 text-xs text-ink-gray-6"
      data-testid="sala-sending"
      >Enviando…</span
    >
    <span
      v-else-if="last && !message.state"
      class="num mt-0.5 px-3 text-xs text-ink-gray-6"
      :aria-label="`Enviado ${clock}`"
      >{{ clock
      }}<template
        v-if="
          message.channel &&
          message.channel !== 'In-app' &&
          message.channel !== 'System'
        "
      >
        · {{ channelLabel }}</template
      ></span
    >
  </div>
</template>
<script setup>
import { computed } from 'vue'
import SalaCard from './SalaCard.vue'
import { bodyParts, outsideStates } from '@/salas/text'
import { clockOf } from '@/salas/when'

const props = defineProps({
  message: { type: Object, required: true },
  first: { type: Boolean, default: true },
  last: { type: Boolean, default: true },
  /** Why the last tap on this card's button did not go, or ''. */
  cardError: { type: String, default: '' },
  /** Whether a refused message's «Editar» has a box to go back to (not while the room is archived). */
  editable: { type: Boolean, default: true },
  /** The room's people, for a card button that passes the work on. */
  members: { type: Array, default: () => [] },
})
defineEmits(['view', 'card', 'retry', 'edit'])

const files = computed(() => props.message.files || [])
const tiles = computed(() =>
  files.value.filter((f) => f.kind === 'image' || f.kind === 'video'),
)
const audios = computed(() => files.value.filter((f) => f.kind === 'audio'))
const others = computed(() => files.value.filter((f) => f.kind === 'file'))
const parts = computed(() =>
  bodyParts(props.message.body, props.message.mentions || []),
)
const clock = computed(() => clockOf(props.message.at))
const sentOutside = computed(() => outsideStates(props.message.outside))
const CHANNELS = { WhatsApp: 'WhatsApp', Telegram: 'Telegram', Email: 'correo' }
const channelLabel = computed(
  () => CHANNELS[props.message.channel] || props.message.channel,
)
</script>
