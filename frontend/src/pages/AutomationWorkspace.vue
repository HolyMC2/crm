<template>
  <!-- The router opens the workspace itself (router.js, /automations). This
       page is only the guard: why it can't open, and the way on. -->
  <main class="flex min-w-0 flex-1 flex-col">
    <EmptyState
      v-if="error"
      :state="denied ? 'denied' : 'error'"
      :message="error"
      :action="denied ? __('Go back') : __('Retry')"
      @action="denied ? goBack() : load()"
    />
    <EmptyState
      v-else-if="context"
      :title="__('Sales automations')"
      :message="
        context.reason === 'not_installed'
          ? __(
              'The automation workspace is not installed on this site. You can continue managing sales and next steps in CRM.',
            )
          : __(
              'Automations are still being set up on this system. Ask your administrator or support to finish the setup.',
            )
      "
      :action="__('Go back')"
      @action="goBack"
    />
    <EmptyState v-else state="loading" />
  </main>
</template>
<script setup>
import { errorText } from '@/utils/errorText'
import {
  takeWorkspaceRead,
  workspaceContext,
} from '@/utils/automationWorkspace'
import { refused } from '@/composables/muelleShell'
import { EmptyState } from '@/components/ui'
import { onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
const route = useRoute()
const router = useRouter()
const context = ref(null),
  error = ref(''),
  denied = ref(false)
let epoch = 0
// Where the workspace's «Volver» returns: the router's choice, kept for Retry.
let returnTo
async function load() {
  const stamp = ++epoch
  error.value = ''
  denied.value = false
  context.value = null
  const read = takeWorkspaceRead(route.fullPath)
  if (read) returnTo = read.returnTo
  try {
    if (read?.error) throw read.error
    const result =
      read?.context || (await workspaceContext(route.query, returnTo))
    if (stamp !== epoch) return
    // A retry or a later read found it: open it.
    if (result.available) return window.location.replace(result.workspace_url)
    context.value = result
  } catch (e) {
    if (stamp !== epoch) return
    denied.value = refused(e)
    error.value = errorText(
      e,
      __('The automation service is unavailable. Try again.'),
    )
  }
}
function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace({ name: 'Ventas' })
}
watch(() => route.fullPath, load, { immediate: true })
onUnmounted(() => {
  epoch++
})
</script>
