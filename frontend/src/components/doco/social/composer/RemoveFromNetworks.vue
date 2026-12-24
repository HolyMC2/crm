<!--
  RemoveFromNetworks — «Borrar de las redes». Every network that has the post is a row; the
  ones checked are asked to delete their copy, and each row says what its network answered.
  The post is «Cancelada» when none has it, which the server decides.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Borrar de las redes')"
    :dismissible="!busy"
    @update:open="$emit('update:open', $event)"
    @closed="$emit('closed')"
  >
    <ul
      class="overflow-hidden rounded-7 bg-surface-gray-1"
      data-testid="delete-sheet"
    >
      <li
        v-for="c in rows"
        :key="c.channel"
        :data-red="c.channel"
        :data-estado="c.state"
      >
        <component
          :is="canGo(c) ? 'label' : 'div'"
          class="flex min-h-14 items-start gap-3 px-4 py-3"
          :class="canGo(c) && 'state-layer cursor-pointer'"
        >
          <input
            v-if="canGo(c)"
            v-model="picked"
            type="checkbox"
            class="mt-0.5 size-5 flex-none text-[var(--muelle-accent)]"
            :value="c.channel"
            :disabled="busy"
          />
          <span
            v-else
            class="mt-0.5 size-5 flex-none text-ink-gray-7"
            :class="c.state === 'live' ? 'lucide-circle-alert' : 'lucide-check'"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-base font-medium text-ink-gray-9">{{
              channelName(c.channel)
            }}</span>
            <span
              v-if="c.why"
              role="alert"
              class="block text-sm"
              :class="c.by_hand ? 'text-ink-gray-8' : 'text-ink-red-7'"
              >{{ c.why }} {{ c.next }}
              <template v-if="c.permission">{{
                __('Permiso en Meta: {0}.', [c.permission])
              }}</template></span
            >
            <span v-else class="block text-sm text-ink-gray-7">{{
              stateOf(c)
            }}</span>
          </span>
        </component>
      </li>
    </ul>
    <p v-if="said" role="alert" class="mt-2 px-1 text-sm text-ink-red-7">
      {{ said }}
    </p>
    <template #actions>
      <template v-if="going.length">
        <p class="text-sm text-ink-gray-8">
          {{
            __(
              'Se va con sus comentarios y reacciones, y no se puede recuperar.',
            )
          }}
        </p>
        <Button
          variant="solid"
          theme="red"
          size="lg"
          class="min-h-12"
          :label="label"
          :loading="busy"
          :loading-text="__('Borrando…')"
          data-testid="delete-go"
          @click="go"
        />
      </template>
      <Button
        v-else
        size="lg"
        class="min-h-12"
        :label="__('Cerrar')"
        @click="$emit('update:open', false)"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import { BottomSheet, Button } from '@/components/ui'
import { channelName } from '@/composables/socialCalendar'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  /** Each network of the post, as api.social_options.networks answers it. */
  rows: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'removed', 'closed'])

const canGo = (c) => c.state === 'live' && !c.by_hand
const picked = ref(props.rows.filter(canGo).map((c) => c.channel))
const going = computed(() =>
  props.rows.filter((c) => canGo(c) && picked.value.includes(c.channel)),
)
const busy = ref(false)
const said = ref('')

const label = computed(() =>
  going.value.length === 1
    ? __('Borrar de {0}', [channelName(going.value[0].channel)])
    : __('Borrar de {0} redes', [going.value.length]),
)

function stateOf(c) {
  if (c.state === 'gone') return __('Borrada')
  if (c.state === 'ended') return __('La historia ya terminó')
  return c.scheduled ? __('Programada en Meta') : __('Publicada')
}

async function go() {
  busy.value = true
  said.value = ''
  try {
    const state = await call('doco_marketing.api.social_options.delete', {
      name: props.name,
      channels: JSON.stringify(going.value.map((c) => c.channel)),
    })
    emit('removed', state)
    if (state.channels.some((c) => c.state === 'live')) return
    toast.success(__('Borrada de las redes'))
    emit('update:open', false)
  } catch (error) {
    said.value = errorText(error, __('No se pudo borrar.'))
  } finally {
    busy.value = false
  }
}
</script>
