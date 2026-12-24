<!--
  CommentCard — something a person wrote to the shop in public: a mention, a review or a
  comment on one of its posts. Who, where and what they wrote, and everything the shop can
  do with it: answer in public (nothing is sent by itself), set it aside, keep it as a
  sales inquiry, make a testimonial of a good review. Only what this person may do shows.
  Server: doco_marketing services/social/mentions, api/comments, api/social_today.
-->
<template>
  <article class="space-y-2.5" :data-comment="row.name">
    <div class="flex items-start gap-3">
      <span
        class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-ink-gray-8"
      >
        <NetworkIcon :channel="row.network" class="!size-5" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="break-words text-base font-semibold text-ink-gray-9">
          {{ author }}
        </p>
        <p class="text-sm text-ink-gray-7" :title="row.raised_at">
          {{ under }}
        </p>
      </div>
      <StatusChip
        v-if="showStatus && row.status !== 'Nuevo'"
        :label="row.status === 'Atendido' ? __('Atendida') : __('Descartada')"
        :tone="row.status === 'Atendido' ? 'success' : 'neutral'"
      />
    </div>

    <!-- where they wrote it: our post opens here, another's in its network -->
    <button
      v-if="row.post"
      type="button"
      class="state-layer block w-full rounded-5 bg-surface-gray-3 px-3 py-2 text-left"
      data-testid="comment-place"
      @click="emit('open-post', row.post.name)"
    >
      <span class="block text-sm text-ink-gray-7">{{
        __('En tu publicación')
      }}</span>
      <span class="line-clamp-2 break-words text-base text-ink-gray-9">{{
        postTitle(row.post)
      }}</span>
    </button>
    <a
      v-else-if="place"
      :href="place.href"
      target="_blank"
      rel="noopener"
      class="state-layer flex w-full items-center gap-2.5 rounded-5 bg-surface-gray-3 p-2"
      data-testid="comment-place"
    >
      <img
        v-if="place.image"
        :src="place.image"
        :alt="__('Vista previa de la publicación')"
        class="size-12 flex-none rounded-4 object-cover"
        loading="lazy"
      />
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm text-ink-gray-7">{{
          place.words
        }}</span>
        <span
          v-if="place.caption"
          class="line-clamp-2 break-words text-base text-ink-gray-9"
          >{{ place.caption }}</span
        >
      </span>
    </a>

    <p
      v-if="row.text"
      class="whitespace-pre-line break-words text-base text-ink-gray-9"
    >
      {{ row.text }}
    </p>
    <img
      v-if="row.media"
      :src="row.media"
      :alt="__('Vista previa de la historia')"
      class="max-h-56 rounded-5 object-cover"
      loading="lazy"
    />

    <div
      v-if="row.status === 'Atendido' && row.reply"
      class="rounded-5 bg-surface-gray-3 px-3 py-2 text-sm text-ink-gray-9"
    >
      <p class="text-ink-gray-7">
        {{ __('Respondida {0}', [relTime(row.replied_at)]) }}
      </p>
      <p class="whitespace-pre-line break-words">{{ row.reply }}</p>
    </div>

    <Field
      v-if="writing"
      ref="field"
      v-model="reply"
      type="textarea"
      :rows="3"
      :label="__('Respuesta pública')"
      data-testid="comment-reply"
    />
    <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="row.status === 'Nuevo' && mayAnswer">
        <Button
          size="lg"
          class="min-h-11"
          :label="writing ? __('Publicar respuesta') : __('Responder')"
          :loading="busy === 'send'"
          :disabled="writing && !reply.trim()"
          data-testid="comment-send"
          @click="writing ? send() : write(row.reply)"
        />
        <Button
          v-if="mention"
          size="lg"
          class="min-h-11"
          variant="ghost"
          icon-left="lucide-sparkles"
          :label="__('Sugerir respuesta')"
          :loading="busy === 'suggest'"
          data-testid="comment-suggest"
          @click="suggest"
        />
        <Button
          size="lg"
          class="min-h-11"
          variant="ghost"
          :label="__('Descartar')"
          :loading="busy === 'dismiss'"
          data-testid="comment-dismiss"
          @click="setStatus('Descartado')"
        />
      </template>
      <Button
        v-if="row.status === 'Descartado' && mayAnswer"
        size="lg"
        class="min-h-11"
        :label="__('Volver a nuevas')"
        :loading="busy === 'dismiss'"
        data-testid="comment-back"
        @click="setStatus('Nuevo')"
      />
      <template v-if="row.type === 'Reseña'">
        <Button
          v-if="row.testimonial"
          size="lg"
          class="min-h-11"
          variant="ghost"
          :label="__('Ver el testimonio')"
          data-testid="comment-testimonial-open"
          @click="emit('open-post', row.testimonial)"
        />
        <Button
          v-else-if="mayAnswer"
          size="lg"
          class="min-h-11"
          variant="ghost"
          :label="__('Crear testimonio')"
          :loading="busy === 'testimonial'"
          data-testid="comment-testimonial"
          @click="testimonial"
        />
      </template>
      <template v-if="mention">
        <RouterLink
          v-if="inquiry"
          :to="{ name: 'Inquiries', query: { name: inquiry } }"
          class="press inline-flex min-h-11 items-center rounded-full px-4 text-base font-medium text-ink-gray-8"
          >{{ __('Abrir la consulta') }}</RouterLink
        >
        <Button
          v-else
          size="lg"
          class="min-h-11"
          variant="ghost"
          :label="__('Guardar como consulta')"
          :loading="busy === 'capture'"
          data-testid="comment-capture"
          @click="capture"
        />
      </template>
      <a
        v-if="row.permalink"
        :href="row.permalink"
        target="_blank"
        rel="noopener"
        class="press inline-flex size-11 items-center justify-center rounded-full text-ink-gray-7"
        :aria-label="__('Ver en la red')"
        :title="__('Ver en la red')"
      >
        <span class="lucide-external-link size-5" aria-hidden="true" />
      </a>
    </div>
  </article>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { useRouter } from 'vue-router'
