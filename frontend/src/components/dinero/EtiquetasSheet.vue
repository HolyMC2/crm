<template>
  <!-- The money tags (crm docs/DINERO_EN_ORDEN.md §3d): the catalog by kind,
       a starter set from this business's own records to accept in one tap,
       and a new tag with the words that suggest it on new movements. -->
  <BottomSheet
    :open="open"
    title="Etiquetas"
    subtitle="Para qué fue el dinero: una parte del negocio, un proyecto o lo tuyo."
    layer="por-explicar-etiquetas"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-5 pb-2" data-etiquetas-sheet>
      <section v-if="starter.length" aria-label="Sugeridas para tu negocio">
        <p class="text-sm font-medium text-ink-gray-7">
          Sugeridas para tu negocio
        </p>
        <ul class="mt-1 divide-y divide-outline-gray-1">
          <li v-for="t in starter" :key="t.label">
            <button
              type="button"
              role="checkbox"
              class="press flex min-h-11 w-full items-center gap-3 py-2 text-left"
              :aria-checked="picked.includes(t.label)"
              :data-etiqueta-sugerida="t.label"
              @click="togglePick(t.label)"
            >
              <span
                class="flex size-6 flex-none items-center justify-center rounded-4 border"
                :class="
                  picked.includes(t.label)
                    ? 'border-transparent bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                    : 'border-outline-gray-3'
                "
                aria-hidden="true"
              >
                <span
                  v-if="picked.includes(t.label)"
                  class="lucide-check size-4"
                />
              </span>
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                t.label
              }}</span>
              <span class="text-xs text-ink-gray-6">{{
                GROUP_WORDS[t.grupo]
              }}</span>
            </button>
          </li>
        </ul>
        <Button
          class="mt-2 min-h-11"
          variant="solid"
          :label="
            picked.length === 1
              ? 'Crear 1 etiqueta'
              : `Crear ${picked.length} etiquetas`
          "
          :disabled="!picked.length"
          data-etiquetas-crear-sugeridas
          @click="create(starter.filter((t) => picked.includes(t.label)))"
        />
      </section>

      <section
        v-for="group in groups"
        :key="group.key"
        :ref="(el) => (sections[group.key] = el)"
        :aria-label="group.label"
      >
        <p class="text-sm font-medium text-ink-gray-7">{{ group.label }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <span
            v-for="t in group.tags"
            :key="t.label"
            class="inline-flex min-h-8 items-center rounded-full bg-surface-gray-2 px-3 text-sm text-ink-gray-8"
            >{{ t.label }}</span
          >
        </div>
      </section>

      <form
        class="space-y-2 rounded-7 border border-outline-gray-2 p-3"
        aria-label="Nueva etiqueta"
        @submit.prevent="create([newTag()])"
      >
        <p class="text-sm font-medium text-ink-gray-7">Nueva etiqueta</p>
        <input
          v-model="form.label"
          maxlength="60"
          autocomplete="off"
          class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
          placeholder="Remodelación, Taller, Casa…"
          aria-label="Nombre de la etiqueta"
          data-etiqueta-nombre
        />
        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo">
          <button
            v-for="(word, key) in GROUP_WORDS"
            :key="key"
            type="button"
            role="radio"
            class="press min-h-10 rounded-full px-3 text-sm"
            :class="
              form.grupo === key
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border border-outline-gray-2 text-ink-gray-8'
            "
            :aria-checked="form.grupo === key"
            @click="form.grupo = key"
          >
            {{ word }}
          </button>
        </div>
        <textarea
          v-model="form.words"
          rows="2"
          class="w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
          placeholder="Palabras del banco que la sugieren, una por renglón (ANTHROPIC, PETROPLAZAS…)"
          aria-label="Palabras que la sugieren"
          data-etiqueta-palabras
        />
        <Button
          class="min-h-11"
          label="Agregar"
          :disabled="!form.label.trim()"
          data-etiqueta-agregar
          @click="create([newTag()])"
        />
      </form>
      <!-- pb-2: scrolled into view, the reason keeps a little room above the screen's edge -->
      <p
        v-if="problem"
        ref="problemEl"
        role="alert"
        class="pb-2 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
    </div>
  </BottomSheet>
</template>

<script setup>
import { computed, inject, nextTick, reactive, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { errorText } from '@/components/bancos/bancos'
import {
  booksSaidNo,
  PAGE_WRITES,
  porExplicarApi,
} from '@/components/dinero/porExplicar'
import { scrollWithin } from '@/utils/scrollWithin'

const GROUP_WORDS = Object.freeze({
  Business: 'Del negocio',
  Project: 'Proyecto',
  Personal: 'Tuyo',
})

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null },
})
const emit = defineEmits(['update:open'])
const queue = inject(PAGE_WRITES)

