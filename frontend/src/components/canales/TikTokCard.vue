<template>
  <!-- TikTok on Ventas › Canales: the site's switch, each account with what its
       sync brought, and the branches left to connect. A connect leaves for
       TikTok's consent page and comes back to this screen. -->
  <ListGroup data-canal="tiktok">
    <div class="flex min-h-14 items-center gap-3 px-4 py-2">
      <TikTokIcon class="size-5 flex-none text-ink-gray-8" aria-hidden="true" />
      <Switch
        v-if="showSwitch"
        class="min-w-0 flex-1"
        label="TikTok"
        :model-value="overview.enabled"
        :disabled="busy === 'switch'"
        data-testid="tiktok-switch"
        @update:model-value="(on) => emit('enable', on)"
      />
      <h2 v-else class="flex-1 text-base font-medium text-ink-gray-9">
        TikTok
      </h2>
    </div>

    <div v-if="showDrafts" class="flex min-h-14 items-center px-4 py-2">
      <Switch
        class="min-w-0 flex-1"
        :label="__('Send posts to TikTok drafts', null, CTX)"
        :model-value="overview.drafts.enabled"
        :disabled="busy === 'drafts'"
        data-testid="tiktok-drafts"
        @update:model-value="(on) => emit('drafts', on)"
      />
    </div>

    <div
      v-if="!overview.available"
      class="flex flex-col items-start gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3"
      data-testid="tiktok-unavailable"
    >
      <p class="min-w-0 flex-1 text-sm text-ink-gray-8">
        {{
          __(
            'TikTok is not available on your site yet. Muelle support turns it on.',
            null,
            CTX,
          )
        }}
      </p>
      <Button
        class="min-h-11 sm:min-h-0"
        icon-left="lucide-copy"
        :label="__('Copy message for support', null, CTX)"
        data-testid="tiktok-support"
        @click="copySupport"
      />
    </div>
    <p
      v-if="problem"
      class="flex gap-2 px-4 py-3 text-sm text-ink-gray-9"
      role="alert"
      data-testid="tiktok-problem"
    >
      <span
        class="lucide-triangle-alert mt-0.5 size-4 flex-none"
        aria-hidden="true"
      />
      {{ problem }}
    </p>
    <p
      v-if="!overview.can_manage"
      class="px-4 py-3 text-sm text-ink-gray-7"
      data-testid="tiktok-readonly"
    >
      {{ __('Only a marketing manager connects TikTok.', null, CTX) }}
    </p>

    <div
      v-for="row in overview.accounts"
      :key="row.name"
      class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2"
      :data-cuenta="row.name"
    >
      <div class="min-w-0 flex-1 basis-48">
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            class="min-w-0 text-base font-medium text-ink-gray-9 [overflow-wrap:anywhere]"
            >{{ accountTitle(row) }}</span
          >
          <StatusChip v-bind="stateChip(row)" />
        </p>
        <p v-if="shopLine(row)" class="truncate text-sm text-ink-gray-7">
          {{ shopLine(row) }}
        </p>
        <p
          v-if="syncLine(row)"
          class="text-sm text-ink-gray-7"
          data-testid="tiktok-sync"
        >
          {{ syncLine(row) }}
        </p>
        <p
          v-if="needsDrafts(overview, row)"
          class="text-sm text-ink-gray-8"
          data-testid="tiktok-needs-drafts"
        >
          {{ __('Permission to leave drafts is missing.', null, CTX) }}
        </p>
      </div>
      <div class="ml-auto flex flex-none items-center">
        <Button
          v-if="row.profile_link"
          variant="ghost"
          size="lg"
          icon="lucide-external-link"
          :href="row.profile_link"
          target="_blank"
          rel="noopener"
          :aria-label="__('Ver en TikTok')"
          :tooltip="__('Ver en TikTok')"
        />
        <template v-if="overview.can_manage && overview.available">
          <Button
            v-if="needsConnect(row)"
            class="min-h-11 sm:min-h-0"
            :variant="primary === row.name ? 'solid' : 'subtle'"
            :label="connectLabel(row)"
            :loading="busy === row.name"
            :data-testid="`tiktok-connect-${row.name}`"
            @click="emit('connect', { account: row.name })"
          />
          <template v-else>
            <Button
              v-if="needsDrafts(overview, row)"
              class="min-h-11 sm:min-h-0"
              :label="__('Give permission', null, CTX)"
              :loading="busy === row.name"
              :data-testid="`tiktok-permit-${row.name}`"
              @click="emit('connect', { account: row.name })"
            />
            <Button
              variant="ghost"
              size="lg"
              icon="lucide-refresh-cw"
              :loading="busy === `sync:${row.name}`"
              :aria-label="__('Bring posts now', null, CTX)"
              :tooltip="__('Bring posts now', null, CTX)"
              :data-testid="`tiktok-sync-${row.name}`"
              @click="emit('sync', row.name)"
            />
            <Button
              v-if="confirming === row.name"
              class="min-h-11 sm:min-h-0"
              theme="red"
              :label="__('Disconnect', null, CTX)"
              :loading="busy === row.name"
              :data-testid="`tiktok-disconnect-yes-${row.name}`"
              @click="disconnect(row.name)"
            />
            <Button
              v-else
              variant="ghost"
              size="lg"
              icon="lucide-unlink"
              :aria-label="__('Disconnect', null, CTX)"
              :tooltip="__('Disconnect', null, CTX)"
              :data-testid="`tiktok-disconnect-${row.name}`"
              @click="confirming = row.name"
            />
          </template>
        </template>
      </div>
    </div>

    <template v-if="overview.can_manage && overview.available">
      <div
        v-for="shop in openRows"
        :key="shop.name || 'first'"
        class="flex min-h-14 items-center gap-3 px-4 py-2"
        :data-sucursal="shop.name"
      >
        <p class="min-w-0 flex-1 truncate text-base text-ink-gray-9">
          {{ shop.label }}
        </p>
        <Button
          class="min-h-11 sm:min-h-0"
          :variant="primary === `shop:${shop.name}` ? 'solid' : 'subtle'"
          :label="__('Connect', null, CTX)"
          :loading="busy === `shop:${shop.name}`"
          :data-testid="`tiktok-connect-shop-${shop.name}`"
          @click="emit('connect', shop.name ? { shop: shop.name } : {})"
        />
      </div>
    </template>
  </ListGroup>
