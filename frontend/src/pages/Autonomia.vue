<template>
  <!-- «Lo que Muelle hace solo» (doco assistant/autonomia): each area's dial
       (Ensayo, Pregúntame, A la hora, Hazlo y avísame, Hazlo solo), its caps
       per action, day and month in the shop's currency, its undo window, its
       second key, the standing rules under it, Pausa; and «Hecho solo», what
       the rules did, with Deshacer, «No lo hagas» and «Estuvo mal». Narrowing
       saves on the tap with «Deshacer»; widening opens the owner's signature
       (password, or a code by mail or WhatsApp, and a reason). Its door is a
       row in Ajustes del negocio; the round, the bot and a receipt's «Hazlo
       siempre así» link here (?desde, ?regla, ?firmar, ?area). -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-autonomia>
    <AppBar
      v-if="isPhone"
      back
      back-label="Ajustes del negocio"
      title="Lo que Muelle hace solo"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-4 px-4 pb-28 pt-3 lg:px-6">
        <h1
          v-if="!isPhone"
          class="title-face text-2xl font-semibold text-ink-gray-9"
        >
          Lo que Muelle hace solo
        </h1>
        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
          <Button
            v-if="!page"
            class="ml-2 min-h-11"
            label="Reintentar"
            @click="load"
          />
        </p>
        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-11 animate-pulse rounded-full bg-surface-gray-2" />
          <div class="h-48 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>
        <template v-else-if="page">
          <Segmented
            v-model="tab"
            label="Vista"
            :options="[
              { value: 'reglas', label: 'Reglas' },
              {
                value: 'hecho',
                label: 'Hecho solo',
                count: doneCount || undefined,
              },
            ]"
            data-autonomia-vista
          />

          <template v-if="tab === 'reglas'">
            <ListGroup>
              <div class="px-4 py-2">
                <Switch
                  :model-value="page.pausa"
                  label="Pausa: todo me lo pregunta"
                  :disabled="!page.puede_firmar || busy"
                  data-autonomia-pausa
                  @update:model-value="togglePause"
                />
              </div>
            </ListGroup>
            <ListGroup tag="ul" aria-label="Áreas">
              <li v-for="area in page.areas" :key="area.key">
                <ListRow
                  :title="area.label"
                  :subtitle="areaLine(area, page.pausa)"
                  :meta="area.semana ? `${area.semana} esta semana` : ''"
                  :data-autonomia-area="area.key"
                  @click="openArea(area)"
                />
              </li>
            </ListGroup>
          </template>

          <template v-else>
            <EmptyState
              v-if="!done.length"
              state="empty"
              title="Esta semana no hice nada solo"
            />
            <ListGroup v-else tag="ul" aria-label="Hecho solo">
              <li
                v-for="row in done"
                :key="row.name"
                class="flex flex-col gap-1 px-4 py-2"
                :data-autonomia-hecho="row.name"
              >
                <div class="flex items-start gap-2">
                  <span
                    class="min-w-0 flex-1 text-base text-ink-gray-9 [text-wrap:pretty]"
                    >{{ row.resumen }}</span
                  >
                  <span
                    v-if="row.monto"
                    class="num shrink-0 text-base text-ink-gray-8"
                    >{{
                      formatMoney(row.monto, row.moneda || page.moneda)
                    }}</span
                  >
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <!-- what was asked, until the server says how it went -->
                  <StatusChip
                    v-if="taps.asked.has(row.name)"
                    :label="taps.asked.get(row.name)"
                    tone="info"
                    role="status"
                  />
                  <StatusChip v-else v-bind="stateChip(row.estado)" />
                  <span
                    class="text-sm text-[var(--muelle-on-surface-variant)]"
                    >{{ formatDay(row.creation) }}</span
                  >
                  <!-- while asked they keep their place unseen: the rows below stay under the thumb -->
                  <span
                    class="contents"
                    :class="{ invisible: taps.asked.has(row.name) }"
                  >
                    <span class="flex-1" />
                    <Button
                      v-if="rowActions(row).noLoHagas"
                      class="min-h-11"
                      label="No lo hagas"
                      @click="taps.tap('no_lo_hagas', row)"
                    />
                    <Button
                      v-if="rowActions(row).deshacer"
                      class="min-h-11"
                      label="Deshacer"
                      @click="taps.tap('deshacer', row)"
                    />
                    <Button
                      v-if="rowActions(row).estuvoMal"
                      variant="ghost"
                      class="min-h-11"
                      label="Estuvo mal"
                      @click="taps.tap('estuvo_mal', row)"
                    />
                  </span>
                </div>
                <!-- Why the server refused the tap, or what an undo left. -->
                <p
                  v-if="taps.notes.has(row.name)"
                  :role="
                    taps.notes.get(row.name).tone === 'error'
                      ? 'alert'
                      : 'status'
                  "
                  class="text-sm"
                  :class="
                    taps.notes.get(row.name).tone === 'error'
                      ? 'text-ink-red-7'
                      : 'text-[var(--muelle-on-surface-variant)]'
                  "
                  data-autonomia-motivo
                >
                  {{ taps.notes.get(row.name).text }}
                </p>
              </li>
            </ListGroup>
          </template>
        </template>
      </div>
    </div>

    <!-- The editor: an area's dial, or one standing rule. -->
    <BottomSheet
      v-if="form"
      v-model:open="editOpen"
      :title="editTitle"
      :dismissible="!dirty"
    >
      <div class="space-y-4 pb-2" data-autonomia-editor>
        <div
          role="group"
          aria-label="Qué hace solo"
          class="flex flex-wrap gap-x-2"
        >
          <button
            v-for="stop in STOPS"
            :key="stop.value"
            type="button"
            :class="chipClass(form.nivel === stop.value)"
            :aria-pressed="form.nivel === stop.value"
            :data-autonomia-nivel="stop.value"
            @click="form.nivel = stop.value"
          >
            {{ stop.label }}
          </button>
        </div>
        <p class="text-sm text-[var(--muelle-on-surface-variant)]">
          {{ stopHelp }}
        </p>
        <Field
          v-if="form.nivel === 2"
          v-model="form.hora_veto"
          type="time"
          label="A qué hora"
        />
        <template v-if="form.nivel !== 1">
          <div
            v-for="cap in CAPS"
            :key="cap.field"
            role="group"
            :aria-label="cap.label"
          >
            <span class="block text-sm font-medium text-ink-gray-8">{{
              cap.label
            }}</span>
            <div class="flex flex-wrap gap-x-2">
              <button
                v-for="option in capOptions(
                  currentArea?.escalones,
                  form[cap.field],
                  page.moneda,
                )"
                :key="option.value"
                type="button"
                :class="chipClass(form[cap.field] === option.value)"
                :aria-pressed="form[cap.field] === option.value"
                :data-autonomia-tope="`${cap.field}:${option.value}`"
                @click="form[cap.field] = option.value"
              >
                {{ option.label }}
              </button>
              <button
                type="button"
                :class="chipClass(otherCap === cap.field)"
                @click="otherCap = otherCap === cap.field ? '' : cap.field"
              >
                Otro monto
              </button>
            </div>
            <Field
              v-if="otherCap === cap.field"
              :model-value="form[cap.field] > 0 ? form[cap.field] : ''"
              type="money"
              :currency="page.moneda"
              :label="cap.label"
              @update:model-value="
                (v) => (form[cap.field] = Math.max(0, Number(v) || 0))
              "
            />
          </div>
          <div role="group" aria-label="Tiempo para deshacer">
            <span class="block text-sm font-medium text-ink-gray-8"
              >Para deshacer</span
            >
            <div class="flex flex-wrap gap-x-2">
              <button
                v-for="hours in UNDO_HOURS"
                :key="hours"
                type="button"
                :class="chipClass(form.deshacer_horas === hours)"
                :aria-pressed="form.deshacer_horas === hours"
                @click="form.deshacer_horas = hours"
              >
                {{ hours === 1 ? '1 hora' : `${hours} horas` }}
              </button>
            </div>
          </div>
        </template>

        <template v-if="form.tipo === 'Área'">
          <Switch
            v-model="secondKey"
            label="Segunda firma arriba de un monto"
            data-autonomia-segunda
          />
          <template v-if="secondKey">
            <Field
              v-model="form.firma_doble_desde"
              type="money"
              :currency="page.moneda"
              label="Desde"
            />
            <Field
              v-model="form.segundo_firmante"
              type="select"
              label="La da"
              :options="[
                { value: '', label: 'Elige a alguien' },
                ...page.personas,
              ]"
            />
          </template>
          <Switch
            v-if="form.area === 'inventario'"
            :model-value="Boolean(form.enviar_a_proveedores)"
            label="Mandar pedidos a proveedores sin revisar"
            @update:model-value="(v) => (form.enviar_a_proveedores = v ? 1 : 0)"
          />
        </template>
        <template v-else>
          <p class="text-sm text-ink-gray-8" data-autonomia-cubre>
            {{ ruleScope }}
          </p>
          <Switch
            v-if="form.area === 'clientes' && sendKind"
            :model-value="Boolean(form.enviar_sin_revisar)"
            :label="sendKind.label"
            data-autonomia-envio
            @update:model-value="(v) => (form.enviar_sin_revisar = v ? 1 : 0)"
          />
        </template>
        <p v-if="formProblemText" role="alert" class="text-sm text-ink-red-7">
          {{ formProblemText }}
        </p>

        <template v-if="form.tipo === 'Área' && currentArea">
          <ul
            v-if="currentArea.reglas.length || sendRows.length"
            class="divide-y divide-outline-gray-1"
            aria-label="Reglas del área"
          >
            <li v-for="rule in currentArea.reglas" :key="rule.name">
              <ListRow
                :title="rule.titulo || rule.herramienta"
                :subtitle="rule.describe.split(': ').slice(1).join(': ')"
                :data-autonomia-regla="rule.name"
                @click="openRule(rule)"
              />
            </li>
            <li
              v-for="send in sendRows"
              :key="send.clave"
              class="flex min-h-12 items-center gap-2 py-1"
            >
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                send.etiqueta
              }}</span>
              <StatusChip
                :label="send.encendido ? 'Encendido' : 'Apagado'"
                :tone="send.encendido ? 'info' : 'neutral'"
              />
              <RouterLink
                v-if="send.donde"
                :to="send.donde"
                class="press min-h-11 content-center px-2 text-sm font-medium text-ink-gray-8 underline"
              >
                Cambiar
              </RouterLink>
            </li>
          </ul>
          <Button
            v-if="currentArea.key === 'clientes'"
            class="min-h-11"
            label="Confirmar apartados solo"
            data-autonomia-nueva-envio
            @click="newSendRule"
          />
        </template>
        <div
          v-if="form.tipo === 'Permiso' && form.name"
          class="flex justify-end"
        >
          <Button
            v-if="!confirmRemove"
            variant="ghost"
            class="min-h-11"
            icon-left="lucide-trash-2"
            label="Quitar"
            @click="confirmRemove = true"
          />
          <Button
            v-else
            class="min-h-11"
            theme="red"
            label="Quitar la regla"
            :loading="saving"
            @click="removeRule"
          />
        </div>
      </div>
      <template #actions>
        <Button
          class="min-h-11 flex-1"
          label="Cancelar"
          @click="editOpen = false"
        />
        <Button
          variant="solid"
          class="min-h-11 flex-1"
          label="Guardar"
          :loading="saving"
          :disabled="!page?.puede_firmar || Boolean(formProblemText)"
          data-autonomia-guardar
          @click="save()"
        />
      </template>
    </BottomSheet>

    <!-- The owner's signature: what widens, a reason, the password or a code. -->
    <BottomSheet
      v-if="sign"
      v-model:open="signOpen"
      title="Firma este cambio"
      @closed="sign = null"
    >
      <div class="space-y-3 pb-2" data-autonomia-firma>
        <ul class="flex flex-wrap gap-x-2" aria-label="Muelle hará más solo">
          <li v-for="what in sign.amplia" :key="what" :class="chipClass(true)">
            {{ what }}
          </li>
        </ul>
        <Field
          v-model="sign.motivo"
          type="textarea"
          :rows="2"
          label="Motivo"
          data-autonomia-motivo
        />
        <div
          v-if="ways.length > 1"
          class="flex flex-wrap gap-x-2"
          role="group"
          aria-label="Firmar con"
        >
          <button
            v-for="way in ways"
            :key="way"
            type="button"
            :class="chipClass(sign.way === way)"
            :aria-pressed="sign.way === way"
            @click="sign.way = way"
          >
            {{
              way === 'contraseña'
                ? 'Contraseña'
                : `Código por ${CODE_CHANNEL_LABEL[way]}`
            }}
          </button>
        </div>
        <p v-if="!ways.length" class="text-sm text-ink-red-7">
          Tu cuenta no tiene contraseña ni a dónde mandarte un código: pide a
          soporte de Muelle que agregue tu correo.
        </p>
        <Field
          v-if="sign.way === 'contraseña'"
          v-model="sign.password"
          type="password"
          label="Tu contraseña"
          autocomplete="current-password"
          data-autonomia-contrasena
        />
        <template v-else-if="sign.way">
          <Button
            class="min-h-11"
            :label="
              sign.sent
                ? 'Mandar otro código'
                : `Mandar código por ${CODE_CHANNEL_LABEL[sign.way]}`
            "
            :loading="sign.sending"
            @click="sendCode"
          />
          <Field
            v-if="sign.sent"
            v-model="sign.codigo"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            label="Código"
          />
        </template>
        <p v-if="sign.error" role="alert" class="text-sm text-ink-red-7">
          {{ sign.error }}
        </p>
      </div>
      <template #actions>
        <Button
          variant="solid"
          class="min-h-11 w-full"
          label="Firmar"
          :loading="saving"
          :disabled="!canSign"
          data-autonomia-firmar
          @click="signAndSave"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
  Segmented,
  StatusChip,
  Switch,
  chipClass,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { formatMoney } from '@/utils/display'
