<!--
  PostResultSheet — one post's numbers: each network apart, who wrote, and how its
  sales were told. A post that went out without the WhatsApp link says why it cannot tell.
-->
<template>
  <BottomSheet
    :open="open"
    :title="post.title || __('Publicación sin título')"
    :subtitle="
      [dayWords(post.when, LONG), post.shop_name].filter(Boolean).join(', ')
    "
    @update:open="(on) => $emit('update:open', on)"
  >
    <div class="space-y-4" data-testid="post-result">
      <section
        v-for="c in post.channels"
        :key="c.channel"
        class="rounded-6 bg-surface-gray-2 px-4 py-3"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="text-base-medium text-ink-gray-9">
            {{ channelWords(c.channel) }}
          </p>
          <a
            v-if="c.permalink"
            :href="c.permalink"
            target="_blank"
            rel="noopener"
            class="press -my-2 -mr-2 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="chLabel(c.channel)"
            :title="chLabel(c.channel)"
          >
            <span class="lucide-external-link size-5" aria-hidden="true" />
          </a>
        </div>
        <dl class="mt-1 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
          <div v-for="n in NUMBERS" :key="n.key">
            <dt class="text-sm text-[var(--muelle-on-surface-variant)]">
              {{ n.label() }}
            </dt>
            <dd class="num text-xl font-semibold text-ink-gray-9">
              {{ countText(c[n.key]) }}
            </dd>
          </div>
        </dl>
      </section>

      <p
        v-if="post.wrote === null"
        class="text-base text-ink-gray-7"
        data-testid="post-result-unknown"
      >
        {{
          __(
            'No salió con el enlace de WhatsApp de Muelle, así que no se sabe quién escribió ni quién compró por ella.',
          )
        }}
      </p>
      <dl v-else class="divide-y divide-outline-gray-1 text-base">
        <div
          v-for="row in told"
          :key="row.key"
          class="flex items-baseline justify-between gap-4 py-2.5"
          :data-testid="`post-result-${row.key}`"
        >
          <dt :class="row.part ? 'pl-4 text-ink-gray-6' : 'text-ink-gray-8'">
            {{ row.label }}
          </dt>
          <dd
            class="num flex-none"
            :class="
              row.part ? 'text-ink-gray-7' : 'font-semibold text-ink-gray-9'
            "
          >
            {{ row.value }}
          </dd>
        </div>
      </dl>
    </div>
  </BottomSheet>
</template>

<script setup>
import { computed } from 'vue'
import { BottomSheet } from '@/components/ui'
import { chLabel, channelFamily } from '@/composables/socialCalendar'
import { countText, dayWords, soldText } from '@/composables/socialResults'

const props = defineProps({
  open: { type: Boolean, default: false },
  post: { type: Object, required: true },
  money: { type: Boolean, default: false },
})
defineEmits(['update:open'])

const LONG = { weekday: 'long', day: 'numeric', month: 'long' }
const NUMBERS = [
  { key: 'reach', label: () => __('Alcance') },
  { key: 'impressions', label: () => __('Vistas') },
  { key: 'engagement', label: () => __('Interacciones') },
  { key: 'link_clicks', label: () => __('Clics') },
]

/** «IG Story» → «Instagram, historia». */
function channelWords(channel) {
  const name = channelFamily(channel)?.label || channel
  const kind = { Story: __('historia'), Reel: __('reel') }[
    String(channel).split(' ')[1]
  ]
  return kind ? `${name}, ${kind}` : name
}

const told = computed(() => {
  const p = props.post
  return [
    {
      key: 'wrote',
      label: __('Escribieron por WhatsApp'),
      value: countText(p.wrote),
    },
    { key: 'sales', label: __('Ventas'), value: countText(p.sales) },
    ...(p.by_deal
      ? [
          {
            key: 'by_deal',
            part: true,
            label: __('Con el trato de esa conversación'),
            value: countText(p.by_deal),
          },
        ]
      : []),
    ...(p.by_customer
      ? [
          {
            key: 'by_customer',
            part: true,
            label: __('Del mismo cliente, sin ese trato'),
            value: countText(p.by_customer),
          },
        ]
      : []),
    ...(props.money
      ? [{ key: 'sold', label: __('Vendido'), value: soldText(p) }]
      : []),
    ...(p.unseen
      ? [
          {
            key: 'unseen',
            part: true,
            label: __('Ventas que tu cuenta no puede abrir'),
            value: countText(p.unseen),
          },
        ]
      : []),
  ]
})
</script>
