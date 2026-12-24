<!--
  PublishStatusPanel — how a post is going out, one row per network: its link once it is
  live, the wait, or why it failed with the next step and «Reintentar». Above them, the
  post that waits because its products ran out: «Publicar igual» or «Cambiar producto».
  While a network is being sent the panel asks again every few seconds and emits `settled`
  with the post's new state; `replaced` when the post is now about another product, and
  `crop` when a network refused a picture for its shape and it has to be framed again.
  In a card of «Te toca» (`flat`) it draws no frame of its own, and starts from the `state`
  the page already read. Server: doco_marketing api/social_retry.py.
-->
<template>
  <section
    v-if="post.held || rows.length"
    class="flex-none space-y-1.5"
    :class="
      flat
        ? ''
        : 'max-h-[55vh] overflow-y-auto border-b border-outline-gray-1 px-4 py-2.5'
    "
    aria-live="polite"
    data-testid="publish-status"
  >
    <div
      v-if="held"
      class="rounded-6 bg-surface-amber-1 px-3 py-2.5 dark:bg-amber-300/10"
      data-testid="stock-hold"
    >
      <p
        class="text-[0.8125rem] font-semibold text-ink-amber-9 dark:text-amber-200"
      >
        {{ __('No salió.') }} {{ held.why }}
      </p>
      <p v-if="!answer.can_publish" class="text-[0.8125rem] text-ink-gray-8">
        {{ __('Un gestor de Redes puede publicarla igual.') }}
      </p>
      <p
        v-if="problems.held"
        role="alert"
        class="mt-1 text-[0.8125rem] text-ink-red-7"
      >
        {{ problems.held }}
      </p>
      <div v-if="!picking" class="mt-2 flex flex-wrap gap-2">
        <Button
          v-if="answer.can_publish"
          class="min-h-11"
          :label="held.back ? __('Publicarla') : __('Publicar igual')"
          :loading="busy.held"
          data-testid="publish-anyway"
          @click="publishAnyway"
        />
        <Button
          class="min-h-11"
          :label="__('Cambiar producto')"
          :disabled="busy.held"
          data-testid="change-product"
          @click="openPicker"
        />
      </div>
      <div v-else class="mt-2">
        <input
          v-model="query"
          type="search"
          class="h-11 w-full rounded-6 bg-surface-base px-3 text-[0.875rem] text-ink-gray-9"
          :placeholder="__('Buscar producto')"
          :aria-label="__('Buscar producto')"
          data-testid="product-search"
        />
        <ul class="mt-1.5 max-h-56 overflow-y-auto" data-testid="product-list">
          <li v-for="p in products" :key="p.item">
            <button
              type="button"
              class="state-layer flex min-h-13 w-full items-center gap-2.5 rounded-6 px-2 text-left text-[0.875rem]"
              :class="
                picked === p.item
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'text-ink-gray-9'
              "
              :aria-pressed="picked === p.item"
              @click="picked = p.item"
            >
              <img
                v-if="p.image"
                :src="p.image"
                alt=""
                loading="lazy"
                class="size-10 flex-none rounded-4 bg-surface-gray-2 object-cover"
              />
              <span
                v-else
                class="lucide-image-off mx-2.5 size-5 flex-none text-ink-gray-5"
                :title="__('Sin foto')"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">{{ p.item_name }}</span>
            </button>
          </li>
        </ul>
        <p
          v-if="!searching && !products.length"
          class="px-2 py-1.5 text-[0.8125rem] text-ink-gray-8"
        >
          {{ __('No hay existencias de ese producto en la sucursal.') }}
        </p>
        <div class="mt-2 flex flex-wrap justify-end gap-2">
          <Button
            class="min-h-11"
            variant="ghost"
            :label="__('Cancelar')"
            :disabled="busy.held"
            @click="picking = false"
          />
          <Button
            class="min-h-11"
            :label="__('Usar este producto')"
            :loading="busy.held"
            :disabled="!picked"
            data-testid="use-product"
            @click="changeProduct"
          />
        </div>
      </div>
    </div>

    <template v-for="c in rows" :key="c.channel">
      <a
        v-if="c.state === 'live'"
        :href="c.permalink"
        target="_blank"
        rel="noopener"
        class="flex items-center gap-2 rounded-5 bg-surface-green-2 px-2.5 py-1.5 text-[0.75rem] font-semibold text-ink-green-8 hover:brightness-95"
      >
        <NetworkIcon :channel="c.channel" />
        <span>{{ __('{0}: publicada', [channelName(c.channel)]) }}</span>
        <span class="ml-auto inline-flex items-center gap-1"
          >{{ chLabel(c.channel) }}
          <span class="lucide-external-link size-3.5" aria-hidden="true"
        /></span>
      </a>
      <div
        v-else-if="c.state === 'scheduled'"
        class="flex items-center gap-2 rounded-5 bg-surface-blue-2 px-2.5 py-1.5 text-[0.75rem] font-semibold text-ink-blue-9"
      >
        <NetworkIcon :channel="c.channel" />
        <span>{{
          __('{0}: programada en Meta', [channelName(c.channel)])
        }}</span>
        <span class="ml-auto text-[0.6875rem] font-normal text-ink-gray-6">{{
          __('el enlace aparece al publicarse')
        }}</span>
      </div>
      <p
        v-else-if="c.state === 'sending'"
        class="flex min-h-11 items-center gap-2 rounded-6 bg-surface-gray-2 px-3 text-[0.8125rem] text-ink-gray-8"
        :data-red="c.channel"
        data-estado="enviando"
      >
        <span
          class="lucide-loader-circle size-4 flex-none animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {{ __('{0}: enviando…', [channelName(c.channel)]) }}
      </p>
      <div
        v-else
        class="rounded-6 px-3 py-2.5"
        :class="
          c.state === 'waiting' ? 'bg-surface-gray-2' : 'bg-surface-red-1'
        "
        :data-red="c.channel"
        :data-estado="c.state === 'waiting' ? 'espera' : 'fallo'"
      >
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div class="min-w-0 flex-1 basis-52 text-[0.8125rem]">
            <p
              class="font-semibold"
              :class="
                c.state === 'waiting' ? 'text-ink-gray-9' : 'text-ink-red-7'
              "
            >
              <NetworkIcon
                :channel="c.channel"
                class="mr-0.5 inline-block align-[-0.125em]"
              />
              {{
                c.state === 'waiting'
                  ? __('{0}: espera su turno', [channelName(c.channel)])
                  : __('{0}: no salió', [channelName(c.channel)])
              }}
            </p>
            <p v-if="c.why" class="text-ink-gray-8">
              {{ c.why }}
              {{
                c.state === 'failed' && askManager
                  ? __('Pídele a un gestor de Redes que la reintente.')
                  : c.next
              }}
            </p>
          </div>
          <div v-if="c.fix_text && c.can_retry" class="basis-full">
            <textarea
              v-model="texts[c.channel]"
              rows="3"
              class="max-h-36 w-full rounded-6 bg-surface-base px-3 py-2 text-[0.875rem] text-ink-gray-9"
              :aria-label="__('Texto para {0}', [channelName(c.channel)])"
              :data-testid="`text-${c.channel}`"
            />
            <p
              v-if="limitOf(c.channel)"
              class="num text-right text-[0.75rem]"
              :class="fits(c) ? 'text-ink-gray-7' : 'text-ink-red-7'"
            >
              {{ formatNumber(texts[c.channel].length) }} /
              {{ formatNumber(limitOf(c.channel)) }}
            </p>
          </div>
          <div
            v-if="c.can_retry || (c.fix_settings && answer?.can_set_up)"
            class="flex flex-none flex-wrap gap-2"
          >
            <Button
              v-if="c.fix_settings && answer?.can_set_up"
              class="min-h-11"
              variant="ghost"
              :label="__('Abrir ajustes')"
              data-testid="open-settings"
              @click="openSettings"
            />
            <Button
              v-if="c.can_retry && c.fix_crop"
              class="min-h-11"
              :variant="needsCrop(c) ? 'subtle' : 'ghost'"
              :label="needsCrop(c) ? __('Recortar') : __('Cambiar recorte')"
              :data-testid="`crop-${c.channel}`"
              @click="$emit('crop', c.channel)"
            />
            <Button
              v-if="c.can_retry && !needsCrop(c)"
              class="min-h-11"
              :label="__('Reintentar')"
              :disabled="c.fix_text && !fits(c)"
              :aria-label="__('Reintentar en {0}', [channelName(c.channel)])"
              :data-testid="`retry-${c.channel}`"
              @click="retry(c)"
            />
          </div>
        </div>
        <p
          v-if="problems[c.channel]"
          role="alert"
          class="mt-1 text-[0.8125rem] text-ink-red-7"
        >
          {{ problems[c.channel] }}
        </p>
      </div>
    </template>
    <p
      v-if="problems.read"
      role="alert"
      class="text-[0.8125rem] text-ink-red-7"
    >
      {{ problems.read }}
    </p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { useDebounceFn } from '@vueuse/core'
