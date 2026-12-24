<!-- «Cambiar con Muelle», at the foot of the page it changes: say what you want,
     see it, step it back, and save it when it is right. The page itself is the
     preview above; nothing is saved while it is being tried. -->
<template>
  <form
    v-if="naming"
    class="grid gap-3"
    data-testid="format-save"
    @submit.prevent="save"
  >
    <Segmented
      v-if="draft?.propio"
      v-model="where"
      :options="[
        { value: 'este', label: 'Cambiar este' },
        { value: 'otro', label: 'Guardar como otro' },
      ]"
      label="Dónde se guarda"
    />
    <template v-if="where === 'otro'">
      <Field v-model="nombre" label="Nombre del formato" data-autofocus />
      <Switch v-model="siempre" label="Usarlo siempre" />
    </template>
    <p v-if="error" role="alert" class="text-sm text-ink-red-7">{{ error }}</p>
    <div class="grid grid-cols-2 gap-2 large-text:grid-cols-1">
      <button type="button" :class="BTN.text" @click="naming = false">
        Volver
      </button>
      <button
        type="submit"
        :class="BTN.filled"
        :disabled="saving || (where === 'otro' && !nombre.trim())"
        data-testid="format-save-go"
      >
        {{ saving ? 'Guardando…' : 'Guardar formato' }}
      </button>
    </div>
  </form>

  <div v-else class="grid gap-2" data-testid="format-ask">
    <div
      v-if="working || said || error"
      class="flex min-h-11 items-center gap-2 text-sm"
      role="status"
    >
      <span
        v-if="working"
        class="lucide-loader-circle size-4 flex-none animate-spin text-ink-gray-7"
        aria-hidden="true"
      />
      <p
        class="min-w-0 flex-1 text-ink-gray-8"
        :class="error && !working ? 'text-ink-red-7' : ''"
        data-testid="format-said"
      >
        {{ working ? WORDS[working] : error || said }}
      </p>
      <button
        v-if="!working && draft"
        type="button"
        class="press inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full px-3 font-medium text-ink-gray-8"
        data-testid="format-undo"
        @click="undo"
      >
        <span class="lucide-undo-2 size-4" aria-hidden="true" />
        Deshacer
      </button>
    </div>

    <div
      v-if="!steps.length && !working && !words"
      class="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="group"
      aria-label="Ideas"
    >
      <button
        v-for="idea in IDEAS"
        :key="idea"
        type="button"
        class="flex-none"
        :class="chipClass(false)"
        @click="send(idea)"
      >
        {{ idea }}
      </button>
    </div>

    <form
      class="flex items-end gap-1 rounded-6 bg-[var(--muelle-surface-container-highest)] py-1 pl-4 pr-1 focus-within:ring-2 focus-within:ring-[var(--muelle-accent)]"
      @submit.prevent="send(words)"
    >
      <span
        class="lucide-sparkles mb-3.5 size-4 flex-none text-ink-gray-7"
        aria-hidden="true"
      />
      <textarea
        ref="field"
        v-model="words"
        rows="1"
        class="max-h-32 min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2.5 text-base text-ink-gray-9 placeholder:text-ink-gray-6 focus:ring-0"
        aria-label="Cambiar con Muelle"
        placeholder="Pídele un cambio a Muelle"
        enterkeyhint="send"
        data-enter-keeps
        data-testid="format-words"
        @input="grow"
        @keydown.enter.exact.prevent="send(words)"
      />
      <button
        type="submit"
        class="press flex size-11 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] disabled:bg-transparent disabled:text-ink-gray-5"
        :disabled="!words.trim() || !!working"
        aria-label="Pedir el cambio"
        title="Pedir el cambio"
      >
        <span class="lucide-arrow-up size-5" aria-hidden="true" />
      </button>
    </form>

    <div v-if="draft" class="grid grid-cols-2 gap-2 large-text:grid-cols-1">
      <button type="button" :class="BTN.text" @click="discard">
        Descartar
      </button>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="!!working"
        data-testid="format-keep"
        @click="name"
      >
        Guardar formato
      </button>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref } from 'vue'
import { toast } from 'frappe-ui'
import { chipClass, Field, Segmented, Switch } from '@/components/ui'
import { BTN } from '@/documentos/tools'

const WORDS = {
  cambiando: 'Cambiando la hoja…',
  probando: 'Viendo cómo queda…',
}
const IDEAS = [
  'Más compacta',
  'Que resalte más el total',
  'Agrega un espacio para firmar',
  'Quita quién atiende',
]

const props = defineProps({
  /** `useChangeFormat` of the page this sits under. */
  change: { type: Object, required: true },
  /** The format being changed is the one its documents already use. */
  usual: { type: Boolean, default: false },
})
const emit = defineEmits(['saved'])

const { ask, discard, draft, error, said, saving, steps, undo, working } =
  props.change

const words = ref('')
const field = ref(null)
const naming = ref(false)
const where = ref('otro')
const nombre = ref('')
const siempre = ref(true)

function grow() {
  const box = field.value
  if (!box) return
  box.style.height = 'auto'
  box.style.height = `${box.scrollHeight}px`
}
async function send(text) {
  const asked = String(text || '').trim()
  if (!asked || working.value) return
  words.value = ''
  await nextTick()
  grow()
  // what did not work stays written, to say it another way
  if (!(await ask(asked)) && error.value && !words.value) {
    words.value = asked
    nextTick(grow)
  }
}
function name() {
  where.value = draft.value.propio ? 'este' : 'otro'
  nombre.value = draft.value.sugerido || ''
  siempre.value = props.usual
  naming.value = true
}
async function save() {
  const out = await props.change.save(
    where.value === 'otro'
      ? { nombre: nombre.value.trim(), siempre: siempre.value }
      : {},
  )
  if (!out) return
  naming.value = false
  toast.success(`Guardado: «${out.label}».`)
  emit('saved', out)
}
defineExpose({ focus: () => field.value?.focus({ preventScroll: true }) })
</script>