import { Button, Field, StatusChip } from '@/components/ui'
import NetworkIcon from '@/components/doco/social/NetworkIcon.vue'
import { postTitle } from '@/composables/socialCalendar'
import { TODAY } from '@/composables/socialToday'
import { sessionStore } from '@/stores/session'
import { errorText } from '@/utils/errorText'
import { inquiryError, requestGate } from '@/utils/inquiries'
import { tenantLocale } from '@/utils/tenantFormat'

const props = defineProps({
  /** A row of api.social_today.get_comments. */
  row: { type: Object, required: true },
  /** What this person may answer: { mention, comment }. */
  can: { type: Object, default: () => ({}) },
  branch: { type: String, default: '' },
  showStatus: { type: Boolean, default: false },
})
const emit = defineEmits(['done', 'open-post'])

const MENTIONS = 'doco_marketing.services.social.mentions.'
const COMMENTS = 'doco_marketing.api.comments.'
const mention = computed(() => props.row.kind === 'mention')
const mayAnswer = computed(() => Boolean(props.can[props.row.kind]))

const author = computed(() => {
  const name = props.row.author
  if (!name) return __('Alguien')
  // Instagram names an account, Facebook a person.
  return props.row.network === 'IG' && !name.startsWith('@') ? `@${name}` : name
})
const kindWords = computed(() => {
  if (!mention.value) return __('Comentó tu publicación')
  return (
    {
      Comentario: __('Te mencionó en un comentario'),
      Caption: __('Te mencionó en su publicación'),
      Historia: __('Te mencionó en su historia'),
      FB: __('Te etiquetó'),
      Reseña: __('Dejó una reseña'),
    }[props.row.type] || __('Te mencionó')
  )
})

const under = computed(() =>
  [
    kindWords.value,
    props.row.rating ? __('{0} de 5 estrellas', [props.row.rating]) : '',
    relTime(props.row.raised_at),
    props.branch,
  ]
    .filter(Boolean)
    .join(', '),
)

/** «hace 5 min», «hace 2 h», «hace 3 d», then the date. */
function relTime(when) {
  const at = new Date(String(when || '').replace(' ', 'T'))
  if (isNaN(at.getTime())) return ''
  const minutes = Math.floor((Date.now() - at.getTime()) / 60000)
  if (minutes < 1) return __('hace un momento')
  if (minutes < 60) return __('hace {0} min', [minutes])
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return __('hace {0} h', [hours])
  const days = Math.floor(hours / 24)
  if (days < 7) return __('hace {0} d', [days])
  return at.toLocaleDateString(tenantLocale(), {
    day: 'numeric',
    month: 'short',
  })
}