import Button from '@/components/ui/Button.vue'
import NetworkIcon from '@/components/doco/social/NetworkIcon.vue'
import { chLabel, channelName } from '@/composables/socialCalendar'
import { cropFor, refusedBy, sentCrops } from '@/composables/socialFrame'
import { isVideo, piecesOf } from '@/composables/socialVideo'
import { activeSettingsPage, showSettings } from '@/composables/settings'
import { errorText } from '@/utils/errorText'
import { formatNumber } from '@/utils/tenantFormat'

const props = defineProps({
  /** The composer's form: name, status, held, media and channelStates (channel, status, permalink, native_scheduled). */
  post: { type: Object, required: true },
  /** What api.social_retry.state answers, when the page has it already. */
  state: { type: Object, default: null },
  flat: { type: Boolean, default: false },
})
const emit = defineEmits(['settled', 'replaced', 'leave', 'crop'])

const API = 'doco_marketing.api.social_retry.'
// Instagram's own limit; Facebook has none a shop would reach.
const limitOf = (channel) => (channel.startsWith('IG') ? 2200 : 0)
const fits = (c) => {
  const text = (texts[c.channel] || '').trim()
  return (
    Boolean(text) && (!limitOf(c.channel) || text.length <= limitOf(c.channel))
  )
}

