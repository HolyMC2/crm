<template>
  <!-- «Importar» for any other kind of record (doco's generic import): pick
       the kind and the file, check the columns, the first rows, the rows that
       stay out and the dry run, import, undo. The same steps as products. -->
  <div class="space-y-6" data-importar-datos>
    <p
      v-if="!tipos && !loadProblem"
      role="status"
      class="flex items-center gap-2 py-6 text-sm text-ink-gray-6"
    >
      <span
        class="lucide-loader-circle size-4 animate-spin"
        aria-hidden="true"
      />
      {{ __('Loading…', null, CTX) }}
    </p>
    <section v-else-if="loadProblem" role="alert" class="space-y-3 py-6">
      <p class="text-base text-ink-gray-8">{{ loadProblem }}</p>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="__('Retry', null, CTX)"
        @click="load"
      />
    </section>
    <section
      v-else-if="!tipos.abierto"
      role="status"
      class="space-y-3 py-6"
      data-importar-datos-cerrado
    >
      <h2 class="text-lg font-semibold">
        {{
          tipos.disponible
            ? __('Only products, customers and suppliers for now', null, CTX)
            : __('Importing is not available yet', null, CTX)
        }}
      </h2>
      <p class="text-base text-ink-gray-7">{{ tipos.motivo }}</p>
    </section>

    <!-- 3. The import: progress, then what it did and «Deshacer». -->
    <section v-else-if="estado" class="space-y-5" data-importar-datos-estado>
      <div v-if="!estado.terminado" role="status" class="space-y-3 pt-2">
        <h2 class="text-lg font-semibold">
          {{ __('Importing «{0}»…', [review?.archivo || ''], CTX) }}
        </h2>
        <div class="h-2 overflow-hidden rounded-full bg-surface-gray-2">
          <div
            class="h-full rounded-full bg-surface-gray-7 transition-[width] motion-reduce:transition-none"
            :style="{ width: progress.pct + '%' }"
          />
        </div>
        <p class="num text-sm text-ink-gray-7">{{ progress.text }}</p>
        <p class="text-sm text-ink-gray-6">
          {{
            __(
              'You can leave this screen: the import goes on and its result waits here.',
              null,
              CTX,
            )
          }}
        </p>
      </div>
      <template v-else>
        <h2 v-if="undoing" class="text-lg font-semibold" role="status">
          {{ __('Undoing the import…', null, CTX) }}
        </h2>
        <h2 v-else-if="undoText" class="text-lg font-semibold">
          {{ __('Import undone', null, CTX) }}
        </h2>
        <p
          class="whitespace-pre-line text-base text-ink-gray-8"
          data-importar-datos-recibo
        >
          {{ undoText || estado.recibo }}
        </p>
        <p v-if="undoing" class="text-sm text-ink-gray-6">
          {{
            __(
              'You can leave this screen: the records go back in the background and the result waits here.',
              null,
              CTX,
            )
          }}
        </p>
        <div
          v-if="
            estado.accion &&
            estado.hechas &&
            !undoText &&
            !estado.deshecha &&
            !undoing
          "
          class="space-y-2"
          data-importar-datos-deshacer
        >
          <div class="flex flex-wrap items-center gap-2">
            <Button
              v-if="!confirmUndo"
              class="min-h-11 sm:min-h-8"
              :label="__('Undo the import', null, CTX)"
              @click="confirmUndo = true"
            >
              <template #prefix>
                <span class="lucide-undo-2 size-4" aria-hidden="true" />
              </template>
            </Button>
            <template v-else>
              <Button
                class="min-h-11 sm:min-h-8"
                theme="red"
                :label="__('Yes, undo it', null, CTX)"
                :loading="busy === 'deshacer'"
                @click="undo"
              />
              <Button
                class="min-h-11 sm:min-h-8"
                variant="ghost"
                :label="__('Cancel', null, CTX)"
                :disabled="busy === 'deshacer'"
                @click="confirmUndo = false"
              />
            </template>
          </div>
          <p v-if="confirmUndo" class="text-sm text-ink-gray-6">
            {{
              __(
                'What it created is deleted (it stays in Deleted documents) and what it updated gets its values back, unless someone changed it since.',
                null,
                CTX,
              )
            }}
          </p>
        </div>
        <Button
          class="min-h-11 sm:min-h-8"
          variant="subtle"
          :label="__('Import another file', null, CTX)"
          @click="restart"
        />
      </template>
    </section>

    <!-- 2. The review: columns, first rows, rows that stay out, the dry run. -->
    <section v-else-if="review" class="space-y-6" data-importar-datos-revision>
      <div class="flex items-start gap-3 pt-2">
        <span
          class="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-gray-2"
          aria-hidden="true"
          ><span class="lucide-file-spreadsheet size-5 text-ink-gray-6"
        /></span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-base font-medium">{{ review.archivo }}</p>
          <p class="num text-sm text-ink-gray-6">
            {{
              __(
                '{0} → {1}: {2} rows, {3} to import',
                [
                  review.hoja,
                  review.etiqueta,
                  review.total,
                  review.importables,
                ],
                CTX,
              )
            }}
          </p>
        </div>
      </div>

      <div class="space-y-2">
        <h3 class="text-base font-medium">{{ __('Columns', null, CTX) }}</h3>
        <ul
          class="divide-y divide-outline-gray-1 border-y border-outline-gray-1"
        >
          <li
            v-for="title in review.titulos"
            :key="title.columna"
            class="flex flex-wrap items-center gap-3 py-2"
            data-importar-datos-columna
          >
            <span class="num w-8 shrink-0 text-sm text-ink-gray-6">{{
              title.columna
            }}</span>
            <span class="min-w-0 flex-1 truncate text-base">{{
              title.titulo
            }}</span>
            <Select
              v-model="choices[title.columna]"
              :options="options"
              class="!w-56"
              :aria-label="__('Field for column {0}', [title.columna], CTX)"
            />
          </li>
        </ul>
        <p v-if="review.llave?.length" class="text-sm text-ink-gray-6">
          {{
            __(
              'Each row updates the record with the same {0}.',
              [review.llave.map((k) => k.etiqueta).join(' + ')],
              CTX,
            )
          }}
        </p>
        <Button
          v-if="changed"
          class="min-h-11 sm:min-h-8"
          :label="__('Check again with these columns', null, CTX)"
          :loading="busy === 'revisar'"
          @click="check"
        />
      </div>

      <ul
        v-if="review.bloqueos.length || review.avisos.length"
        class="space-y-1 rounded-6 bg-surface-amber-1 p-3"
      >
        <li
          v-for="line in [...review.bloqueos, ...review.avisos]"
          :key="line"
          class="text-sm text-ink-amber-8"
        >
          {{ line }}
        </li>
      </ul>

      <div v-if="review.filas.length" class="space-y-2">
        <h3 class="text-base font-medium">{{ __('First rows', null, CTX) }}</h3>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="text-ink-gray-6">
                <th class="py-1 pr-3 font-normal">
                  {{ __('Row', null, CTX) }}
                </th>
                <th
                  v-for="head in review.cabeceras"
                  :key="head"
                  class="py-1 pr-3 font-normal"
                >
                  {{ head }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in review.filas"
                :key="row.fila"
                class="border-t border-outline-gray-1"
              >
                <td class="num py-1.5 pr-3 text-ink-gray-6">{{ row.fila }}</td>
                <td
                  v-for="(cell, index) in row.celdas"
                  :key="index"
                  class="max-w-48 truncate py-1.5 pr-3"
                >
                  {{ cell }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div
        v-if="review.rechazadas.length"
        class="space-y-2"
        data-importar-datos-rechazadas
      >
        <h3 class="text-base font-medium">
          {{ __('Rows that stay out ({0})', [review.rechazadas_total], CTX) }}
        </h3>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="row in review.rechazadas"
            :key="row.fila"
            class="flex gap-3 py-2 text-sm"
          >
            <span class="num w-16 shrink-0 text-ink-gray-6">{{
              __('Row {0}', [row.fila], CTX)
            }}</span>
            <span class="min-w-0 flex-1">{{ row.motivo }}</span>
          </li>
        </ul>
      </div>

      <div v-if="review.ensayo" class="space-y-2" data-importar-datos-ensayo>
        <p class="text-sm text-ink-gray-7">{{ dryRun }}</p>
        <ul
          v-if="review.ensayo.fallas?.length"
          class="divide-y divide-outline-gray-1"
        >
          <li
            v-for="row in review.ensayo.fallas"
            :key="row.fila"
            class="flex gap-3 py-2 text-sm"
          >
            <span class="num w-16 shrink-0 text-ink-gray-6">{{
              __('Row {0}', [row.fila], CTX)
            }}</span>
            <span class="min-w-0 flex-1">{{ row.motivo }}</span>
          </li>
        </ul>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="solid"
          class="min-h-11 sm:min-h-8"
          :label="__('Import {0} rows', [review.importables], CTX)"
          :disabled="!!blocker || changed"
          :loading="busy === 'importar'"
          data-importar-datos-importar
          @click="start"
        />
        <Button
          class="min-h-11 sm:min-h-8"
          variant="ghost"
          :label="__('Choose another file', null, CTX)"
          @click="restart"
        />
      </div>
      <p v-if="blocker && !changed" class="text-sm text-ink-gray-6">
        {{ blocker }}
      </p>
      <p class="text-sm text-ink-gray-6">
        {{
          review.borrador
            ? __(
                'Records are saved as drafts; confirming them is a separate step. You can undo the import.',
                null,
                CTX,
              )
            : __('You can undo the import afterwards.', null, CTX)
        }}
      </p>
    </section>

    <!-- 1. The kind of record, new or existing, and the file. -->
    <section v-else class="space-y-5 pt-2" data-importar-datos-inicio>
      <div class="space-y-2">
        <label class="text-base font-medium" for="importar-datos-tipo">
          {{ __('What do you import?', null, CTX) }}
        </label>
        <Select
          id="importar-datos-tipo"
          v-model="doctype"
          :options="typeOptions"
          class="w-full sm:!w-80"
        />
        <p v-if="!tipos.tipos.length" class="text-sm text-ink-gray-6">
          {{
            __(
              'Your user may not import any other kind of record. The owner gives that permission per role.',
              null,
              CTX,
            )
          }}
        </p>
      </div>
      <ChipGroup v-model="modo" :options="modeOptions" :clear-value="modo" />
      <div class="space-y-2">
        <input
          ref="fileInput"
          type="file"
          :accept="ACCEPT"
          class="sr-only"
          data-importar-datos-archivo
          @change="pick"
        />
        <Button
          variant="solid"
          class="min-h-11 sm:min-h-8"
          :label="__('Choose the file', null, CTX)"
          :disabled="!doctype"
          :loading="busy === 'subir' || busy === 'revisar'"
          @click="fileInput?.click()"
        >
          <template #prefix>
            <span class="lucide-upload size-4" aria-hidden="true" />
          </template>
        </Button>
        <p class="text-sm text-ink-gray-6">
          {{
            __(
              'An .xlsx, .xls or .csv with one row per record, up to {0} rows.',
              [(tipos.limite_filas || 0).toLocaleString()],
              CTX,
            )
          }}
        </p>
      </div>
    </section>

    <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Button, Select } from 'frappe-ui'
import { ChipGroup } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  ACCEPT,
  fileProblem,
  uploadSheet,
} from '@/components/importar/importar'
import {
  answersOf,
  blockerOf,
  choicesFor,
  datosApi,
  dryRunLine,
  fieldOptions,
  initialDoctype,
  progressOf,
} from '@/components/importar/importarDatos'

const CTX = 'ImportarDatos'
const POLL_MS = 1500
const route = useRoute()

const tipos = ref(null)
const loadProblem = ref('')
const doctype = ref(initialDoctype(route.query))
const modo = ref('insertar')
const archivo = ref('')
const review = ref(null)
const choices = ref({})
const estado = ref(null)
const busy = ref('')
const problem = ref('')
const confirmUndo = ref(false)
const undoText = ref('')
const undoing = ref(false)
const fileInput = ref(null)
let timer = 0

const typeOptions = computed(() => [
  { label: __('Choose the kind of record', null, CTX), value: '' },
  ...(tipos.value?.tipos || []).map((row) => ({
    label: row.etiqueta,
    value: row.doctype,
  })),
])
const modeOptions = computed(() => [
  { label: __('New records', null, CTX), value: 'insertar' },
  { label: __('Update existing records', null, CTX), value: 'actualizar' },
])
const options = computed(() => fieldOptions(review.value))
const changed = computed(() => {
  const before = choicesFor(review.value)
  return Object.keys(choices.value).some(
    (k) => (choices.value[k] || '') !== (before[k] || ''),
  )
})
const blocker = computed(() => blockerOf(review.value))
const dryRun = computed(() => dryRunLine(review.value?.ensayo))
const progress = computed(() => progressOf(estado.value))

async function load() {
  loadProblem.value = ''
  try {
    tipos.value = await datosApi('tipos')
  } catch (error) {
    loadProblem.value = errorText(error)
  }
}

async function pick(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  problem.value = fileProblem(file)
  if (problem.value) return
  busy.value = 'subir'
  try {
    archivo.value = await uploadSheet(file)
    await check(true)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    if (busy.value === 'subir') busy.value = ''
  }
}

async function check(fresh = false) {
  busy.value = 'revisar'
  problem.value = ''
  try {
    const columnas =
      fresh === true ? {} : answersOf(choices.value, review.value)
    review.value = await datosApi('revisar', {
      doctype: doctype.value,
      archivo: archivo.value,
      modo: modo.value,
      columnas: JSON.stringify(columnas),
    })
    choices.value = choicesFor(review.value)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

async function start() {
  busy.value = 'importar'
  problem.value = ''
  try {
    const done = await datosApi('importar', { vista: review.value.vista })
    estado.value = {
      registro: done.registro,
      terminado: false,
      total: done.filas,
    }
    poll()
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

async function poll() {
  clearTimeout(timer)
  try {
    estado.value = await datosApi('estado', { registro: estado.value.registro })
  } catch (error) {
    problem.value = errorText(error)
    return
  }
  if (undoing.value && !estado.value.deshaciendo) {
    undoing.value = false
    undoText.value = estado.value.deshacer_recibo || undoText.value
  }
  if (estado.value.deshaciendo) undoing.value = true
  if (!estado.value.terminado || undoing.value)
    timer = setTimeout(poll, POLL_MS)
}

async function undo() {
  busy.value = 'deshacer'
  problem.value = ''
  try {
    const out = await datosApi('deshacer', { registro: estado.value.registro })
    undoText.value = out.recibo
    confirmUndo.value = false
    if (out.en_curso) {
      undoing.value = true
      timer = setTimeout(poll, POLL_MS)
    }
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}

function restart() {
  clearTimeout(timer)
  review.value = null
  estado.value = null
  archivo.value = ''
  choices.value = {}
  undoText.value = ''
  undoing.value = false
  confirmUndo.value = false
  problem.value = ''
}

onMounted(load)
onBeforeUnmount(() => clearTimeout(timer))
</script>