// ── the publication they wrote on ──
// Another's is read from the network once the card shows; a story brings its own picture
// and a review has none, and a read that fails leaves the card without it.
const preview = ref(null)
watch(
  () => props.row.name,
  async (name) => {
    preview.value = null
    const { kind, type, post, post_id } = props.row
    if (post || ['Historia', 'Reseña'].includes(type)) return
    if (kind === 'comment' && !post_id) return
    try {
      const found =
        kind === 'mention'
          ? await call(`${MENTIONS}get_media_preview`, { name })
          : await call(`${COMMENTS}get_post_preview`, { post_id })
      if (name === props.row.name) preview.value = found
    } catch {
      // the card says everything else
    }
  },
  { immediate: true },
)
const place = computed(() => {
  const { type, permalink } = props.row
  const found = preview.value
  const text = found?.caption || found?.message
  if (!found?.image && !text) return null
  const video = ['VIDEO', 'REELS'].includes(found.media_type)
  const words =
    type === 'FB'
      ? __('Publicación que te etiquetó')
      : video
        ? __('En el reel')
        : __('En la publicación')
  return {
    href: found.permalink || permalink || undefined,
    image: found.image,
    words: found.username ? `${words}, @${found.username}` : words,
    caption: text,
  }
})

// ── answering ──
const busy = ref('')
const problem = ref('')
const writing = ref(false)
const reply = ref('')
const field = ref(null)

async function run(what, task, fallback) {
  if (busy.value) return
  busy.value = what
  problem.value = ''
  try {
    await task()
  } catch (error) {
    problem.value = errorText(error, fallback)
  } finally {
    busy.value = ''
  }
}

async function write(text) {
  reply.value = text || ''
  writing.value = true
  await nextTick()
  field.value?.focus({ preventScroll: true })
}
const suggest = () =>
  run(
    'suggest',
    async () => {
      const out = await call(`${MENTIONS}draft_reply`, { name: props.row.name })
      await write(out?.suggested_reply)
    },
    __('No se pudo sugerir'),
  )
const send = () =>
  run(
    'send',
    async () => {
      const message = reply.value.trim()
      if (mention.value)
        await call(`${MENTIONS}send_reply`, { name: props.row.name, message })
      else
        await call(`${COMMENTS}reply_public`, {
          comment_name: props.row.name,
          message,
        })
      writing.value = false
      toast.success(__('Respuesta publicada'))
      emit('done', props.row)
    },
    __('No se pudo publicar la respuesta'),
  )
const setStatus = (status) =>
  run(
    'dismiss',
    async () => {
      const method = mention.value
        ? `${MENTIONS}set_status`
        : `${TODAY}set_comment_status`
      await call(method, { name: props.row.name, status })
      toast.success(
        status === 'Nuevo' ? __('Volvió a nuevas') : __('Descartada'),
      )
      emit('done', props.row)
    },
    __('No se pudo guardar'),
  )
const testimonial = () =>
  run(
    'testimonial',
    async () => {
      const made = await call(`${MENTIONS}create_testimonial`, {
        name: props.row.name,
      })
      toast.success(
        made?.existing
          ? __('Ya había un borrador de testimonio')
          : __('Borrador de testimonio creado'),
      )
      emit('done', props.row)
      if (made?.post) emit('open-post', made.post)
    },
    __('No se pudo crear el testimonio'),
  )

// ── a sales inquiry of it ──
// Its answer belongs to who asked: another person signed in meanwhile never sees it.
const session = sessionStore()
const router = useRouter()
const gate = requestGate(() => session.user)
const inquiry = ref('')
watch(
  () => session.user,
  () => {
    gate.invalidate()
    busy.value = ''
    inquiry.value = ''
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => gate.invalidate())

async function capture() {
  if (busy.value || !session.user) return
  const token = gate.begin()
  busy.value = 'capture'
  problem.value = ''
  try {
    const made = await call(
      'doco_marketing.services.social.referrals.capture_mention',
      { name: props.row.name },
    )
    if (!gate.current(token)) return
    if (!made?.name) throw new Error('Invalid inquiry response')
    inquiry.value = made.name
    await router.push({ name: 'Inquiries', query: { name: made.name } })
  } catch (error) {
    if (gate.current(token)) problem.value = __(inquiryError(error).message)
  } finally {
    if (gate.current(token)) busy.value = ''
  }
}
</script>
