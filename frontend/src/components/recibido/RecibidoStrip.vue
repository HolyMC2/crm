<!-- What «Compartir» left on this phone, offered again on every page: a
     publication with something written and not saved, a share with no place yet
     (it came with no signal, or the person turned back), and a clip on its way.
     One line, the one that needs the person first. The shell mounts it only
     where something was ever shared. -->
<template>
  <div
    v-if="line"
    class="flex w-full flex-none items-center bg-surface-gray-2 text-ink-gray-8"
    data-recibido-aviso
  >
    <button
      type="button"
      class="state-layer flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pl-4 pr-2 text-left text-sm font-medium"
      @click="router.push(line.to)"
    >
      <span class="size-4 flex-none" :class="line.icon" aria-hidden="true" />
      <span class="min-w-0 flex-1" role="status">{{ line.words }}</span>
      <span class="lucide-chevron-right size-4 flex-none" aria-hidden="true" />
    </button>
    <button
      v-if="line.hide"
      type="button"
      class="press flex size-11 flex-none items-center justify-center rounded-full"
      :aria-label="__('Not now', null, 'Recibido')"
      :title="__('Not now', null, 'Recibido')"
      data-recibido-aviso-cerrar
      @click="hidden.push(...line.hide)"
    >
      <span class="lucide-x size-4" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDebounceFn, useDocumentVisibility } from '@vueuse/core'
import { sessionUser } from '@/composables/liveList'
import { writingOn } from '@/composables/postWriting'
import { changes, mine, posts, sweep } from '@/utils/recibido'
import { signalBack } from '@/utils/signal'

const route = useRoute()
const router = useRouter()
const user = sessionUser()

const waiting = shallowRef([])
const going = shallowRef([])
// Closed with «Ahora no», until Muelle opens again.
const hidden = ref([])
// components/recibido/clip.js, once a clip needs it.
const clips = shallowRef(null)

async function look() {
  try {
    waiting.value = await mine(user)
    going.value = await posts(user)
  } catch {
    return
  }
  const sending = going.value.filter((share) => share.clip)
  if (!sending.length) return
  clips.value ||= await import('./clip')
  for (const share of sending) goOn(share)
}

async function goOn(share) {
  try {
    await clips.value.resumeClip(share)
  } catch {
    await signalBack()
    clips.value.resumeClip(share).catch(() => {})
  }
}

const toPost = ({ post }) => ({ name: 'Social', query: { post: post.name } })
function onItsWay({ percent, signal }) {
  if (signal === 'sending')
    return {
      icon: 'lucide-video',
      words: __('Uploading the video, {0} %', [percent], 'Recibido'),
    }
  return signal === 'waiting'
    ? {
        icon: 'lucide-wifi-off',
        words: __('The video waits for the signal', null, 'Recibido'),
      }
    : {
        icon: 'lucide-triangle-alert',
        words: __('The video stopped: open it to go on', null, 'Recibido'),
      }
}
const line = computed(() => {
  const here = route.name === 'Recibido'
  const shown = (share) => !here && !hidden.value.includes(share.id)
  const unsaved = going.value.find(
    (share) =>
      share.kept && share.post.name !== writingOn.value && shown(share),
  )
  if (unsaved)
    return {
      icon: 'lucide-pencil',
      words: __('«{0}» was left unsaved', [unsaved.post.title], 'Recibido'),
      to: toPost(unsaved),
      hide: [unsaved.id],
    }
  const left = waiting.value.filter(shown)
  if (left.length)
    return {
      icon: 'lucide-inbox',
      words:
        left.length === 1
          ? __('What you shared is waiting for a place', null, 'Recibido')
          : __(
              '{0} things you shared are waiting for a place',
              [left.length],
              'Recibido',
            ),
      to: { name: 'Recibido' },
      hide: left.map(({ id }) => id),
    }
  for (const share of going.value) {
    const way = share.clip && clips.value?.clipOnItsWay(share.clip)
    if (way) return { ...onItsWay(way), to: toPost(share) }
  }
  return null
})

const again = useDebounceFn(look, 400)
const visible = useDocumentVisibility()
watch([changes, () => route.name], again)
watch(visible, (state) => state === 'visible' && again())
onMounted(async () => {
  await sweep().catch(() => {})
  look()
})
</script>