import { formatDay } from '@/utils/contactos'
import {
  API,
  CODE_CHANNEL_LABEL,
  STOPS,
  UNDO_HOURS,
  areaLine,
  capOptions,
  entryOf,
  formOf,
  formProblem,
  payloadOf,
  rowActions,
  signWays,
  stateChip,
} from '@/components/autonomia/autonomia'
import { useHechoSoloTaps } from '@/components/autonomia/hechoSoloTaps'

const CAPS = [
  { field: 'tope_accion', label: 'Por acción' },
  { field: 'tope_dia', label: 'Al día' },
  { field: 'tope_mes', label: 'Al mes' },
]
const route = useRoute()
const router = useRouter()
const page = ref(null)
const problem = ref('')
const busy = ref(false)
const tab = ref('reglas')
const done = ref([])
const form = ref(null)
const pristine = ref('')
const editOpen = ref(false)
const secondKey = ref(false)
const otherCap = ref('')
const confirmRemove = ref(false)
const saving = ref(false)
const sign = ref(null)
const signOpen = ref(false)

const doneCount = computed(
  () =>
    done.value.filter((r) => ['Aplicada', 'Parcial'].includes(r.estado)).length,
)
const currentArea = computed(() =>
  form.value ? page.value?.areas.find((a) => a.key === form.value.area) : null,
)
const editTitle = computed(() => {
  if (!form.value) return ''
  if (form.value.tipo === 'Permiso') return form.value.titulo || 'Regla'
  return currentArea.value?.label || form.value.area
})
const stopHelp = computed(
  () =>
    page.value?.niveles.find((n) => n.value === form.value?.nivel)?.help || '',
)
const dirty = computed(
  () =>
    Boolean(form.value) &&
    JSON.stringify([form.value, secondKey.value]) !== pristine.value,
)
const formProblemText = computed(() =>
  form.value ? formProblem(form.value, secondKey.value) : '',
)
const sendKind = computed(() =>
  page.value?.envios_cliente.find((e) => e.value === form.value?.herramienta),
)
const sendRows = computed(() =>
  currentArea.value?.key === 'clientes' ? page.value?.envios_apps || [] : [],
)
const ruleScope = computed(() => {
  const f = form.value
  if (!f) return ''
  const bits = Object.entries(f.alcance || {}).map(([k, v]) =>
    k === 'max_piezas' ? `hasta ${v} piezas` : String(v),
  )
  return bits.length ? `Cubre: ${bits.join(', ')}` : ''
})
const ways = computed(() => signWays(page.value?.firma))
const canSign = computed(() => {
  const s = sign.value
  if (!s || (s.motivo || '').trim().length < 8) return false
  if (s.way === 'contraseña') return Boolean(s.password)
  return Boolean(
    s.way && s.sent && String(s.codigo || '').replace(/\D/g, '').length === 6,
  )
})