const starter = ref([])
const picked = ref([])
const problem = ref('')
const problemEl = ref(null)
const form = reactive({ label: '', grupo: 'Business', words: '' })
// each kind's section, to bring a new tag into the sheet's view with its heading
const sections = {}
const EMPTY = Object.freeze({ label: '', grupo: 'Business', words: '' })

const groups = computed(() =>
  Object.entries(GROUP_WORDS)
    .map(([key, label]) => ({
      key,
      label,
      tags: (props.data?.etiquetas || []).filter((t) => t.grupo === key),
    }))
    .filter((g) => g.tags.length),
)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    problem.value = ''
    Object.assign(form, EMPTY)
    try {
      starter.value = await porExplicarApi('etiquetas_sugeridas', {
        company: props.data?.company,
      })
      picked.value = starter.value.map((t) => t.label)
    } catch (e) {
      starter.value = []
      problem.value = errorText(e)
    }
  },
  { immediate: true },
)

function togglePick(label) {
  picked.value = picked.value.includes(label)
    ? picked.value.filter((t) => t !== label)
    : [...picked.value, label]
}

function newTag() {
  return {
    label: form.label.trim(),
    grupo: form.grupo,
    palabras: form.words
      .split('\n')
      .map((w) => w.trim())
      .filter(Boolean),
  }
}

const byLabel = (a, b) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
// tags tapped whose answer has not come: a catalog answered meanwhile keeps them
const saving = new Set()

// The tags show in their kind at the tap and the form is ready for the next;
// the books follow. A refusal takes them off again, with the reason.
function create(tags) {
  if (!tags.length || !tags[0].label) return
  problem.value = ''
  const had = new Set((props.data?.etiquetas || []).map((t) => t.label))
  const added = tags
    .filter((t) => !had.has(t.label))
    .map((t) => ({ label: t.label, grupo: t.grupo }))
  const made = new Set(tags.map((t) => t.label))
  const before = {
    starter: starter.value,
    picked: picked.value,
    form: { ...form },
  }
  const { set, here } = queue.part()
  set({
    etiquetas: [...(props.data?.etiquetas || []), ...added].sort(byLabel),
  })
  starter.value = starter.value.filter((t) => !made.has(t.label))
  picked.value = picked.value.filter((t) => !made.has(t))
  Object.assign(form, EMPTY)
  for (const t of added) saving.add(t.label)
  // the new tag may land above the form, out of the sheet's view
  if (added.length) nextTick(() => show(sections[added[0].grupo]))
  return queue.run(
    async ({ company, reread }) => {
      try {
        const out = await porExplicarApi('etiquetas_crear', {
          company,
          etiquetas_nuevas: tags,
          pagina: 0,
        })
        for (const t of added) saving.delete(t.label)
        if (Array.isArray(out?.etiquetas)) {
          const listed = new Set(out.etiquetas.map((t) => t.label))
          const waiting = (props.data?.etiquetas || []).filter(
            (t) => saving.has(t.label) && !listed.has(t.label),
          )
          set({ etiquetas: [...out.etiquetas, ...waiting].sort(byLabel) })
        }
      } catch (e) {
        for (const t of added) saving.delete(t.label)
        // no answer: a read of the page says whether the books kept them
        if (!booksSaidNo(e) && (await reread([])) !== null && kept(added))
          return
        const off = new Set(added.map((t) => t.label))
        set({
          etiquetas: (props.data?.etiquetas || []).filter(
            (t) => !off.has(t.label),
          ),
        })
        refused(before, errorText(e), here())
      }
    },
    { settle: false },
  )
}

function kept(added) {
  const now = new Set((props.data?.etiquetas || []).map((t) => t.label))
  return added.every((t) => now.has(t.label))
}

function show(el) {
  scrollWithin(el, { block: 'nearest', behavior: 'auto' })
}

function refused(before, reason, here) {
  if (!here || !props.open) return toast.error(`Etiquetas: ${reason}`)
  problem.value = reason
  // the reason sits under the form, which may reach past the sheet's fold
  nextTick(() => show(problemEl.value))
  // what was tapped comes back as it was, unless the worker is typing another
  if (!form.label.trim()) Object.assign(form, before.form)
  const back = new Set(starter.value.map((t) => t.label))
  starter.value = [
    ...starter.value,
    ...before.starter.filter((t) => !back.has(t.label)),
  ]
  picked.value = [...new Set([...picked.value, ...before.picked])]
}
</script>