// A network that refused the shape of a picture goes again once each one has its crop.
const picturesOf = (channel) =>
  piecesOf(channel, props.post.media).filter((m) => !isVideo(m))
const needsCrop = (c) =>
  Boolean(c.fix_crop) &&
  (refusedBy(c.channel, props.post.media).length > 0 ||
    !picturesOf(c.channel).some((m) => cropFor(m, c.channel)))
const cropsOf = (channel) =>
  Object.fromEntries(
    picturesOf(channel)
      .filter((m) => cropFor(m, channel))
      .map((m) => [
        m.media_file,
        sentCrops({ [channel]: cropFor(m, channel) })[channel],
      ]),
  )

const answer = ref(null)
const busy = reactive({})
const problems = reactive({})
const texts = reactive({})
// what a network took with another text: the composer's own field follows it
const corrected = {}

const RETRYING = ['Failed', 'Partially Published']
// Only a post with something to say costs a request: a live one paints from the form.
const asks = computed(
  () =>
    Boolean(props.post.held) ||
    (props.post.channelStates || []).some(
      (c) =>
        ['Failed', 'Publishing'].includes(c.status) ||
        (c.status === 'Pending' && RETRYING.includes(props.post.status)),
    ),
)
const known = computed(
  () =>
    answer.value?.channels ||
    (props.post.channelStates || []).map((c) => ({
      ...c,
      state:
        {
          Published: 'live',
          Failed: 'failed',
          Publishing: 'sending',
        }[c.status] ||
        (c.status === 'Scheduled' && c.native_scheduled ? 'scheduled' : ''),
    })),
)
const rows = computed(() =>
  known.value
    .map((c) => (busy[c.channel] ? { ...c, state: 'sending' } : c))
    .filter((c) => c.state && (c.state !== 'live' || c.permalink)),
)
const held = computed(() => answer.value?.held || null)
const askManager = computed(
  () => Boolean(answer.value) && !answer.value.can_publish,
)
const sending = computed(() =>
  (answer.value?.channels || []).some((c) => c.state === 'sending'),
)

const picking = ref(false)
const picked = ref('')
const query = ref('')
const products = ref([])
const searching = ref(false)
let looked = 0