async function load() {
  problem.value = ''
  try {
    const [state, hecho] = await Promise.all([
      call(`${API}estado`),
      call(`${API}hecho_solo`, { dias: 7 }),
    ])
    page.value = state
    done.value = taps.merge(hecho.rows)
  } catch (error) {
    problem.value = errorText(error, 'No pude leer lo que Muelle hace solo.')
  }
}

function openForm(rule, defaults) {
  form.value = formOf(rule, defaults)
  secondKey.value = form.value.firma_doble_desde > 0
  otherCap.value = ''
  confirmRemove.value = false
  pristine.value = JSON.stringify([form.value, secondKey.value])
  editOpen.value = true
}
const openArea = (area) => openForm(area.dial, { tipo: 'Área', area: area.key })
const openRule = (rule) => openForm(rule)
function newSendRule() {
  const kind = page.value.envios_cliente[0]
  openForm(null, {
    tipo: 'Permiso',
    area: 'clientes',
    herramienta: kind.value,
    titulo: kind.label,
    nivel: 4,
    enviar_sin_revisar: 1,
  })
}

function payload() {
  return payloadOf(form.value, secondKey.value)
}

async function save(extra = {}) {
  saving.value = true
  try {
    const got = await call(`${API}guardar`, {
      regla: extra.regla || payload(),
      ...extra.firma,
    })
    if (got.firma) {
      startSign(extra.regla || payload(), got.amplia)
      return
    }
    afterSave(got)
  } catch (error) {
    if (extra.firma && sign.value)
      sign.value.error = errorText(error, 'No se pudo firmar.')
    else toast.error(errorText(error, 'No se guardó.'))
  } finally {
    saving.value = false
  }
}

