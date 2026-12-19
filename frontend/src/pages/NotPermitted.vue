<template>
  <SessionEnded
    v-if="sessionEnded"
    :back="String(route.query.intended || '/')"
  />
  <RefusalPane
    v-else
    :module="module"
    :state="(failed && !asksAccess) || bootFailed ? 'error' : 'denied'"
    :reason="failed?.reason_text || (bootFailed ? shellError : '')"
    :detail="failed?.detail || ''"
    :asks-access="asksAccess"
    :retry="!failed || failed.retry ? retry : null"
    :landing="landing"
  />
</template>
<script setup>
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  firstModuleRoute,
  hostedModules,
  loadShell,
  shellBoot,
  shellError,
} from '@/composables/muelleShell'
import {
  recoveryModule,
  recoveryReady,
  safeIntendedRoute,
} from '@/utils/shellRoutes'
import { sessionEnded } from '@/utils/sessionGuard'
import SessionEnded from '@/components/shell/SessionEnded.vue'
import RefusalPane from '@/components/shell/RefusalPane.vue'
const route = useRoute(),
  router = useRouter()
const module = computed(() => recoveryModule(route.query.intended))
// The module's builder failed on the server: the reason is the server's, and
// asking for access only makes sense when it says it was a permission.
const failed = computed(() => {
  const entry = shellBoot.value?.modules?.[module.value]
  return entry?.state === 'unavailable' ? entry : null
})
const asksAccess = computed(
  () => !failed.value || failed.value.reason_code === 'permission',
)
// No boot came at all (a deploy, the network): the module did not open, which
// is not a denial; the shell's own blocked pane says the same.
const bootFailed = computed(() => !shellBoot.value && Boolean(shellError.value))
// The module asked for, when the shell already opens it to this worker: a
// page gate refused what the shell allows (the server answers an
// Inmobiliaria address with the Ventas check), so the way on is the screen
// they asked for, else that module's home. Never for Ventas, whose refusal
// the router itself decides.
const reopen = computed(() => {
  if (module.value === 'ventas') return null
  if (!recoveryReady(module.value, shellBoot.value)) return null
  const home = hostedModules.find((m) => m.key === module.value)
  if (!home) return null
  const to = safeIntendedRoute(
    '/crm' + (route.query.intended || '/'),
    '/crm' + home.to,
  )
  return { key: home.key, label: home.label, to: to.slice(4) || home.to }
})
// Where this worker can keep working now: the module they asked for when it
// is open to them, else another module they do have.
const landing = computed(
  () => reopen.value || firstModuleRoute(shellBoot.value, module.value),
)
// True once the access arrived (the worker goes on); false leaves the pane
// saying what is still missing.
async function retry() {
  const data = await loadShell({ refresh: true })
  if (!recoveryReady(module.value, data)) return false
  router.replace(
    safeIntendedRoute(
      '/crm' + (route.query.intended || '/'),
      '/crm' + (firstModuleRoute(data)?.to || '/'),
    ).slice(4) || '/',
  )
  return true
}
onMounted(async () => {
  // A boot that already failed is not asked again on mount: inside the shell
  // that would hide this page behind «Opening Muelle…» and mount it again, in
  // a loop. «Reintentar» asks.
  if (!shellError.value) await loadShell().catch(() => null)
  // The boot opens what the worker asked for: go on, no detour. Not after the
  // session ended: the saved boot still lists the module, but only signing in
  // opens it again.
  if (reopen.value && !sessionEnded.value) router.replace(reopen.value.to)
})
</script>