let asked = 0
let timer = null
let polls = 0
let gone = false

function take(state) {
  answer.value = state
  for (const c of state.channels)
    if (c.fix_text && !(c.channel in texts)) texts[c.channel] = c.caption
  clearTimeout(timer)
  if (!sending.value || gone) return
  // a photo is out in seconds; a video can take Instagram minutes
  timer = setTimeout(read, polls++ < 20 ? 3000 : 15000)
}

async function read() {
  const mine = ++asked
  const name = props.post.name
  const wasSending = sending.value
  try {
    const state = await call(`${API}state`, { name })
    if (gone || mine !== asked || name !== props.post.name) return
    problems.read = ''
    take(state)
    if (wasSending && !sending.value) settle(state)
  } catch (error) {
    if (gone || mine !== asked) return
    // a lost poll asks again; only a first read that fails has nothing to show
    if (answer.value) timer = setTimeout(read, 15000)
    else problems.read = errorText(error, __('No se pudo leer qué pasó.'))
  }
}

function settle(state) {
  emit('settled', {
    status: state.status,
    channelStates: state.channels,
    captions: { ...corrected },
  })
}

watch(
  () => [props.post.name, asks.value],
  ([name, on], before) => {
    if (name !== before?.[0]) {
      clearTimeout(timer)
      asked++
      answer.value = null
      picking.value = false
      for (const kept of [texts, corrected])
        for (const key of Object.keys(kept)) delete kept[key]
      if (props.state) take(props.state)
    }
    if (name && on && !answer.value) read()
  },
  { immediate: true, flush: 'post' },
)
// The page read again: its answer is newer, unless a tap of this panel is on its way.
watch(
  () => props.state,
  (state) =>
    state && !Object.keys(busy).length && !sending.value && take(state),
)
onBeforeUnmount(() => {
  gone = true
  clearTimeout(timer)
})

// The tap's answer is the post's state: a poll that left before it says less.
async function send(key, method, args, fallback) {
  if (busy[key]) return
  busy[key] = true
  problems[key] = ''
  polls = 0
  try {
    const state = await call(API + method, { name: props.post.name, ...args })
    asked++
    // taken: if it comes back, its field starts from the text that went
    delete texts[key]
    if (args.caption) corrected[key] = args.caption
    take(state)
    if (!sending.value) settle(state)
  } catch (error) {
    problems[key] = errorText(error, fallback)
  } finally {
    delete busy[key]
  }
}

function retry(c) {
  const args = { channel: c.channel }
  if (c.fix_text) args.caption = texts[c.channel]
  if (c.fix_crop) args.crops = JSON.stringify(cropsOf(c.channel))
  return send(c.channel, 'retry', args, __('No se pudo reintentar.'))
}

function publishAnyway() {
  return send('held', 'publish_anyway', {}, __('No se pudo publicar.'))
}

function openSettings() {
  emit('leave')
  activeSettingsPage.value = __('Social (redes)')
  showSettings.value = true
}

async function look() {
  const mine = ++looked
  searching.value = true
  try {
    const found = await call(`${API}products`, {
      name: props.post.name,
      query: query.value.trim(),
    })
    if (mine !== looked) return
    products.value = found || []
    if (!products.value.some((p) => p.item === picked.value)) picked.value = ''
  } catch (error) {
    if (mine === looked)
      problems.held = errorText(error, __('No se pudo buscar.'))
  } finally {
    if (mine === looked) searching.value = false
  }
}
watch(query, useDebounceFn(look, 250))

function openPicker() {
  problems.held = ''
  picked.value = ''
  picking.value = true
  look()
}

async function changeProduct() {
  if (busy.held || !picked.value) return
  busy.held = true
  problems.held = ''
  try {
    const out = await call(`${API}change_product`, {
      name: props.post.name,
      item: picked.value,
    })
    toast.success(
      out?.rewritten
        ? __('Producto cambiado. Revisa el texto y publícala.')
        : __('Producto cambiado. El texto es el de antes: corrígelo.'),
    )
    picking.value = false
    answer.value = null
    emit('replaced')
  } catch (error) {
    problems.held = errorText(error, __('No se pudo cambiar el producto.'))
  } finally {
    delete busy.held
  }
}
</script>