</template>
<script setup>
import { computed, ref } from 'vue'
import { toast } from 'frappe-ui'
import { Button, ListGroup, StatusChip, Switch } from '@/components/ui'
import TikTokIcon from '@/components/Icons/TikTokIcon.vue'
import { copyText } from '@/documentos/tools'
import {
  CTX,
  accountTitle,
  connectLabel,
  needsConnect,
  needsDrafts,
  shopLine,
  stateChip,
  supportRequest,
  syncLine,
} from '@/composables/useCanales'

const props = defineProps({
  overview: { type: Object, required: true },
  /** What is in flight: 'switch', 'drafts', an account, `sync:<account>` or `shop:<branch>`. */
  busy: { type: String, default: '' },
  /** Why the last connect did not finish, in the person's words. */
  problem: { type: String, default: '' },
})
const emit = defineEmits(['connect', 'disconnect', 'sync', 'enable', 'drafts'])

const confirming = ref('')

const showSwitch = computed(
  () =>
    props.overview.can_manage &&
    props.overview.available &&
    props.overview.accounts.length > 0,
)
// Only where TikTok approved it for Muelle's app, and once there is an account to receive them.
const showDrafts = computed(
  () =>
    showSwitch.value &&
    props.overview.enabled &&
    Boolean(props.overview.drafts?.available),
)
// A site with no account and no branch still connects: the server names the branch.
const openRows = computed(() => {
  const shops = props.overview.shops || []
  if (shops.length || props.overview.accounts.length) return shops
  return [{ name: '', label: __('Your TikTok account', null, CTX) }]
})
// The screen's one filled button: the first thing to connect while nothing is.
const primary = computed(() => {
  if (props.overview.accounts.some((row) => !needsConnect(row))) return ''
  const account = props.overview.accounts.find(needsConnect)
  if (account) return account.name
  const shop = openRows.value[0]
  return shop ? `shop:${shop.name}` : ''
})

function disconnect(name) {
  confirming.value = ''
  emit('disconnect', name)
}

async function copySupport() {
  if (await copyText(supportRequest()))
    toast.success(__('Message copied', null, CTX))
}
</script>
