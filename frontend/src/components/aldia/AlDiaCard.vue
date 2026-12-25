<template>
  <!-- One card that fills the screen: the frame (its head, the tint and the
       word it takes while it is dragged) around what the kit's DecideCard
       says, then what lets the person decide without opening anything: who it
       is, the last words of the chat, the day around an event, before → after
       of what Muelle changed, their notes. The deck moves the frame itself
       (AlDiaMazo paints straight on `root`, `tint` and `stamp`). -->
  <article
    ref="root"
    class="al-dia-carta"
    :data-long="long ? '' : undefined"
    :aria-label="label"
    data-al-dia-carta
    :data-tipo="card.tipo"
    :data-id="card.id"
  >
    <span ref="tint" class="al-dia-velo" aria-hidden="true" />
    <span ref="stamp" class="al-dia-sello" aria-hidden="true" />
    <header class="al-dia-cab">
      <span :class="card.icon" class="size-[1.125rem]" aria-hidden="true" />
      <span class="min-w-0" data-al-dia-fuente>{{ card.source }}</span>
      <span v-if="state.state === 'editada'" class="al-dia-marca">{{
        di('Edited')
      }}</span>
      <span v-if="card.view.rule" class="al-dia-marca">{{
        card.view.rule
      }}</span>
      <span
        v-if="card.when"
        class="ml-auto text-right"
        :class="card.late ? 'font-semibold text-ink-red-7' : ''"
        data-al-dia-cuando
        >{{ card.when }}</span
      >
    </header>
    <div ref="scroller" class="al-dia-cuerpo">
      <div ref="content" class="al-dia-dentro">
        <p
          v-if="state.why"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
          data-al-dia-motivo
        >
          {{ state.why }}
        </p>
        <DecideCard
          size="screen"
          :view="view"
          :state="state.state || 'nueva'"
          :diff="state.diff || []"
          :option="option"
          :money="money"
          @update:option="(key) => $emit('option', key)"
          @guard="(action) => $emit('guard', action)"
          @photo="(images) => $emit('photo', images)"
        >
          <template #who>
            <div v-if="person" class="al-dia-quien" data-al-dia-persona>
              <span class="al-dia-disco" aria-hidden="true">{{
                person.initials
              }}</span>
              <span class="min-w-0">
                <b>{{ person.name }}</b>
                <small v-if="person.detail">{{ person.detail }}</small>
              </span>
            </div>
            <ul
              v-if="messages.length"
              class="al-dia-chat"
              :aria-label="di('Last messages')"
              data-al-dia-chat
            >
              <li
                v-for="(message, i) in messages"
                :key="i"
                class="al-dia-globo"
                :data-mine="message.mine ? '' : undefined"
              >
                <img
                  v-if="message.image"
                  :src="message.image"
                  :alt="message.text || di('Picture')"
                  loading="lazy"
                  @click="$emit('photo', [message.image])"
                />
                <template v-else>{{ message.text }}</template>
              </li>
            </ul>
          </template>
          <template #extra>
            <ol
              v-if="card.day && card.day.length > 1"
              class="al-dia-dia"
              :aria-label="di('Your day')"
              data-al-dia-dia
            >
              <li
                v-for="(event, i) in card.day"
                :key="i"
                :aria-current="event.current ? 'true' : undefined"
              >
                <i class="num">{{ event.time }}</i>
                <span>{{ event.title }}</span>
              </li>
            </ol>
            <ul
              v-if="card.steps?.length"
              class="space-y-1.5 text-[0.9375rem]"
              :aria-label="di('Steps')"
              data-al-dia-pasos
            >
              <li
                v-for="(step, i) in card.steps.slice(0, 5)"
                :key="i"
                class="flex items-start gap-2"
              >
                <span
                  :class="step.done ? 'lucide-square-check' : 'lucide-square'"
                  class="mt-0.5 size-[1.125rem] flex-none text-[var(--muelle-on-surface-variant)]"
                  aria-hidden="true"
                />
                <span class="sr-only">{{
                  step.done ? di('Done') : di('To do')
                }}</span>
                {{ step.text }}
              </li>
              <li v-if="card.steps.length > 5" class="pl-7">
                {{ di('{0} more', [card.steps.length - 5]) }}
              </li>
            </ul>
            <ul
              v-if="changes.length"
              class="al-dia-cambios"
              :aria-label="di('What changed')"
              data-al-dia-cambios
            >
              <li v-for="(change, i) in changes" :key="i">
                <s v-if="change.before">{{ change.before }}</s>
                {{ change.after || change.label }}
              </li>
              <li v-if="detail.more" class="!bg-transparent !px-0">
                {{ di('{0} more', [detail.more]) }}
              </li>
            </ul>
            <ul
              v-if="said.length"
              class="al-dia-notas"
              :aria-label="di('Notes')"
              data-al-dia-notas
            >
              <li v-for="(text, i) in said" :key="i">{{ text }}</li>
            </ul>
          </template>
        </DecideCard>
        <footer v-if="reach.length" class="al-dia-atajos">
          <component
            :is="way.to ? 'RouterLink' : 'a'"
            v-for="way in reach"
            :key="way.key"
            v-bind="
              way.to
                ? { to: way.to }
                : {
                    href: way.href,
                    target: way.blank ? '_blank' : undefined,
                    rel: way.blank ? 'noopener' : undefined,
                  }
            "
            class="press"
            :data-reach="way.key"
            @click="(event) => way.run && (event.preventDefault(), way.run())"
          >
            <span
              :class="way.icon"
              class="size-[1.125rem]"
              aria-hidden="true"
            />
            {{ way.label }}
          </component>
        </footer>
      </div>
    </div>
  </article>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import DecideCard from '@/components/ui/DecideCard.vue'
