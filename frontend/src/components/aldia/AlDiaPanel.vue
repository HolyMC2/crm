<template>
  <!-- The one small panel over the dock: when, a note, whom, or what Muelle
       could do with this card. One tap finishes it. It hangs over the page
       (transform only) and a touch on the card closes it. -->
  <Transition name="al-dia-panel" @after-leave="held = ''">
    <section
      v-if="way"
      ref="panel"
      role="dialog"
      class="al-dia-panel"
      :aria-label="title"
      :style="{ bottom: `${lift}px` }"
      :data-al-dia-panel="held"
      @keydown.esc.stop.prevent="$emit('close')"
    >
      <template v-if="held === 'later'">
        <Segmented
          v-if="schedules"
          v-model="modo"
          class="mb-3"
          fit="content"
          :label="di('What happens then')"
          :options="[
            { value: 'recordar', label: di('Remind me') },
            { value: 'hacer', label: di('Do it then') },
          ]"
        />
        <div class="al-dia-fila">
          <button
            v-for="time in times"
            :key="time.key"
            type="button"
            class="al-dia-op press"
            :data-time="time.key"
            @click="$emit('pick', { time, modo })"
          >
            {{ time.label }}<small v-if="time.detail">{{ time.detail }}</small>
          </button>
        </div>
        <form class="al-dia-campo" @submit.prevent="pickOther">
          <label class="sr-only" for="al-dia-otra">{{
            di('Another time')
          }}</label>
          <input
            id="al-dia-otra"
            v-model="other"
            type="datetime-local"
            :min="`${now.date}T${now.time}`"
          />
          <button
            type="submit"
            class="press"
            :disabled="!other"
            :aria-label="di('Use this time')"
          >
            <span class="lucide-arrow-up size-5" aria-hidden="true" />
          </button>
        </form>
      </template>

      <template v-else-if="held === 'pass'">
        <div class="al-dia-caras" data-al-dia-gente>
          <button
            v-for="person in shown"
            :key="person.user"
            type="button"
            class="press al-dia-cara"
            :data-person="person.user"
            @click="
              $emit('pick', { usuario: person.user, nombre: person.name })
            "
          >
            <span class="al-dia-disco" aria-hidden="true">{{
              initials(person.name)
            }}</span>
            <span>{{ firstName(person.name) }}</span>
          </button>
          <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
            {{ problem }}
          </p>
          <p
            v-else-if="!people.length && !loading"
            class="text-sm text-[var(--muelle-on-surface-variant)]"
          >
            {{ di('Nobody on your team is called that.') }}
          </p>
        </div>
        <form class="al-dia-campo" @submit.prevent="passFirst">
          <input
            v-model="words"
            :placeholder="di('Find someone else')"
            :aria-label="di('Find someone else')"
            autocomplete="off"
            enterkeyhint="done"
          />
          <button
            type="button"
            class="press"
            :aria-label="di('With a date and a note')"
            :title="di('With a date and a note')"
            data-al-dia-pasar-mas
            @click="$emit('more')"
          >
            <span class="lucide-sliders-horizontal size-5" aria-hidden="true" />
          </button>
        </form>
      </template>

      <template v-else>
        <div v-if="held === 'muelle'" class="al-dia-fila mb-3">
          <button
            v-for="(idea, i) in ideas"
            :key="idea"
            type="button"
            class="al-dia-op press"
            @click="$emit('pick', { texto: idea, first: i === 0 })"
          >
            {{ idea }}
          </button>
        </div>
        <form class="al-dia-campo !mt-0" @submit.prevent="sendWords">
          <input
            ref="field"
            v-model="words"
            :placeholder="
              held === 'note' ? di('Write a note') : di('Or tell it what to do')
            "
            :aria-label="
              held === 'note' ? di('Write a note') : di('Or tell it what to do')
            "
            autocomplete="off"
            enterkeyhint="send"
            :maxlength="held === 'note' ? 4000 : 1000"
          />
          <button
            type="submit"
            class="press"
            :disabled="!words.trim()"
            :aria-label="held === 'note' ? di('Save the note') : di('Send')"
          >
            <span class="lucide-arrow-up size-5" aria-hidden="true" />
          </button>
        </form>
      </template>
    </section>
  </Transition>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Segmented } from '@/components/ui'
import { civil, laterTimes, muelleIdeas, di } from '@/utils/alDia'
import { readPeople } from '@/composables/alDiaFuentes'
import { errorText } from '@/utils/errorText'
import { initials } from '@/utils/display'

const props = defineProps({
  /** '' | 'later' | 'note' | 'pass' | 'muelle' */
  way: { type: String, default: '' },
  card: { type: Object, default: null },
  /** Read the team before the panel opens. */
  warm: { type: Boolean, default: false },
})
const emit = defineEmits(['pick', 'close', 'more'])

const title = computed(
  () =>
    ({
      later: di('Later'),
      note: di('Note'),
      pass: di('Pass to'),
      muelle: 'Muelle',
    })[props.way] || '',
)
// what it shows while it leaves
const held = ref('')
const panel = ref(null)
const field = ref(null)
const words = ref('')
const other = ref('')
const modo = ref('recordar')
const now = ref(civil())
const times = computed(() => laterTimes(props.card, now.value))
const ideas = computed(() => muelleIdeas(props.card))
// «Hacerlo a esa hora»: a decision with something to do then
const schedules = computed(() =>
  Boolean(
    props.card?.tipo === 'decidir' &&
      props.card.view.act &&
      !props.card.view.guard &&
      props.card.view.primary,
  ),
)

