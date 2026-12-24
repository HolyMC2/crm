<template>
  <!-- «Entrar con huella»: this person's devices and the button that adds the
       one in their hand. A password sign-in of the last minutes is proof
       enough; later the sheet asks for the password (and the two-step code). -->
  <BottomSheet
    :open="open"
    :title="t('Sign in with fingerprint')"
    :dismissible="!busy"
    @update:open="(value) => !value && close()"
  >
    <EmptyState
      v-if="failure"
      state="error"
      :message="failure"
      :action="t('Retry')"
      @action="load"
    />
    <div
      v-else-if="!status"
      class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
      role="status"
    />
    <form
      v-else
      id="perfil-huella"
      class="space-y-3 pb-2"
      data-testid="huella-hoja"
      @submit.prevent="add"
    >
      <HuellaLista
        v-if="status.devices.length"
        :devices="status.devices"
        :here="here"
        :remove="(row) => removeDevice(row.id)"
        @removed="afterRemove"
      />
      <p
        v-if="notice"
        class="flex items-center gap-2 text-base text-ink-gray-8"
        role="status"
        data-testid="huella-aviso"
      >
        <span class="lucide-check size-5 flex-none" aria-hidden="true" />
        {{ notice }}
      </p>
      <template v-if="canAdd">
        <p
          v-if="!status.devices.length && !notice"
          class="text-base text-ink-gray-8"
        >
          {{
            t(
              'Next time, touch the sensor instead of typing your password. Your face or your screen lock work too.',
            )
          }}
        </p>
        <Field
          v-if="status.ask"
          v-model="password"
          type="password"
          autocomplete="current-password"
          :label="t('Your password')"
          data-testid="huella-password"
        />
        <Field
          v-if="status.ask === 'code'"
          v-model="code"
          autocomplete="one-time-code"
          :label="t('Code from your app or a recovery code')"
          data-testid="huella-codigo"
        />
      </template>
      <p
        v-else-if="!isHere"
        class="text-base text-ink-gray-8"
        data-testid="huella-por-que-no"
      >
        {{ blocked }}
      </p>
      <p
        v-if="problem"
        class="text-sm text-ink-red-7"
        role="alert"
        data-testid="huella-problema"
      >
        {{ problem }}
      </p>
    </form>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        :label="canAdd && !notice ? t('Cancel') : t('Done')"
        :disabled="busy"
        @click="close"
      />
      <Button
        v-if="canAdd"
        variant="solid"
        type="submit"
        form="perfil-huella"
        class="min-h-11 w-full"
        :label="t('Turn on here')"
        :loading="busy"
        :disabled="!ready"
        data-testid="huella-activar"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, EmptyState, Field } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import HuellaLista from './HuellaLista.vue'
import {
  addedHere,
  addThisDevice,
  AlreadyHere,
  cannotAdd,
  loadDevices,
  rememberHere,
  removeDevice,
  tellPhone,
} from './huella'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['close', 'changed'])

const t = (text, replace) => __(text, replace, 'Perfil')

const status = ref(null)
const failure = ref('')
const problem = ref('')
const notice = ref('')
const password = ref('')
const code = ref('')
const busy = ref(false)
const here = ref('')

const isHere = computed(() =>
  Boolean(status.value?.devices.some((row) => row.id === here.value)),
)
const blocked = computed(() => (status.value ? cannotAdd(status.value) : ''))
const canAdd = computed(
  () => Boolean(status.value) && !isHere.value && !blocked.value,
)
const ready = computed(
  () =>
    !status.value?.ask ||
    Boolean(
      password.value && (status.value.ask !== 'code' || code.value.trim()),
    ),
)

function take(next) {
  status.value = next
  here.value = addedHere()
  tellPhone(next.known)
}

async function load() {
  failure.value = ''
  try {
    take(await loadDevices())
  } catch (error) {
    status.value = null
    failure.value = errorText(
      error,
      t('Your devices could not load. Check your connection and retry.'),
    )
  }
}
watch(
  () => props.open,
  (open) => {
    problem.value = notice.value = password.value = code.value = ''
    if (open) load()
  },
  { immediate: true },
)

function close() {
  if (!busy.value) emit('close')
}

async function add() {
  if (!canAdd.value || !ready.value || busy.value) return
  busy.value = true
  problem.value = notice.value = ''
  try {
    const done = await addThisDevice({
      password: password.value || undefined,
      code: code.value.trim() || undefined,
    })
    take(done.status)
    notice.value = t('Done. Next time you sign in with a touch.')
    emit('changed')
  } catch (error) {
    if (error instanceof AlreadyHere) {
      // Copied here by the person's own Google or Apple account.
      rememberHere('1')
      notice.value = t('This device already has it. Use it next time.')
    } else {
      problem.value = errorText(
        error,
        t('This device could not be added. Try again.'),
      )
      // The password may have been right and only the finger failed.
      loadDevices()
        .then((next) => (status.value = next))
        .catch(() => {})
    }
  } finally {
    password.value = code.value = ''
    busy.value = false
  }
}

function afterRemove(row, answer) {
  if (row.id === here.value) {
    rememberHere('')
    here.value = ''
  }
  status.value = {
    ...status.value,
    devices: answer?.devices || [],
    full: false,
  }
  tellPhone(answer?.known)
  notice.value = t('{0} no longer signs you in.', [row.device])
  emit('changed')
}
</script>
