<!-- «Resolver» (Atención a clientes): the sheet is the confirmation. It says, before
     anything happens, whether we will ask the customer «¿Cómo te atendimos?» (a manager
     approves the WhatsApp first) or why not, with the way out: answer first, register
     the customer, set the question up, or copy a request for the owner. -->
<template>
  <Dialog v-model="open" :title="__('Is it resolved?')" size="md">
    <template #default>
      <div class="space-y-3" data-testid="resolve-sheet">
        <p v-if="loading" role="status" class="text-p-base text-ink-gray-6">
          {{ __('Checking…') }}
        </p>
        <template v-else-if="notice">
          <p
            class="flex items-start gap-2 rounded-6 px-3 py-2 text-p-base"
            :class="
              preview?.ask
                ? 'bg-surface-green-2 text-ink-green-8'
                : 'bg-surface-amber-2 text-ink-amber-9'
            "
            data-testid="resolve-notice"
          >
            <Icon
              :icon="preview?.ask ? 'message-circle' : 'info'"
              class="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>{{ notice.message }}</span>
          </p>
          <div v-if="notice.actions?.length" class="flex flex-wrap gap-2">
            <Button
              v-for="action in notice.actions"
              :key="action.label"
              :label="action.label"
              :loading="busy === action.label"
              class="min-h-11 sm:min-h-8"
              :data-testid="
                'resolve-action-' +
                (action.kind === 'call' ? action.target : action.kind)
              "
              @click="run(action)"
            />
          </div>
        </template>
        <p
          v-if="status"
          role="status"
          class="text-p-sm text-ink-gray-6"
          data-testid="resolve-status"
        >
          {{ status }}
        </p>
        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-p-sm text-ink-red-7"
        >
          {{ problem }}
        </p>
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <Button
          :label="__('Cancel')"
          class="min-h-11 sm:min-h-8"
          @click="open = false"
        />
        <!-- It closes at the tap; a refusal comes back as a toast with the way to the new message. -->
        <Button
          variant="solid"
          :label="resolveLabel({ ask: Boolean(preview?.ask), next })"
          :disabled="loading"
          class="min-h-11 sm:min-h-8"
          data-testid="resolve-confirm"
          @click="confirm"
        />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { errorText } from '@/utils/errorText'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, Dialog, call } from 'frappe-ui'
import { newRequestId } from '@/composables/useTapWrites'
import {
  forgetResolvePreview,
  keptPreview,
  readResolvePreview,
  resolveConversation,
  resolveRequested,
} from '@/composables/inbox'
import { guardRoute, resolveLabel, resolveReturn } from '@/utils/atencion'
import Icon from '@/components/Icon.vue'

const open = defineModel({ type: Boolean, default: false })
const props = defineProps({
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
  // 'queue' = «Resolver y siguiente», 'return' = back to where the worker came from
  next: { type: String, default: null },
})
const emit = defineEmits(['resolved', 'reply'])
const router = useRouter()

const loading = ref(false)
const busy = ref('')
const preview = ref(null)
const problem = ref('')
const status = ref('')
// One id per opening: a double tap on «Resolver» stages one question.
let request = newRequestId()

const notice = computed(() => preview.value?.notice || null)

function messageOf(error) {
  return errorText(error, __('Something went wrong. Try again.'))
}

// The preview read with the conversation draws at once; «Revisando…» only when none is in
// memory. An older one is read again behind it.
async function load({ fresh = false } = {}) {
  const { doctype, name } = props
  const kept = fresh ? null : keptPreview(doctype, name)
  problem.value = ''
  preview.value = kept
  loading.value = !kept
  try {
    const data = await readResolvePreview(doctype, name, { fresh })
    if (open.value && doctype === props.doctype && name === props.name)
      preview.value = data
  } catch (error) {
    if (!kept) {
      preview.value = null
      problem.value = messageOf(error)
    }
  } finally {
    loading.value = false
  }
}

// The way back from a guard's screen: this conversation, in «Por responder» when we came
// from it, with this sheet open again so it checks once more (resolveReturn).
function here() {
  return resolveReturn(window.location.href, props.doctype, props.name)
}

async function run(action) {
  status.value = ''
  problem.value = ''
  if (action.kind === 'call' && action.target === 'reply') {
    open.value = false
    emit('reply')
    return
  }
  if (action.kind === 'route') {
    const to = guardRoute(action.target, here(), 'Conversaciones')
    if (to) {
      // what the worker sets there («Configurar», «Registrar cliente») changes the answer
      forgetResolvePreview(props.doctype, props.name)
      open.value = false
      router.push(to)
    }
    return
  }
  if (action.kind === 'copy') {
    try {
      await navigator.clipboard.writeText(action.target)
      status.value = __('Request copied. Share it with the owner.')
    } catch {
      status.value = action.target
    }
    return
  }
  if (action.kind === 'call') {
    busy.value = action.label
    try {
      await call(action.target, action.args || {})
      status.value = __('Done. Checking again…')
      await load({ fresh: true })
    } catch (error) {
      problem.value = messageOf(error)
    } finally {
      busy.value = ''
    }
  }
}

// At the tap: the sheet closes, the conversation leaves «Por responder» and the header
// opens the next one; the write follows with this opening's request id and the newest
// message the sheet judged. A refusal (the customer wrote meanwhile) puts the conversation
// back and its toast leads to the new message.
function confirm() {
  const ask = Boolean(preview.value?.ask)
  const answer = resolveConversation(props.doctype, props.name, {
    ask,
    requestId: request,
    seen: preview.value?.seen,
    announce: true,
  })
  open.value = false
  emit('resolved', { asked: ask, answer })
}

// Immediate: the header may open the sheet before it mounts (back from Contactos/Encuestas
// with ?resolve=1), and an already-open sheet must check too. Back from a guard's screen it
// reads again before «Resolver» can be tapped.
watch(
  open,
  (value) => {
    if (!value) return
    request = newRequestId()
    status.value = ''
    load({ fresh: resolveRequested(props.doctype, props.name) })
  },
  { immediate: true },
)
</script>