let from = null
watch(
  () => props.way,
  async (way) => {
    if (!way) {
      // the keyboard goes back where it was
      if (panel.value?.contains(document.activeElement))
        from?.focus?.({ preventScroll: true })
      return
    }
    from = document.activeElement
    held.value = way
    words.value = ''
    other.value = ''
    modo.value = 'recordar'
    now.value = civil()
    if (way === 'pass' && !people.value.length) find()
    await nextTick()
    if (way === 'note') field.value?.focus({ preventScroll: true })
    else
      panel.value
        ?.querySelector('button, input')
        ?.focus({ preventScroll: true })
  },
)

function pickOther() {
  const [date, time] = other.value.split('T')
  if (!date || !time) return
  emit('pick', {
    time: {
      key: 'otra',
      label: new Intl.DateTimeFormat(
        document.documentElement.lang || undefined,
        {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: 'UTC',
        },
      ).format(new Date(`${date}T${time.slice(0, 5)}:00Z`)),
      detail: '',
      date,
      time: time.slice(0, 5),
    },
    modo: modo.value,
  })
}
function sendWords() {
  const text = words.value.trim()
  if (!text) return
  emit('pick', held.value === 'note' ? { text } : { texto: text })
}

// the team, whom this person passes things to most first
const people = ref([])
const loading = ref(false)
const problem = ref('')
const FACES = 8
const shown = computed(() => people.value.slice(0, FACES))
let seq = 0
async function find(search = '') {
  const mine = ++seq
  loading.value = true
  problem.value = ''
  try {
    const found = await readPeople(search)
    if (mine === seq) people.value = found
  } catch (error) {
    if (mine === seq) problem.value = errorText(error)
  } finally {
    if (mine === seq) loading.value = false
  }
}
let timer = 0
watch(words, (text) => {
  if (held.value !== 'pass') return
  clearTimeout(timer)
  timer = setTimeout(() => find(text.trim()), 250)
})
function passFirst() {
  const person = shown.value[0]
  if (words.value.trim() && person && !loading.value)
    emit('pick', { usuario: person.user, nombre: person.name })
}
watch(
  () => props.warm,
  (on) => on && !people.value.length && !loading.value && find(),
  { immediate: true },
)
const firstName = (name) => String(name || '').split(/\s+/)[0]

// over the on-screen keyboard, where it covers the page instead of resizing it
const lift = ref(0)
function measure() {
  const vv = window.visualViewport
  lift.value = vv
    ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
    : 0
}
window.visualViewport?.addEventListener('resize', measure)
window.visualViewport?.addEventListener('scroll', measure)
onBeforeUnmount(() => {
  clearTimeout(timer)
  window.visualViewport?.removeEventListener('resize', measure)
  window.visualViewport?.removeEventListener('scroll', measure)
})
</script>
<style scoped>
.al-dia-panel {
  position: absolute;
  inset-inline: 0;
  z-index: 50;
  max-height: 70%;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: var(--muelle-shape-2xl, 28px) var(--muelle-shape-2xl, 28px) 0 0;
  background: var(--muelle-surface-container);
  padding: 1rem 1rem max(env(safe-area-inset-bottom), 1.125rem);
  box-shadow: 0 -0.5rem 2rem rgb(0 0 0 / 0.14);
}
.al-dia-panel-enter-active,
.al-dia-panel-leave-active {
  transition: transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.al-dia-panel-leave-active {
  transition-duration: 180ms;
}
.al-dia-panel-enter-from,
.al-dia-panel-leave-to {
  transform: translateY(105%);
}
.al-dia-fila,
.al-dia-caras {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.al-dia-op {
  min-height: 2.75rem;
  border-radius: 0.875rem;
  background: var(--muelle-surface-base);
  color: var(--muelle-ink-gray-9);
  padding: 0.25rem 1rem;
  font-size: 0.9375rem;
  font-weight: 550;
  text-align: left;
}
.al-dia-op small {
  margin-left: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 400;
  color: var(--muelle-on-surface-variant);
}
.al-dia-caras {
  min-height: 5.25rem;
}
.al-dia-cara {
  display: grid;
  width: 4.5rem;
  justify-items: center;
  align-content: start;
  gap: 0.375rem;
  border-radius: 1rem;
  padding: 0.25rem 0;
  font-size: 0.8125rem;
  color: var(--muelle-ink-gray-9);
}
.al-dia-cara > :last-child {
  max-width: 100%;
  overflow-wrap: anywhere;
}
.al-dia-disco {
  display: grid;
  place-items: center;
  width: 3.25rem;
  height: 3.25rem;
  border-radius: 9999px;
  background: var(--muelle-surface-base);
  font-size: 1.0625rem;
  font-weight: 600;
}
.al-dia-campo {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-top: 0.75rem;
  border-radius: 1.125rem;
  background: var(--muelle-surface-base);
  padding: 0.25rem 0.25rem 0.25rem 1rem;
}
.al-dia-campo:focus-within {
  box-shadow: 0 0 0 2px var(--muelle-accent);
}
.al-dia-campo input {
  flex: 1;
  min-width: 0;
  min-height: 2.75rem;
  border: 0;
  background: none;
  padding: 0;
  font-size: 1rem;
  color: inherit;
  outline: none;
  box-shadow: none;
}
.al-dia-campo button {
  display: grid;
  flex: none;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: 9999px;
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
}
.al-dia-campo button[type='submit']:not(:disabled) {
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
}
.al-dia-campo button:disabled {
  color: var(--muelle-on-surface-variant);
}
@media (prefers-reduced-motion: reduce) {
  .al-dia-panel-enter-active,
  .al-dia-panel-leave-active {
    transition: opacity 120ms linear;
  }
  .al-dia-panel-enter-from,
  .al-dia-panel-leave-to {
    transform: none;
    opacity: 0;
  }
}
</style>
