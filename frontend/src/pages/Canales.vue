<template>
  <!-- Ventas › Canales: the networks the shop connects itself, one group each.
       A link from the owner's assistant (?conectar=tiktok) starts the connect;
       TikTok's answer comes back as ?tiktok=<result>. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-canales
  >
    <AppBar :title="__('Channels', null, CTX)" :loading="loading && !!page" />
    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <div class="mx-auto w-full max-w-3xl space-y-4 px-4 pt-2">
        <EmptyState
          v-if="guard"
          role="alert"
          state="error"
          :title="guard.title"
          :message="guard.detail"
          :action="guard.retry ? __('Retry', null, CTX) : ''"
          @action="load"
        />
        <EmptyState
          v-else-if="!page"
          role="status"
          state="loading"
          :title="__('Loading the channels…', null, CTX)"
        />
        <TikTokCard
          v-else
          :overview="page"
          :busy="busy"
          :problem="problem"
          @connect="connect"
          @disconnect="disconnect"
          @sync="syncNow"
          @enable="(on) => turn('switch', 'set_enabled', page, on)"
          @drafts="(on) => turn('drafts', 'set_drafts', page.drafts, on)"
        />
      </div>
    </div>
  </div>
</template>
<script setup>
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState } from '@/components/ui'
import TikTokCard from '@/components/canales/TikTokCard.vue'
import { problemOf } from '@/composables/useCompras'
import {
  CTX,
  connectResult,
  leaveFor,
  linkTarget,
  tiktokApi,
} from '@/composables/useCanales'

const route = useRoute()
const router = useRouter()
const page = ref(null)
const loading = ref(false)
const guard = ref(null)
const busy = ref('')
const problem = ref('')
const LINK_KEYS = ['tiktok', 'conectar', 'sucursal']

const said = (error) => problemOf(error).detail

// The link did its job: going back from TikTok shows the page, not the link again.
async function dropLinkKeys() {
  if (!LINK_KEYS.some((key) => key in route.query)) return
  await router.replace({
    query: Object.fromEntries(
      Object.entries(route.query).filter(([key]) => !LINK_KEYS.includes(key)),
    ),
  })
}

async function load() {
  loading.value = true
  guard.value = null
  try {
    page.value = await tiktokApi('overview')
  } catch (error) {
    const p = problemOf(error)
    const denied = p.kind === 'permission'
    guard.value = {
      title: denied
        ? __('You cannot see the channels', null, CTX)
        : __('The channels could not open', null, CTX),
      detail: p.detail,
      retry: !denied,
    }
  } finally {
    loading.value = false
  }
}

async function connect(target = {}) {
  if (busy.value) return
  busy.value = target.account || `shop:${target.shop || ''}`
  problem.value = ''
  try {
    const out = await tiktokApi('connect_shop', target)
    leaveFor(out.url)
  } catch (error) {
    problem.value = said(error)
    busy.value = ''
  }
}

async function disconnect(account) {
  if (busy.value) return
  busy.value = account
  try {
    await tiktokApi('disconnect', { account })
    toast.success(__('TikTok disconnected. What it brought stays.', null, CTX))
    await load()
  } catch (error) {
    toast.error(said(error))
  } finally {
    busy.value = ''
  }
}

async function syncNow(account) {
  if (busy.value) return
  busy.value = `sync:${account}`
  try {
    await tiktokApi('sync_now', { account })
    toast.success(__('On its way. The posts arrive in a minute.', null, CTX))
  } catch (error) {
    toast.error(said(error))
  } finally {
    busy.value = ''
  }
}

// A switch shows what was asked at the tap and goes back if the server refuses.
async function turn(which, method, holder, on) {
  if (busy.value || !holder) return
  busy.value = which
  const before = holder.enabled
  holder.enabled = on
  try {
    page.value = await tiktokApi(method, { enabled: on ? 1 : 0 })
  } catch (error) {
    holder.enabled = before
    toast.error(said(error))
  } finally {
    busy.value = ''
  }
}

onMounted(async () => {
  const result = connectResult(String(route.query.tiktok || ''))
  const asked = route.query.conectar === 'tiktok'
  const wanted = String(route.query.sucursal || '')
  await dropLinkKeys()
  await load()
  if (result?.ok) toast.success(result.text)
  else if (result) problem.value = result.text
  if (!asked || !page.value) return
  const target = linkTarget(page.value, wanted)
  if (target) await connect(target)
})
</script>
