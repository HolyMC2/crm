<!--
  LibraryPanel — «Biblioteca» of Redes: the posts that worked and can go out again. Using
  one again writes a new draft with its pictures, never the same post, and it waits for
  approval like any other; it opens at once. One used lately rests until its date.
  Server: doco_marketing api/social_evergreen.
-->
<template>
  <div class="pb-6 pt-2" data-testid="library">
    <EmptyState
      v-if="problem"
      state="error"
      :title="problem"
      :action="__('Volver a intentar')"
      @action="load"
    />
    <EmptyState v-else-if="!posts" state="loading" />
    <EmptyState
      v-else-if="!rows.length"
      :title="__('Todavía no guardas ninguna')"
      :message="
        __(
          'Abre una publicación que haya funcionado y toca «Añadir a biblioteca».',
        )
      "
      :action="__('Ver las publicadas')"
      @action="emit('see-published')"
    />
    <ul v-else class="flex max-w-3xl flex-col gap-0.5 px-4">
      <li
        v-for="row in rows"
        :key="row.name"
        class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-5 bg-surface-gray-1 px-4 py-2.5"
        :data-library="row.name"
      >
        <button
          type="button"
          class="state-layer -mx-2 min-w-52 flex-1 rounded-5 px-2 py-1 text-left"
          @click="emit('open-post', row.name)"
        >
          <span
            class="line-clamp-2 break-words text-base font-medium text-ink-gray-9"
            >{{ postTitle(row) }}</span
          >
          <span class="block text-sm text-ink-gray-7">{{ under(row) }}</span>
        </button>
        <StatusChip
          v-if="!ready(row)"
          tone="warning"
          :label="__('Descansa hasta el {0}', [day(row.next_eligible)])"
        />
        <div v-if="manager" class="flex items-center gap-1">
          <Button
            v-if="ready(row) && isOut(row)"
            size="lg"
            class="min-h-11"
            :label="__('Volver a usarla')"
            :loading="busy === row.name"
            data-testid="library-use"
            @click="use(row)"
          />
          <button
            type="button"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-40"
            :disabled="busy === row.name"
            :aria-label="__('Quitar «{0}» de la biblioteca', [postTitle(row)])"
            :title="__('Quitar de la biblioteca')"
            data-testid="library-remove"
            @click="askRemove(row)"
          >
            <span class="lucide-trash-2 size-5" aria-hidden="true" />
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { Button, EmptyState, StatusChip } from '@/components/ui'
import { postState, postTitle } from '@/composables/socialCalendar'
import { confirmDialog } from '@/utils/dialogs'
import { errorText } from '@/utils/errorText'
import { tenantLocale } from '@/utils/tenantFormat'

const props = defineProps({
  shop: { type: String, default: '' },
  shopLabel: { type: Function, default: null },
  /** Only a manager of Redes uses one again or takes it out. */
  manager: { type: Boolean, default: false },
})
const emit = defineEmits(['changed', 'open-post', 'see-published'])

const API = 'doco_marketing.api.social_evergreen.'
const posts = ref(null)
const problem = ref('')
const busy = ref('')
let asked = 0

async function load() {
  const mine = ++asked
  problem.value = ''
  try {
    const answer = await call(`${API}get_evergreen_pool`, {
      shop: props.shop || undefined,
    })
    if (mine === asked) posts.value = answer || []
  } catch (error) {
    if (mine === asked)
      problem.value = errorText(error, __('No se pudo leer la biblioteca.'))
  }
}
watch(() => props.shop, load, { immediate: true })

const dateOf = (when) => new Date(String(when || '').replace(' ', 'T'))
const day = (when) =>
  dateOf(when).toLocaleDateString(tenantLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
// It rests a while after each use, and only one that already went out is used again.
const ready = (row) =>
  !row.next_eligible || dateOf(row.next_eligible) <= new Date()
const isOut = (row) => ['Published', 'Partially Published'].includes(row.status)
const rows = computed(() =>
  [...(posts.value || [])].sort((a, b) => Number(ready(b)) - Number(ready(a))),
)
function under(row) {
  const times = Number(row.times_recycled) || 0
  const used = !times
    ? __('nunca repetida')
    : times === 1
      ? __('repetida 1 vez, el {0}', [day(row.last_recycled_at)])
      : __('repetida {0} veces, la última el {1}', [
          times,
          day(row.last_recycled_at),
        ])
  return [
    row.post_kind,
    row.status === 'Published' ? '' : postState(row).label,
    props.shopLabel?.(row.shop),
    used,
  ]
    .filter(Boolean)
    .join(', ')
}

async function use(row) {
  if (busy.value) return
  busy.value = row.name
  try {
    const made = await call(`${API}recycle_now`, { name: row.name })
    toast.success(__('Borrador creado, espera aprobación'))
    emit('changed')
    load()
    if (made?.post) emit('open-post', made.post)
  } catch (error) {
    toast.error(errorText(error, __('No se pudo volver a usar')))
  } finally {
    busy.value = ''
  }
}

function askRemove(row) {
  confirmDialog({
    title: __('Quitar de la biblioteca'),
    message: __('«{0}» ya no se repetirá sola. La publicación no se borra.', [
      postTitle(row),
    ]),
    confirmLabel: __('Quitar'),
    theme: 'red',
    onConfirm: async () => {
      busy.value = row.name
      try {
        await call(`${API}set_evergreen`, { name: row.name, on: 0 })
        toast.success(__('Quitada de la biblioteca'))
        emit('changed')
        load()
      } catch (error) {
        toast.error(errorText(error, __('No se pudo quitar')))
      } finally {
        busy.value = ''
      }
    },
  })
}
</script>