function afterSave(got) {
  editOpen.value = false
  signOpen.value = false
  const token = got.deshacer
  toast.success(
    got.diferida
      ? 'Firmado: la segunda firma se quita en 24 horas.'
      : 'Guardado',
    {
      duration: 8000,
      action: token
        ? { label: 'Deshacer', onClick: () => undoChange(token) }
        : undefined,
    },
  )
  load()
}

async function undoChange(token) {
  try {
    const got = await call(`${API}deshacer_cambio`, { token })
    // the rule changed since and taking it back adds up to more: signed like any widening
    if (got?.firma) {
      startSign(got.regla, got.amplia)
      return
    }
    toast.success('Quedó como estaba')
    load()
  } catch (error) {
    toast.error(errorText(error, 'Ya no se puede deshacer.'))
  }
}

function startSign(regla, amplia, mode = 'guardar') {
  const first = ways.value[0] || ''
  sign.value = reactive({
    regla,
    amplia: amplia || [],
    mode,
    motivo: '',
    way: first,
    password: '',
    codigo: '',
    sent: false,
    sending: false,
    error: '',
  })
  editOpen.value = false
  signOpen.value = true
}

async function sendCode() {
  const s = sign.value
  s.sending = true
  s.error = ''
  try {
    await call(`${API}pedir_codigo`, { canal: s.way })
    s.sent = true
  } catch (error) {
    s.error = errorText(error, 'No pude mandar el código.')
  } finally {
    s.sending = false
  }
}