import { personOf, di } from '@/utils/alDia'

const props = defineProps({
  card: { type: Object, required: true },
  /** What its source keeps elsewhere (alDiaFuentes readDetail). */
  detail: { type: Object, default: () => ({}) },
  /** { state: 'cambio' | 'editada' | 'nueva', diff, why } */
  state: { type: Object, default: () => ({}) },
  notes: { type: Array, default: () => [] },
  option: { type: String, default: '' },
  money: { type: Function, required: true },
  /** Llamar, WhatsApp, Contestar: [{ key, label, icon, to | href }]. */
  reach: { type: Array, default: () => [] },
})
defineEmits(['option', 'guard', 'photo'])

const view = computed(() => {
  const { view } = props.card
  const image = props.detail.image
  return {
    ...view,
    why:
      view.why ||
      view.detail ||
      props.detail.question ||
      (props.detail.why || '').split('\n').slice(0, 4).join('\n'),
    hero:
      view.hero.kind === 'none' && image
        ? { kind: 'photo', images: [image], initials: '', bars: [] }
        : view.hero,
  }
})
const person = computed(() => {
  const { card, detail } = props
  const name = card.thread
    ? detail.person || card.person?.name
    : card.person?.name || detail.person
  if (!name || name === card.view.title) return null
  return personOf(
    name,
    card.person?.detail || detail.phone || detail.about || '',
  )
})
const messages = computed(() => {
  return (props.detail.messages || [])
    .filter((message) => message.text || message.image)
    .slice(-3)
})
const changes = computed(() => (props.detail.changes || []).slice(0, 4))
const said = computed(() => [...(props.detail.notes || []), ...props.notes])
const label = computed(
  () => props.card.view.title || person.value?.name || props.card.source,
)

const root = ref(null)
const tint = ref(null)
const stamp = ref(null)
const scroller = ref(null)
const content = ref(null)
// A card longer than the screen scrolls up and down: then only a sideways
// swipe decides, and the dock does the rest.
const long = ref(false)
let watcher = null
onMounted(() => {
  if (typeof ResizeObserver !== 'function') return
  watcher = new ResizeObserver(() => {
    const box = scroller.value
    if (box) long.value = box.scrollHeight > box.clientHeight + 4
  })
  watcher.observe(scroller.value)
  watcher.observe(content.value)
})
onBeforeUnmount(() => watcher?.disconnect())

