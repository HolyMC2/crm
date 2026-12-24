<!--
  PostPreview — the post as each chosen network will show it on a phone, one at a time, and
  the shop's Instagram profile with the post in its place. Pictures of the result: nothing is
  edited here. What each network takes, crops and cuts lives in networks.js.
-->
<template>
  <section v-if="views.length" data-testid="post-preview">
    <ChipGroup
      v-model="view"
      :label="__('Así se verá')"
      :options="views"
      :allow-empty="false"
      testid="preview"
    />
    <p
      v-for="why in problems"
      :key="why"
      role="status"
      class="mb-2 text-[0.8125rem] text-ink-red-7"
      data-testid="preview-problem"
    >
      {{ why }}
    </p>
    <div class="mt-1" :class="view !== PROFILE && 'mx-auto max-w-sm'">
      <ProfileGrid v-if="view === PROFILE" :form="form" />
      <FbPostCard
        v-else-if="view === 'FB Feed'"
        :page-name="name"
        :message="text.text"
        :cut="text.cut"
        :images="post.media.map((m) => m.media_file)"
        :time-label="timeLabel"
        :link="link"
        :permalink="permalink"
        show-actions
      />
      <IgFeedCard
        v-else-if="view === 'IG Feed'"
        :name="name"
        :text="text"
        :media="post.media"
        :ratio="feedRatio(ratio)"
        :time-label="timeLabel"
        @ratio="ratios[first] = $event"
      />
      <PhoneStage
        v-else
        :channel="view"
        :name="name"
        :text="text"
        :row="
          post.media[0] || { media_type: view.endsWith('Story') ? '' : 'Video' }
        "
        :song="form.music_track_name || ''"
      />
    </div>
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import { ChipGroup } from '@/components/ui'
import FbPostCard from '@/components/doco/social/FbPostCard.vue'
import { tenantLocale } from '@/utils/tenantFormat'
import IgFeedCard from './IgFeedCard.vue'
import PhoneStage from './PhoneStage.vue'
import {
  NETWORKS,
  PROFILE_CHANNELS,
  feedRatio,
  outgoing,
  refusals,
  shownText,
  siteOf,
} from './networks'

const ProfileGrid = defineAsyncComponent(() => import('./ProfileGrid.vue'))
const PROFILE = 'perfil'

const props = defineProps({
  /** The composer's form. */
  form: { type: Object, required: true },
  /** The branch's name: the site keeps no name of the account. */
  name: { type: String, required: true },
  /** The live post, when it is out. */
  permalink: { type: String, default: '' },
})

const views = computed(() => {
  const chosen = props.form.channels || []
  const out = NETWORKS.filter((n) => chosen.includes(n.channel)).map((n) => ({
    value: n.channel,
    label: n.label(),
  }))
  if (PROFILE_CHANNELS.some((c) => chosen.includes(c)))
    out.push({ value: PROFILE, label: __('Perfil') })
  return out
})
const picked = ref('')
const view = computed({
  get: () =>
    views.value.some((v) => v.value === picked.value)
      ? picked.value
      : views.value[0]?.value,
  set: (value) => (picked.value = value),
})

const post = computed(() => outgoing(view.value, props.form))
const text = computed(() => shownText(view.value, post.value.text))
// Each picture's own shape, by file: the browser knows it once it loads.
const ratios = reactive({})
const first = computed(() => post.value.media[0]?.media_file || '')
const ratio = computed(() => ratios[first.value])
const problems = computed(() =>
  view.value === PROFILE ? [] : refusals(view.value, post.value, ratio.value),
)

// Facebook draws a card for a link only when the post has no photo.
const link = computed(() => {
  const { cta_type: kind, cta_link: href } = props.form
  if (!href || kind === 'None' || post.value.media.length) return ''
  return siteOf(href)
})

const timeLabel = computed(() => {
  const { status, scheduled_time: when } = props.form
  if (status === 'Published') return __('Publicado')
  if (!when) return __('Borrador')
  const date = new Date(when)
  return isNaN(date)
    ? String(when)
    : date.toLocaleString(tenantLocale(), {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      })
})
</script>
