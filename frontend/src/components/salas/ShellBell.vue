<template>
  <!-- The phone bar's end: the rooms door (while a room has something new)
       beside the Avisos bell. The kit's AppBar shows this as its bell (uiHost.js). -->
  <div class="flex flex-none items-center">
    <SalasDoor v-if="on" />
    <AvisosBell v-bind="$attrs" />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  onMounted,
} from 'vue'
import { useRoute } from 'vue-router'
import AvisosBell from '@/components/avisos/AvisosBell.vue'
import { salas, salasOn, startSalasLive } from '@/salas/live'

defineOptions({ inheritAttrs: false })
const SalasDoor = defineAsyncComponent(() => import('./SalasDoor.vue'))
const route = useRoute()
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
// The count arrives after the first page; the door appears with it.
onMounted(() => startSalasLive(socket))
// On the phone bar the rooms door shows only while a room has something new
// (the list is always in Más); inside the rooms it would lead where the
// person already is.
const on = computed(
  () =>
    salasOn() &&
    salas.rooms > 0 &&
    !String(route?.path || '').startsWith('/salas'),
)
</script>