defineExpose({ root, tint, stamp, long })
</script>
<style scoped>
.al-dia-carta {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--muelle-shape-2xl, 28px);
  background: var(--muelle-surface-container-low);
  color: var(--muelle-ink-gray-9);
  box-shadow:
    var(--muelle-elevation-edge),
    0 0.75rem 2rem rgb(0 0 0 / 0.08);
  will-change: transform;
  transform-origin: 50% 60%;
  backface-visibility: hidden;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
}
.al-dia-carta:active {
  cursor: grabbing;
}
.al-dia-carta[data-long] {
  touch-action: pan-y;
}
.al-dia-velo {
  position: absolute;
  inset: 0;
  z-index: 1;
  opacity: 0;
  pointer-events: none;
  will-change: opacity;
}
.al-dia-sello {
  position: absolute;
  z-index: 2;
  top: 1.125rem;
  opacity: 0;
  pointer-events: none;
  border-radius: 0.875rem;
  padding: 0.5rem 1rem;
  font-size: 1.25rem;
  line-height: 1.2;
  font-weight: 700;
  color: var(--muelle-surface-base);
  max-width: calc(100% - 2.25rem);
}
.al-dia-velo[data-way='yes'] {
  background: var(--muelle-status-green-bg);
}
.al-dia-sello[data-way='yes'] {
  left: 1.125rem;
  background: var(--muelle-status-green-ink);
}
.al-dia-velo[data-way='no'] {
  background: var(--muelle-status-red-bg);
}
.al-dia-sello[data-way='no'] {
  right: 1.125rem;
  background: var(--muelle-status-red-ink);
}
.al-dia-velo[data-way='later'] {
  background: var(--muelle-status-orange-bg);
}
.al-dia-sello[data-way='later'] {
  left: 50%;
  transform: translateX(-50%);
  background: var(--muelle-status-orange-ink);
}
.al-dia-velo[data-way='muelle'] {
  background: var(--muelle-status-blue-bg);
}
.al-dia-sello[data-way='muelle'] {
  top: auto;
  bottom: 1.5rem;
  left: 50%;
  width: max-content;
  transform: translateX(-50%);
  background: var(--muelle-status-blue-ink);
}
.al-dia-cab {
  display: flex;
  flex: none;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  min-height: 2.75rem;
  padding: 1rem 1.125rem 0;
  font-size: 0.875rem;
  line-height: 1.3;
  color: var(--muelle-on-surface-variant);
}
.al-dia-cab > :first-child {
  flex: none;
}
.al-dia-marca {
  border-radius: var(--muelle-shape-chip, 8px);
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
  padding: 0.125rem 0.5rem;
}
.al-dia-cuerpo {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
.al-dia-carta[data-long] .al-dia-cuerpo {
  overflow-y: auto;
}
.al-dia-dentro {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-height: 100%;
  padding: 0.625rem 1.125rem 1.125rem;
}
.al-dia-quien {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.al-dia-disco {
  display: grid;
  flex: none;
  place-items: center;
  width: 3.25rem;
  height: 3.25rem;
  border-radius: 9999px;
  background: var(--muelle-surface-container-highest);
  color: var(--muelle-ink-gray-8);
  font-size: 1.125rem;
  font-weight: 600;
}
.al-dia-quien b {
  display: block;
  font-size: 1.0625rem;
  line-height: 1.3;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.al-dia-quien small {
  display: block;
  font-size: 0.875rem;
  color: var(--muelle-on-surface-variant);
}
.al-dia-chat,
.al-dia-cambios,
.al-dia-notas,
.al-dia-dia {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.al-dia-globo {
  align-self: flex-start;
  max-width: 92%;
  overflow: hidden;
  border-radius: 0.25rem 1.125rem 1.125rem;
  background: var(--muelle-surface-base);
  padding: 0.625rem 0.875rem;
  font-size: 1.0625rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
  white-space: pre-line;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 6;
}
.al-dia-globo[data-mine] {
  align-self: flex-end;
  border-radius: 1.125rem 0.25rem 1.125rem 1.125rem;
  background: var(--muelle-status-green-bg);
  color: var(--muelle-status-green-ink);
}
.al-dia-globo img {
  display: block;
  max-height: 11rem;
  border-radius: 0.75rem;
  -webkit-user-drag: none;
}
.al-dia-dia li {
  display: grid;
  grid-template-columns: minmax(3.25rem, auto) 1fr;
  gap: 0.625rem;
  font-size: 0.9375rem;
}
.al-dia-dia i {
  padding-top: 0.5625rem;
  font-style: normal;
  color: var(--muelle-on-surface-variant);
}
.al-dia-dia span {
  border-radius: 0.75rem;
  background: var(--muelle-surface-base);
  padding: 0.5625rem 0.75rem;
}
.al-dia-dia [aria-current] span {
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
  font-weight: 600;
}
.al-dia-cambios li {
  border-radius: 0.875rem;
  background: var(--muelle-surface-base);
  padding: 0.625rem 0.875rem;
  font-size: 0.9375rem;
  overflow-wrap: anywhere;
}
.al-dia-cambios s {
  display: block;
  font-size: 0.875rem;
  color: var(--muelle-on-surface-variant);
}
.al-dia-notas li {
  border-radius: 0.75rem;
  background: var(--muelle-status-orange-bg);
  color: var(--muelle-status-orange-ink);
  padding: 0.5rem 0.75rem;
  font-size: 0.9375rem;
  overflow-wrap: anywhere;
}
/* At the card's foot; over what scrolls, unless the screen is short or the text large. */
.al-dia-atajos {
  position: sticky;
  bottom: 0;
  z-index: 1;
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: auto -1.125rem -1.125rem;
  background: linear-gradient(
    to top,
    var(--muelle-surface-container-low) 80%,
    transparent
  );
  padding: 0.75rem 1.125rem 1.125rem;
}
@media (max-height: 560px) {
  .al-dia-atajos {
    position: static;
  }
}
@media (--large-text) {
  .al-dia-atajos {
    position: static;
  }
}
.al-dia-atajos > * {
  display: flex;
  flex: 1 1 6.5rem;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-height: 3rem;
  border-radius: 9999px;
  background: var(--muelle-surface-container-highest);
  color: var(--muelle-ink-gray-9);
  padding: 0 0.75rem;
  font-size: 0.9375rem;
  font-weight: 550;
}
</style>