async function signAndSave() {
  const s = sign.value
  const firma = {
    motivo: s.motivo,
    password: s.way === 'contraseña' ? s.password : '',
    codigo: s.way === 'contraseña' ? '' : s.codigo,
  }
  s.error = ''
  if (s.mode === 'reanudar') {
    saving.value = true
    try {
      await call(`${API}reanudar`, firma)
      signOpen.value = false
      toast.success('Las reglas volvieron a trabajar')
      load()
    } catch (error) {
      s.error = errorText(error, 'No se pudo firmar.')
    } finally {
      saving.value = false
    }
    return
  }
  await save({ regla: s.regla, firma })
}

async function togglePause(on) {
  if (!on) {
    startSign(null, ['reanudar'], 'reanudar')
    return
  }
  busy.value = true
  try {
    await call(`${API}pausar`)
    toast.success('En pausa: todo te lo pregunto')
    load()
  } catch (error) {
    toast.error(errorText(error, 'No se pudo pausar.'))
  } finally {
    busy.value = false
  }
}

async function removeRule() {
  saving.value = true
  try {
    const got = await call(`${API}quitar`, { name: form.value.name })
    if (got.firma)
      startSign({ name: form.value.name, estado: 'Retirada' }, got.amplia)
    else afterSave(got)
  } catch (error) {
    toast.error(errorText(error, 'No se quitó.'))
  } finally {
    saving.value = false
  }
}

