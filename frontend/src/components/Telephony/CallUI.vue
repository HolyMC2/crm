<template>
  <template v-if="mediaReady">
    <component
      :is="softphones[medium.key]"
      v-for="medium in enabledMedia"
      :key="medium.key"
      :ref="(instance) => (running[medium.key] = instance)"
    />
  </template>
  <Dialog
    v-model:open="show"
    :title="__('Make Call')"
    :actions="[
      {
        label: __('Call using {0}', [callMedium]),
        variant: 'solid',
        onClick: makeCallUsing,
      },
    ]"
  >
    <template #default>
      <div class="flex flex-col gap-4">
        <FormControl
          v-model="mobileNumber"
          type="text"
          :label="__('Mobile Number')"
        />
        <FormControl
          v-model="callMedium"
          type="select"
          :label="__('Calling Medium')"
          :options="enabledMedia.map((m) => m.medium)"
        />
        <div class="flex flex-col gap-1">
          <FormControl
            v-model="isDefaultMedium"
            type="checkbox"
            :label="__('Make {0} as default calling medium', [callMedium])"
          />

          <div v-if="isDefaultMedium" class="text-sm text-ink-gray-4">
            {{
              __('You can change the default calling medium from the settings')
            }}
          </div>
        </div>
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import {
  defaultCallingMedium,
  receivesCalls,
  useTelephony,
} from '@/composables/telephony'
import { globalStore } from '@/stores/global'
import { callingMedia } from '@/telephony/media'
import { FormControl, call, toast } from 'frappe-ui'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  shallowReactive,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import { afterFirstRoute, constrainedLine } from '@/utils/prefetch'

// Each calling medium (the Twilio SDK, Exotel's panel with its text editor)
// loads only when it is enabled, not with every Ventas page (bundle budget).
const softphones = Object.fromEntries(
  callingMedia.map(({ key, ui }) => [key, defineAsyncComponent(ui)]),
)
// The mounted softphones by medium key, each set once its chunk has loaded.
const running = shallowReactive({})
function loaded(key) {
  if (running[key]) return Promise.resolve(running[key])
  return new Promise((resolve) => {
    const stop = watch(
      () => running[key],
      (softphone) => {
        if (!softphone) return
        stop()
        resolve(softphone)
      },
    )
  })
}

const { setMakeCall } = globalStore()
const { isEnabled, isAnyEnabled } = useTelephony()

const enabledMedia = computed(() =>
  callingMedia.filter(({ key }) => isEnabled(key)),
)
const callMedium = ref('')
const isDefaultMedium = ref(false)

const show = ref(false)
// The calling SDKs (Twilio is ~185 KB) start once the first page is up, a few
// seconds after load, never during it. A phone or a slow line starts them on
// its first call instead (F22): the SDK and its token no longer compete with
// the first tap, and that tab rings for incoming calls only after it. A person the shop's line
// rings is the exception: their phone starts the SDK after the first page too,
// or it could never ring.
const constrained = constrainedLine()
const onDemand = () => constrained && !receivesCalls.value
const mediaReady = ref(false)
const router = useRouter()
let scheduled = false
function scheduleMedia() {
  if (scheduled || onDemand()) return
  scheduled = true
  afterFirstRoute(router, () => (mediaReady.value = true))
}
scheduleMedia()
watch(receivesCalls, scheduleMedia)
const mobileNumber = ref('')

function makeCall(number) {
  mobileNumber.value = number
  // A default the shop has since switched off does not count.
  const preferred = enabledMedia.value.find(
    ({ medium }) => medium === defaultCallingMedium.value,
  )
  if (enabledMedia.value.length > 1 && !preferred) {
    show.value = true
    return
  }

  callMedium.value = (preferred || enabledMedia.value[0])?.medium || ''
  makeCallUsing()
}

function makeCallUsing() {
  if (isDefaultMedium.value && callMedium.value) {
    setDefaultCallingMedium()
  }

  const medium = enabledMedia.value.find((m) => m.medium === callMedium.value)
  if (medium) running[medium.key].makeOutgoingCall(mobileNumber.value)
  show.value = false
}

async function setDefaultCallingMedium() {
  await call('crm.integrations.api.set_default_calling_medium', {
    medium: callMedium.value,
  })

  defaultCallingMedium.value = callMedium.value
  toast.success(
    __('Default calling medium set successfully to {0}', [callMedium.value]),
  )
}

// Twilio's setup fetches the token and creates the device the call needs;
// each medium sets up once, whichever path asks first.
const started = new Map()
function startMedium({ key }) {
  if (!started.has(key))
    started.set(
      key,
      loaded(key).then((softphone) => softphone.setup()),
    )
  return started.get(key)
}
let mediaOnDemand = null
function makeCallOnDemand(number) {
  mediaReady.value = true
  mediaOnDemand ??= Promise.all(enabledMedia.value.map(startMedium))
  return mediaOnDemand.then(() => makeCall(number))
}

watch(
  [isAnyEnabled, receivesCalls],
  () =>
    nextTick(async () => {
      if (!onDemand())
        for (const medium of enabledMedia.value) await startMedium(medium)

      if (isAnyEnabled.value) {
        callMedium.value = enabledMedia.value[0]?.medium ?? ''
        setMakeCall(onDemand() ? makeCallOnDemand : makeCall)
      }
    }),
  { immediate: true },
)
</script>
