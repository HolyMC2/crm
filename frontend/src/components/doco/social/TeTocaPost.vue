<!--
  TeTocaPost — one post of «Te toca», with all it takes to deal with it here: what it
  looks like, what it says, when and where it goes out, and the one or two things to do.
  A post that did not go out draws PublishStatusPanel (retry, correct the text, publish it
  anyway, change the product); the rest is read, approved or opened.
-->
<template>
  <article class="space-y-3 px-4 pb-4 pt-1" :data-te-toca="row.name">
    <div class="flex gap-3">
      <button
        v-if="row.images.length"
        type="button"
        class="press relative size-20 flex-none overflow-hidden rounded-5 bg-surface-gray-3"
        :aria-label="__('Abrir {0}', [postTitle(row)])"
        @click="emit('open', row)"
      >
        <img
          :src="row.images[0]"
          alt=""
          loading="lazy"
          class="size-full object-cover"
        />
        <span
          v-if="row.images.length > 1"
          class="ui-inverse num absolute bottom-1 right-1 rounded-full px-1.5 text-xs"
          >+{{ row.images.length - 1 }}</span
        >
      </button>
      <div class="min-w-0 flex-1">
        <p
          class="line-clamp-2 break-words text-md font-semibold text-ink-gray-9"
        >
          {{ postTitle(row) }}
        </p>
        <p
          class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-gray-7"
        >
          <NetworkIcons :channels="row.channels" />
          <span>{{
            [
              row.scheduled_time
                ? whenWords(row.scheduled_time)
                : __('sin fecha'),
              branch,
            ]
              .filter(Boolean)
              .join(', ')
          }}</span>
        </p>
      </div>
    </div>

    <PublishStatusPanel
      v-if="stuck"
      flat
      :post="panelPost"
      :state="row.state"
      @settled="emit('changed', row)"
      @replaced="emit('replaced', row)"
    />
    <div v-else-if="row.caption">
      <p
        ref="caption"
        class="whitespace-pre-line break-words text-base text-ink-gray-8"
        :class="whole ? '' : 'line-clamp-4'"
      >
        {{ whole ? row.caption : row.caption.replace(/\n\s*\n/g, '\n') }}
      </p>
      <button
        v-if="cut || whole"
        type="button"
        class="press -ml-2 min-h-9 rounded-full px-2 text-sm font-medium text-ink-gray-8"
        :aria-expanded="String(whole)"
        @click="whole = !whole"
      >
        {{ whole ? __('Ver menos') : __('Ver todo') }}
      </button>
    </div>
    <p v-if="expires" class="text-sm text-ink-amber-9 dark:text-amber-200">
      {{ expires }}
    </p>
    <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>

    <div class="flex flex-wrap gap-2">
      <Button
        v-for="action in actions"
        :key="action.key"
        size="lg"
        class="min-h-11"
        :variant="action.quiet ? 'ghost' : 'subtle'"
        :label="action.label"
        :loading="action.key === 'leave' && leaving"
        :data-testid="`te-toca-${action.key}`"
        @click="action.run"
      />
    </div>
  </article>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import { Button } from '@/components/ui'
import NetworkIcons from '@/components/doco/social/NetworkIcons.vue'
import PublishStatusPanel from '@/components/doco/social/composer/PublishStatusPanel.vue'
import { postTitle, whenWords, ymd } from '@/composables/socialCalendar'
import { TODAY } from '@/composables/socialToday'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  /** A post as api.social_today.get_today draws it. */
  row: { type: Object, required: true },
  /** Its group: fallo, agotada, revisar, mano, aprobar. */
  group: { type: String, required: true },
  branch: { type: String, default: '' },
  /** Why the last «Aprobar» or «Rechazar» did not go through. */
  refusal: { type: String, default: '' },
  manager: { type: Boolean, default: false },
})
const emit = defineEmits([
  'open',
  'plan',
  'approve',
  'reject',
  'changed',
  'replaced',
])

const stuck = computed(() => ['fallo', 'agotada'].includes(props.group))
const panelPost = computed(() => ({
  name: props.row.name,
  status: props.row.status,
  held: props.group === 'agotada',
  channelStates: props.row.channels,
}))

const caption = ref(null)
const cut = ref(false)
const whole = ref(false)
onMounted(async () => {
  await nextTick()
  const el = caption.value
  cut.value = Boolean(el) && el.scrollHeight > el.clientHeight + 2
})

// Nobody approving it in time cancels it: said while there is still time, on its last day.
const waits = computed(
  () => props.row.status === 'Pending Approval' && !props.row.manual_publish,
)
const expires = computed(() => {
  const at = props.row.scheduled_time
  if (!waits.value || !at) return ''
  const tomorrow = new Date(Date.now() + 864e5)
  return at.slice(0, 10) <= ymd(tomorrow)
    ? __('Si nadie la aprueba antes de {0}, se cancela.', [whenWords(at)])
    : ''
})

const problem = computed(() => props.refusal || trouble.value)
const trouble = ref('')
const leaving = ref(false)
async function leave() {
  leaving.value = true
  trouble.value = ''
  try {
    await call(`${TODAY}leave_failed`, { name: props.row.name })
    toast.success(__('Se quedó así: no se vuelve a intentar.'))
    emit('changed', props.row)
  } catch (error) {
    trouble.value = errorText(error, __('No se pudo guardar.'))
  } finally {
    leaving.value = false
  }
}

const actions = computed(() => {
  const { row } = props
  const say = (key, label, run, quiet = false) => ({ key, label, run, quiet })
  const open = (label, quiet) =>
    say('open', label, () => emit('open', row), quiet)
  if (props.group === 'fallo')
    return [
      open(__('Abrir'), true),
      say('leave', __('Dejarla así'), leave, true),
    ]
  if (props.group === 'agotada') return [open(__('Abrir'), true)]
  if (props.group === 'mano' || row.manual_publish)
    return [open(__('Publicarla a mano'))]
  if (!props.manager || !waits.value) return [open(__('Revisar'))]
  // Approved with no date it would have no day to go out.
  const first = row.scheduled_time
    ? say('approve', __('Aprobar'), () => emit('approve', row))
    : say('plan', __('Ponerle fecha'), () => emit('plan', row))
  return [
    first,
    say('reject', __('Rechazar'), () => emit('reject', row), true),
    open(__('Abrir'), true),
  ]
})
</script>