// «Lo que hizo solo»: a tap answers on its row at once; the answer carries the
// row, and one quiet read of the areas («N esta semana», a rule sent back to
// Pregúntame) follows a run of taps.
const taps = useHechoSoloTaps({
  rows: done,
  reread: load,
  settle: readAreas,
  receipt(method, got) {
    // what the row cannot show: the rule went back to «Pregúntame»
    if (method === 'estuvo_mal')
      toast.success(got?.recibo || 'Anotado: te lo vuelvo a preguntar')
  },
})
async function readAreas() {
  try {
    page.value = await call(`${API}estado`)
  } catch {
    // the areas keep what they showed until the next read
  }
}

// A link from the round, the bot or a receipt opens what it names, on a clean
// address: a navigation closes the sheets that are open, so it goes first.
async function openEntry() {
  const entry = entryOf(route.query)
  if (!entry || !page.value) return
  await router.replace({ query: {} })
  try {
    if (entry.kind === 'hecho') tab.value = 'hecho'
    else if (entry.kind === 'area') {
      const area = page.value.areas.find((a) => a.key === entry.area)
      if (area) openArea(area)
    } else if (entry.kind === 'regla') {
      const rule = page.value.areas
        .flatMap((a) => [a.dial, ...a.reglas])
        .find((r) => r?.name === entry.name)
      if (rule) openForm(rule, {})
      if (rule && entry.nivel !== null) form.value.nivel = entry.nivel
    } else if (entry.kind === 'desde') {
      const got = await call(`${API}desde_accion`, { accion: entry.accion })
      openForm(null, got.regla)
    } else if (entry.kind === 'firmar') {
      const got = await call(`${API}borrador`, { token: entry.token })
      if (got.regla?.reanudar) startSign(null, ['reanudar'], 'reanudar')
      else startSign(got.regla, got.amplia)
    }
  } catch (error) {
    toast.error(errorText(error, 'Ese enlace ya no sirve.'))
  }
}

watch(page, (value, before) => {
  if (value && !before) openEntry()
})
load()
</script>
