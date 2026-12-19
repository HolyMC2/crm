<template>
  <ContactosLayout
    :segment="state.segment"
    :segments="segments"
    @select="selectSegment"
  >
    <!-- A phone's title is the shell bar's «Contactos»; create is the FAB. -->
    <Button
      v-if="isPhone && returnTo"
      :label="`Volver a ${returnLabel}`"
      :icon-left="LucideArrowLeft"
      variant="ghost"
      data-testid="contactos-return"
      @click="goToReturn(router, returnTo)"
    />
    <header v-if="!isPhone" class="c-page-heading">
      <div>
        <h1>{{ title }}</h1>
        <p>Personas, empresas y tu siguiente acción</p>
      </div>
      <!-- Opened from another screen (return_to): the way back, saved or not. -->
      <Button
        v-if="returnTo"
        :label="`Volver a ${returnLabel}`"
        :icon-left="LucideArrowLeft"
        variant="ghost"
        data-testid="contactos-return"
        @click="goToReturn(router, returnTo)"
      />
      <Button
        v-if="capabilities.create"
        label="Nuevo"
        :icon-left="LucidePlus"
        variant="solid"
        class="c-new"
        @click="newIdentity = true"
      />
    </header>
    <!-- Phone: the search pill opens the lists, the filters and the contacts
         opened lately (ui/SearchPanel, as in Tratos); closed, what narrows
         the list shows as removable chips. -->
    <SearchPanel
      v-if="isPhone"
      v-model:open="searchOpen"
      :query="state.q"
      placeholder="Buscar nombre, teléfono, correo o RFC"
      label="Buscar contactos"
      @update:query="(value) => (state.q = value)"
    >
      <template #trailing>
        <Button
          class="c-mobile-actions-toggle size-11 rounded-full"
          variant="ghost"
          :icon="LucideEllipsisVertical"
          aria-label="Más acciones de Contactos"
          :aria-expanded="mobileActions"
          @click="mobileActions = !mobileActions"
        />
      </template>
      <template v-if="phoneChips.length" #active>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="chip in phoneChips"
            :key="chip.key"
            type="button"
            :class="chipClass(true)"
            :data-chip="chip.key"
            :aria-label="`Quitar filtro ${chip.label}`"
            @click="chip.remove()"
          >
            {{ chip.label }}
            <span class="lucide-x size-3 flex-none" aria-hidden="true" />
          </button>
        </div>
      </template>
      <RecentPicks
        v-if="!state.q"
        :picks="recentContacts.picks.value"
        @pick="openRecent"
        @clear="recentContacts.clear()"
      />
      <ChipGroup
        label="Lista"
        :options="segmentOptions"
        :model-value="state.segment"
        :clear-value="state.segment"
        :max="7"
        testid="contactos-list"
        @update:model-value="
          (value) => value !== state.segment && selectSegment(value)
        "
      />
      <template v-if="state.segment !== 'followups'">
        <ChipGroup
          label="Tipo"
          :options="[
            { value: 'person', label: 'Personas' },
            { value: 'company', label: 'Empresas' },
          ]"
          :model-value="state.filters.kind || ''"
          @update:model-value="(value) => setFilter('kind', value)"
        />
        <ChipGroup
          label="Rol"
          :options="[
            { value: 'customer', label: 'Cliente' },
            { value: 'supplier', label: 'Proveedor' },
          ]"
          :model-value="state.filters.role || ''"
          @update:model-value="(value) => setFilter('role', value)"
        />
        <ChipGroup
          label="Datos"
          multiple
          :options="[
            { value: 'missing_phone', label: 'Sin teléfono' },
            { value: 'disabled', label: 'Deshabilitados' },
          ]"
          :model-value="
            ['missing_phone', 'disabled'].filter((key) => state.filters[key])
          "
          @update:model-value="setFlags"
        />
        <button
          type="button"
          :class="chipClass(filtersOpen)"
          data-contactos-more-filters
          @click="openMoreFilters"
        >
          <LucideFunnel class="size-3.5" aria-hidden="true" />
          Más filtros
        </button>
      </template>
    </SearchPanel>
    <div v-if="!isPhone" class="c-toolbar">
      <FormControl
        v-if="state.segment !== 'followups'"
        ref="searchControl"
        v-model="state.q"
        data-list-search
        class="c-search"
        type="text"
        :placeholder="
          isPhone ? 'Buscar contactos' : 'Buscar nombre, teléfono, correo o RFC'
        "
        aria-label="Buscar contactos"
      />
      <Button
        v-if="state.segment !== 'followups' && !isPhone"
        label="Filtros"
        :icon-left="LucideFunnel"
        @click="filtersOpen = !filtersOpen"
      />
      <!-- The list's bolt: saved Vistas, «Guardar como vista», Personalizar. -->
      <AccionesMenu
        :groups="desktopActions"
        subtitle="Contactos"
        @pick="onDesktopAction"
      />
    </div>
    <!-- Wider screens: the lists as chips (no side column). -->
    <ChipGroup
      v-if="!isPhone"
      class="c-list-chips"
      label=""
      aria-label="Listas"
      :options="listChips"
      :model-value="state.segment"
      :clear-value="state.segment"
      testid="contactos-list"
      @update:model-value="
        (value) => value !== state.segment && selectSegment(value)
      "
    />
    <div v-if="mobileActions" class="c-mobile-actions">
      <Button
        v-if="state.segment !== 'followups'"
        label="Guardar segmento"
        :icon-left="LucideBookmark"
        @click="openFromMobileMenu('segment')"
      /><Button
        label="Personalizar"
        :icon-left="LucideSlidersVertical"
        @click="openFromMobileMenu('customize')"
      /><Button
        v-if="canImport"
        label="Importar clientes"
        data-testid="contactos-importar"
        @click="router.push('/contactos/importar')"
      >
        <template #prefix>
          <span class="lucide-upload size-4" aria-hidden="true" />
        </template> </Button
      ><Button
        v-if="capabilities.manager"
        label="En los teléfonos"
        data-testid="contactos-telefonos"
        @click="router.push('/contactos/telefonos')"
      >
        <template #prefix>
          <span class="lucide-smartphone size-4" aria-hidden="true" />
        </template> </Button
      ><Button
        v-if="capabilities.manager"
        label="Importar del teléfono"
        data-testid="contactos-importar-telefono"
        @click="router.push('/contactos/importar/telefono')"
      >
        <template #prefix>
          <span class="lucide-contact size-4" aria-hidden="true" />
        </template> </Button
      ><Button
        v-if="canImportHistory"
        label="Importar de Intercom o Freshdesk"
        data-testid="contactos-importar-historial"
        @click="router.push('/contactos/importar/historial')"
      >
        <template #prefix>
          <span class="lucide-messages-square size-4" aria-hidden="true" />
        </template>
      </Button>
    </div>
    <div
      v-if="filtersOpen && state.segment !== 'followups'"
      class="c-filter-panel"
    >
      <FormControl
        v-model="state.filters.kind"
        type="select"
        label="Tipo"
        :options="[
          { label: 'Todos', value: '' },
          { label: 'Personas', value: 'person' },
          { label: 'Empresas', value: 'company' },
        ]"
      />
      <FormControl
        v-model="state.filters.role"
        type="select"
        label="Rol"
        :options="[
          { label: 'Todos', value: '' },
          { label: 'Cliente', value: 'customer' },
          { label: 'Proveedor', value: 'supplier' },
        ]"
      />
      <FormControl v-model="state.filters.tags" label="Etiqueta del origen" />
      <FormControl
        v-model="state.filters.missing_phone"
        type="checkbox"
        label="Sin teléfono"
      />
      <FormControl
        v-model="state.filters.disabled"
        type="checkbox"
        label="Deshabilitados"
      />
      <div
        v-if="extraFilterFields.length"
        class="c-extra-filter"
        data-filter="extra"
      >
        <FormControl
          v-model="extraFilter.field"
          type="select"
          :label="__('More details')"
          :options="[
            { label: __('Choose a detail'), value: '' },
            ...extraFilterFields.map((field) => ({
              label: field.label,
              value: field.fieldname,
            })),
          ]"
          data-input="extra-field"
        />
        <template v-if="extraFilterField">
          <FormControl
            v-if="extraFilterField.kind === 'list'"
            v-model="extraFilter.value"
            type="select"
            :label="__('Is')"
            :options="[
              { label: __('Choose an option'), value: '' },
              ...extraFilterField.options.map((option) => ({
                label: option,
                value: option,
              })),
            ]"
            data-input="extra-value"
          />
          <FormControl
            v-else-if="extraFilterField.kind === 'check'"
            v-model="extraFilter.value"
            type="select"
            :label="__('Is')"
            :options="[
              { label: __('Choose'), value: '' },
              { label: __('Yes'), value: '1' },
              { label: __('No'), value: '0' },
            ]"
            data-input="extra-value"
          />
          <FormControl
            v-else-if="extraFilterField.kind === 'text'"
            v-model="extraFilter.value"
            :label="__('Contains')"
            data-input="extra-value"
          />
          <template v-else
            ><FormControl
              v-model="extraFilter.from"
              :type="extraFilterField.kind === 'date' ? 'date' : 'number'"
              :label="__('From')"
              data-input="extra-from" /><FormControl
              v-model="extraFilter.to"
              :type="extraFilterField.kind === 'date' ? 'date' : 'number'"
              :label="__('Up to')"
              data-input="extra-to"
          /></template>
          <Button
            :label="__('Add filter')"
            :disabled="!extraFilterClauses.length"
            data-act="add-extra-filter"
            @click="addExtraFilter"
          />
        </template>
      </div>
      <Button label="Limpiar filtros" @click="clearFilters" />
      <Button
        v-if="legacyReview"
        label="Aplicar este alcance revisado"
        variant="solid"
        @click="applyLegacyReview"
      />
    </div>
    <div
      v-if="activeFilters.length && state.segment !== 'followups' && !isPhone"
      class="c-filter-chips"
    >
      <button
        v-for="chip in activeFilters"
        :key="chip.key"
        :data-chip="chip.key"
        @click="removeChip(chip)"
      >
        {{ chip.label }} <span aria-hidden="true">×</span></button
      ><Button label="Limpiar" variant="ghost" @click="clearFilters" />
    </div>
    <div v-if="legacyBlocked" class="c-recovery" role="alert">
      <strong>Esta vista guardada necesita revisión.</strong>
      <p>
        Sus filtros anteriores no se pueden trasladar con seguridad a esta
        lista. La búsqueda permanece detenida para conservar el alcance.
      </p>
      <div class="c-actions">
        <Button
          label="Editar filtros y revisar alcance"
          @click="reviewLegacy"
        /><Button label="Abrir todos explícitamente" @click="discardLegacy" />
      </div>
    </div>
    <RecoveryMessage
      :error="error || bootError"
      action="ver el directorio de Contactos"
      :on-action="runListGuard"
      :guard-codes="['field_retired']"
      @retry="retry"
    />
    <div v-if="loading" class="c-loading" role="status">Buscando…</div>
    <div ref="scroller" class="c-list-scroll" @scroll="remember">
      <template v-if="state.segment === 'followups'">
        <article
          v-for="task in taskRows"
          :key="task.name"
          data-key-row
          class="c-task-row"
        >
          <div>
            <span
              class="c-due"
              :class="{ overdue: dueLabel(task, boot?.today) === 'Vencido' }"
              >{{ dueLabel(task, boot?.today) }}</span
            >
            <h3>{{ plainText(task.description) }}</h3>
            <p>
              {{ formatDay(task.date || task.due_date) || 'Sin fecha' }} ·
              {{ task.reference_label || task.reference_name }}
            </p>
          </div>
          <div class="c-actions">
            <Button
              label="Abrir registro"
              data-row-link
              @click="openTask(task)"
            /><Button label="Hecho y siguiente" @click="completeTask(task)" />
          </div>
        </article>
      </template>
      <!-- Phone rows: a contacts-app list — initials, the name, one way to
           reach them; no chip, no ID, no «Sin canal». -->
      <div v-else-if="isPhone" data-testid="contactos-phone-list">
        <ListRow
          v-for="row in rows"
          :key="row.source + ':' + row.name"
          data-key-row
          :avatar="row.source === 'address' ? undefined : row.title || ''"
          :icon="row.source === 'address' ? 'lucide-map-pin' : undefined"
          :title="row.title || row.name"
          :subtitle="rowLine(row)"
          :selected="state.selected === row.source + ':' + row.name"
          :data-fresh="live.fresh.value.has(rowKey(row)) || undefined"
          @click="openRow(row)"
        />
        <button
          v-if="hasMore && rows.length"
          type="button"
          class="flex min-h-12 w-full items-center justify-center text-base-medium text-ink-gray-8"
          :disabled="loadingMore"
          data-testid="contactos-load-more"
          @click="loadMore"
        >
          {{ loadingMore ? 'Cargando…' : 'Cargar más' }}
        </button>
        <div v-if="rows.length" class="h-20" aria-hidden="true" />
      </div>
      <template v-else>
        <div v-if="rows.length" class="c-list-head" :style="gridStyle">
          <span>Nombre</span
          ><span v-if="shown.includes('roles')">Tipo / roles</span
          ><span v-if="shown.includes('phone')">Teléfono / correo</span
          ><span v-if="shown.includes('company')">Empresa</span
          ><span v-if="shown.includes('next')">Próxima acción</span>
        </div>
        <button
          v-for="row in rows"
          :key="row.source + ':' + row.name"
          data-key-row
          :data-row-current="
            state.selected === row.source + ':' + row.name || undefined
          "
          :data-fresh="live.fresh.value.has(rowKey(row)) || undefined"
          class="c-contact-row"
          :class="{
            compact: state.density === 'compact',
            selected: state.selected === row.source + ':' + row.name,
          }"
          :style="gridStyle"
          @click="openRow(row)"
          @pointerenter="hoverRow(row, $event)"
          @pointerleave="hoverRow(null)"
          @pointerdown="prefetchRecord(row)"
        >
          <!-- Grey initials, as every shell avatar; a company's is square. A
               name with no letter to take («_Test») keeps the icon. -->
          <span class="c-row-identity"
            ><span
              class="c-avatar"
              :class="{ company: row.kind === 'company' }"
              aria-hidden="true"
              ><template
                v-if="
                  row.source !== 'address' && initials(row.title || row.name)
                "
                >{{ initials(row.title || row.name) }}</template
              ><Icon
                v-else
                :icon="
                  row.source === 'address'
                    ? 'map-pin'
                    : row.kind === 'company'
                      ? 'briefcase'
                      : 'user'
                "
                class="h-4 w-4" /></span
            ><span
              ><strong>{{ row.title || row.name }}</strong
              ><small v-if="row.subtitle || row.fields?.designation">{{
                row.subtitle || row.fields?.designation
              }}</small
              ><span v-if="tags(row).length" class="c-tags"
                ><span v-for="tag in tags(row)" :key="tag">{{
                  tag
                }}</span></span
              ></span
            ></span
          >
          <!-- An empty cell stays empty: no «Sin canal», no «—». -->
          <span v-if="shown.includes('roles')" class="c-row-roles">{{
            roleLabel(row) || identityTypeLabel(row)
          }}</span>
          <span v-if="shown.includes('phone')" class="c-row-channel">{{
            row.fields?.mobile_no ||
            row.fields?.phone ||
            row.fields?.email_id ||
            ''
          }}</span>
          <span v-if="shown.includes('company')" class="c-row-company">{{
            row.fields?.company_name || row.fields?.organization || ''
          }}</span>
          <!-- The follow-up itself: what and when, red only when overdue.
               «Añadir seguimiento» on every row said nothing. -->
          <span v-if="shown.includes('next')" class="c-row-next"
            ><template v-if="row.next_followup"
              ><span>{{
                row.next_followup.description || row.next_action?.label
              }}</span
              ><small
                :class="{ overdue: row.next_followup.overdue }"
                data-followup-when
                >{{ followupWhen(row.next_followup, boot?.today) }}</small
              ></template
            ><template v-else-if="row.next_action?.type === 'followups'">{{
              row.next_action.label
            }}</template></span
          >
        </button>
      </template>
      <div v-if="!loading && !shownRows.length && !error" class="c-empty">
        <LucideUsers class="h-8 w-8" />
        <h2>
          {{
            state.q || activeFilters.length
              ? 'No encontramos coincidencias'
              : state.segment === 'followups'
                ? 'Tus pendientes están al día'
                : 'Aún no hay contactos en esta lista'
          }}
        </h2>
        <p>
          {{
            state.q
              ? 'Prueba otro nombre o un canal secundario.'
              : 'Crea un registro o cambia de lista para continuar.'
          }}
        </p>
        <div class="c-actions">
          <Button label="Limpiar filtros" @click="clearSearch" /><Button
            v-if="canImport && !state.q && !activeFilters.length"
            label="Importar clientes"
            @click="router.push('/contactos/importar')"
          /><Button
            v-if="capabilities.create && !isPhone"
            label="Nuevo contacto"
            variant="solid"
            @click="newIdentity = true"
          />
        </div>
      </div>
      <!-- Done and cancelled work folds away under the open list (Tasks). -->
      <template
        v-if="state.segment === 'followups' && (doneShown.length || doneMore)"
      >
        <button
          type="button"
          class="c-task-fold"
          :aria-expanded="doneOpen"
          data-testid="followups-done-toggle"
          @click="doneOpen = !doneOpen"
        >
          <Icon
            :icon="doneOpen ? 'chevron-down' : 'chevron-right'"
            class="h-4 w-4"
          />
          Completados ({{ doneShown.length }}{{ doneMore ? '+' : '' }})
        </button>
        <template v-if="doneOpen">
          <article
            v-for="task in doneShown"
            :key="task.name"
            class="c-task-row text-ink-gray-6"
            data-testid="followup-done-row"
          >
            <div>
              <h3>{{ plainText(task.description) }}</h3>
              <p>
                {{ task.status === 'Cancelled' ? 'Cancelado' : 'Completado' }} ·
                {{ formatDay(task.date || task.due_date) || 'Sin fecha' }} ·
                {{ task.reference_label || task.reference_name }}
              </p>
            </div>
            <div class="c-actions">
              <Button label="Abrir registro" @click="openTask(task)" />
            </div>
          </article>
        </template>
      </template>
    </div>
    <Fab
      v-if="isPhone && capabilities.create"
      label="Nuevo contacto"
      @click="newIdentity = true"
    />
    <footer
      v-if="!isPhone || state.segment === 'followups'"
      class="c-pagination"
    >
      <span
        >{{ rows.length }} registros en esta página{{
          partial ? ' · Resultados parciales' : ''
        }}</span
      >
      <div class="c-actions">
        <Button
          label="Anterior"
          :disabled="!state.cursorStack.length || loading"
          @click="previousPage"
        /><Button
          label="Siguiente"
          :disabled="!hasMore || loading"
          @click="nextPage"
        />
      </div>
    </footer>
    <IdentityEditor
      v-if="newIdentity"
      v-model="newIdentity"
      :defaults="createDefaults"
      @saved="created"
    />
    <Dialog v-model="segmentOpen" title="Guardar segmento"
      ><template #default
        ><div class="c-editor">
          <FormControl v-model="segmentTitle" label="Nombre *" /><FormControl
            v-model="segmentVisibility"
            type="select"
            label="Visibilidad"
            :options="
              capabilities.manager
                ? [
                    { label: 'Solo yo', value: 'Private' },
                    { label: 'Equipo', value: 'Team' },
                  ]
                : [{ label: 'Solo yo', value: 'Private' }]
            "
          />
          <p>
            El segmento conserva la búsqueda y los filtros. Cada persona ve
            únicamente sus registros autorizados.
          </p>
          <RecoveryMessage :error="segmentError" @retry="saveSegment" /><Button
            label="Guardar segmento"
            variant="solid"
            :disabled="!segmentTitle.trim()"
            @click="saveSegment"
          /></div></template
    ></Dialog>
    <Dialog v-model="customize" title="Personalizar Contactos" size="lg"
      ><template #default
        ><div class="c-editor">
          <h3>Tus preferencias</h3>
          <FormControl
            v-model="state.density"
            type="select"
            label="Densidad"
            :options="[
              { label: 'Compacta', value: 'compact' },
              { label: 'Cómoda', value: 'comfortable' },
            ]"
          /><label
            v-for="column in availableColumns"
            :key="column.value"
            class="c-candidate"
            ><input
              v-model="state.columns"
              type="checkbox"
              :value="column.value"
            />{{ column.label }}</label
          >
          <template v-if="capabilities.manager"
            ><h3>Configuración de la tienda</h3>
            <p>
              Ordena las secciones disponibles. Los permisos de cada registro se
              conservan.
            </p>
            <NativeLinkField
              v-model="configurationCountry"
              doctype="Country"
              label="País de la tienda para teléfonos" />
            <p>
              La acción principal prioriza tus pendientes vencidos y próximos.
              Si no hay pendientes, permite añadir uno.
            </p>
            <div
              v-for="(section, index) in sectionOrder"
              :key="section"
              class="c-order-row"
            >
              <span>{{ sectionLabels[section] || section }}</span
              ><Button
                :icon="LucideArrowUp"
                :aria-label="`Subir ${sectionLabels[section] || section}`"
                :disabled="index === 0"
                @click="moveSection(index, -1)"
              /><Button
                :icon="LucideArrowDown"
                :aria-label="`Bajar ${sectionLabels[section] || section}`"
                :disabled="index === sectionOrder.length - 1"
                @click="moveSection(index, 1)"
              />
            </div>
            <RecoveryMessage
              :error="configError"
              @retry="saveConfiguration" /><Button
              label="Guardar configuración de tienda"
              @click="saveConfiguration" /></template
          ><ExtraFieldsSettings
            v-if="capabilities.fields?.define"
            @changed="reloadBoot"
          /><template v-else-if="capabilities.manager"
            ><h3>{{ __('Client fields') }}</h3>
            <p class="c-muted" data-hint="fields-owner-only">
              {{
                capabilities.fields?.reason ||
                __('Only the owner adds or retires fields.')
              }}
              {{
                __(
                  'From a cliente, «Add field» sends them the request; from here you can copy it.',
                )
              }}
            </p>
            <Button
              :label="__('Copy request')"
              data-act="copy-fields-request"
              @click="copyFieldsRequest"
            /><span v-if="fieldsRequestCopied" role="status">{{
              __('Request copied. Send it to the owner.')
            }}</span></template
          ><Button
            label="Listo"
            variant="solid"
            @click="customize = false"
          /></div></template
    ></Dialog>
  </ContactosLayout>
</template>
<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { call } from 'frappe-ui'
import { useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import ContactosLayout from '@/components/contactos/ContactosLayout.vue'
import { Fab, ListRow } from '@/components/ui'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import AccionesMenu from '@/components/documentos/AccionesMenu.vue'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import SearchPanel from '@/components/ui/SearchPanel.vue'
import { chipClass } from '@/components/ui/chipClass'
import { useRecentPicks } from '@/composables/useRecentPicks'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { focusSearch, useListKeys } from '@/composables/pageKeys'
import IdentityEditor from '@/components/contactos/IdentityEditor.vue'
import NativeLinkField from '@/components/contactos/NativeLinkField.vue'
import RecoveryMessage from '@/components/contactos/RecoveryMessage.vue'
import ExtraFieldsSettings from '@/components/contactos/ExtraFieldsSettings.vue'
import {
  contactosApi,
  contactosReadKey,
  contactosReads,
  personalizarApi,
  prefetchRecord,
  useContactosBootstrap,
  useFollowupTaps,
  useRequestIds,
} from '@/composables/useContactos'
import { useLiveList } from '@/composables/liveList'
import { listKey, readCachedList, writeCachedList } from '@/utils/listCache'
import {
  clauseLabel,
  extraClauses,
  isExtraClause,
  requestText,
  sectionOrderFor,
} from '@/utils/extraFields'
import {
  contactScope,
  contactStorage,
  enterContactScope,
  loadContactState,
  saveContactState,
  contactoRoute,
  dueLabel,
  formatDay,
  followupWhen,
  contactColumns,
  sourceSlug,
  sourceLabel,
  legacyFilters,
  identityTypeLabel,
  identityPrefill,
  segmentScope,
  saveSegmentScope,
} from '@/utils/contactos'
import { safeReturn } from '@/composables/useCompras'
import { ADDON_APP, hasApp } from '@/utils/crmCapabilities'
import { goToReturn } from '@/utils/atencion'
import Icon from '@/components/Icon.vue'
import { initials } from '@/components/ui/host'
import LucideSlidersVertical from '~icons/lucide/sliders-vertical'
import LucideArrowLeft from '~icons/lucide/arrow-left'
import LucidePlus from '~icons/lucide/plus'
import LucideFunnel from '~icons/lucide/funnel'
import LucideBookmark from '~icons/lucide/bookmark'
import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical'
import LucideUsers from '~icons/lucide/users'
import LucideArrowUp from '~icons/lucide/arrow-up'
import LucideArrowDown from '~icons/lucide/arrow-down'
const route = useRoute(),
  router = useRouter(),
  scope = contactScope()
// Another screen asked for a new contact (?create=1): its name, number and role filled in,
// and its way back (return_to) once saved.
const createDefaults = computed(() =>
  route.query.create ? identityPrefill(route.query) : {},
)
const returnTo = computed(() => safeReturn(route.query.return_to))
const returnLabel = computed(() =>
  typeof route.query.return_label === 'string' && route.query.return_label
    ? route.query.return_label.slice(0, 40)
    : 'la pantalla anterior',
)
const storage = contactStorage()
enterContactScope(storage, scope)
const saved = loadContactState(storage, scope, 'list')
const state = reactive({
  q: '',
  segment: 'all',
  filters: {},
  cursor: null,
  cursorStack: [],
  selected: '',
  scrollTop: 0,
  density: 'compact',
  columns: ['roles', 'phone', 'company', 'next'],
  ...saved,
})
if (route.query.segment) state.segment = String(route.query.segment)
if (route.query.q) state.q = String(route.query.q)
const legacyBlocked = ref(false),
  legacyReview = ref(false)
const mobileActions = ref(false)
const hydratedSegment = ref(null)
const legacySource =
  route.query.legacy_source ||
  route.query.source ||
  (state.segment === 'companies' ? 'organization' : 'contact')
if (route.query.filters) {
  const translation = legacyFilters(route.query.filters, legacySource)
  if (translation.unsupported) legacyBlocked.value = true
  else state.filters = { ...state.filters, ...translation.filters }
}
if (
  route.query.legacy_view &&
  !['list', 'List'].includes(String(route.query.legacy_view))
)
  legacyBlocked.value = true
const {
  boot,
  error: bootError,
  capabilities,
  reload: reloadBoot,
  ensure: ensureBoot,
} = useContactosBootstrap()
const rows = ref([]),
  error = ref(null),
  loading = ref(false),
  hasMore = ref(false),
  nextCursor = ref(null),
  partial = ref(false),
  filtersOpen = ref(false),
  newIdentity = ref(false),
  customize = ref(false),
  scroller = ref(null),
  searchControl = ref(null),
  segmentOpen = ref(false),
  segmentTitle = ref(''),
  segmentVisibility = ref('Private'),
  segmentError = ref(null),
  configError = ref(null),
  sectionOrder = ref([]),
  configurationCountry = ref('')
const { id } = useRequestIds('list-operations')
// «Mis pendientes»: «Hecho y siguiente» answers on the tap and opens the next
// one; done and cancelled ones fold under «Completados (n)» at the list's foot.
const taps = useFollowupTaps({
  key: 'list-operations',
  settle: () => {
    if (state.segment === 'followups') fetchRows(true)
  },
})
const doneTasks = ref([]),
  doneMore = ref(false),
  doneOpen = ref(false)
const taskRows = computed(() =>
  state.segment === 'followups' ? taps.open(rows.value) : [],
)
const doneShown = computed(() => taps.done(doneTasks.value))
const shownRows = computed(() =>
  state.segment === 'followups' ? taskRows.value : rows.value,
)
let doneGeneration = 0
async function loadDone() {
  const own = ++doneGeneration
  const from = taps.readFrom()
  try {
    const pages = await Promise.all(
      ['Closed', 'Cancelled'].map((status) =>
        contactosReads.load(
          contactosReadKey('list_followups', { status }),
          () => contactosApi('list_followups', { status }),
        ),
      ),
    )
    if (own !== doneGeneration) return
    doneTasks.value = pages
      .flatMap((page) => (page.available === false ? [] : page.rows || []))
      .sort((a, b) =>
        String(b.modified || '').localeCompare(String(a.modified || '')),
      )
    doneMore.value = pages.some((page) => page.has_more)
    taps.painted('done', from)
  } catch {
    // The open list is what the worker acts on; a failed history stays folded.
    if (own === doneGeneration) doneTasks.value = []
  }
}
// Keyboard standard: / and Ctrl+Shift+K search, j/k rows, Enter opens, c new.
useListKeys({
  page: 'contactos',
  search: () => focusSearch(),
  rows: true,
  open: true,
  create: () => {
    newIdentity.value = true
  },
  when: {
    search: () => state.segment !== 'followups',
    create: () => !!capabilities.value?.create,
  },
})
// «Importar clientes»: the sheet importer, for who may add customers.
const canImport = computed(
  () => !!capabilities.value?.sources?.customer?.create,
)
// «Importar de Intercom o Freshdesk» belongs to the marketing app; the server decides who may.
const canImportHistory = computed(
  () => !!capabilities.value?.manager && hasApp(ADDON_APP),
)
const segments = computed(
  () => boot.value?.segments?.rows || boot.value?.segments || [],
)
const names = {
  all: 'Todos los contactos',
  people: 'Personas',
  companies: 'Empresas',
  customers: 'Clientes',
  suppliers: 'Proveedores',
  followups: 'Mis pendientes',
  addresses: 'Direcciones',
}
const title = computed(
  () =>
    names[state.segment] ||
    segments.value.find((s) => s.name === state.segment)?.title ||
    'Contactos',
)
// Wider screens: the built-in lists as chips; saved ones are Vistas behind the bolt.
const listChips = computed(() => [
  { value: 'all', label: 'Todos' },
  ...Object.entries(names)
    .filter(([value]) => value !== 'all')
    .map(([value, label]) => ({ value, label })),
  { value: 'duplicates', label: 'Posibles duplicados' },
])
const desktopActions = computed(() =>
  [
    segments.value.length && {
      key: 'vistas',
      title: 'Vistas',
      items: segments.value.map((s) => ({
        key: `vista:${s.name}`,
        label: s.title || s.name,
        icon: ['team', 'Team'].includes(s.visibility)
          ? 'lucide-users'
          : 'lucide-bookmark',
        hint: state.segment === s.name ? 'La que ves ahora' : '',
        allowed: true,
      })),
    },
    {
      key: 'lista',
      title: 'Esta lista',
      items: [
        state.segment !== 'followups' && {
          key: 'guardar',
          label: 'Guardar como vista',
          icon: 'lucide-bookmark-plus',
          hint: 'Conserva la búsqueda y los filtros',
          allowed: true,
        },
        {
          key: 'personalizar',
          label: 'Personalizar',
          icon: 'lucide-sliders-vertical',
          hint: 'Columnas y secciones de la ficha',
          allowed: true,
        },
        // «Importar clientes» from the owner's sheet (the phone's «⋮» has it too).
        canImport.value && {
          key: 'importar',
          label: 'Importar clientes',
          icon: 'lucide-upload',
          hint: 'Desde el Excel que ya tienes',
          allowed: true,
        },
        // «Importar del teléfono»: a phone's contacts that Contactos lacks.
        capabilities.value?.manager && {
          key: 'importar-telefono',
          label: 'Importar del teléfono',
          icon: 'lucide-contact',
          hint: 'Los contactos guardados en un celular',
          allowed: true,
        },
        // Customers and conversations from the service the shop used before.
        canImportHistory.value && {
          key: 'importar-historial',
          label: 'Importar de Intercom o Freshdesk',
          icon: 'lucide-messages-square',
          hint: 'Clientes y lo que se habló con ellos',
          allowed: true,
        },
        // «Contactos en los teléfonos»: the owner or encargado sets it up.
        capabilities.value?.manager && {
          key: 'telefonos',
          label: 'En los teléfonos',
          icon: 'lucide-smartphone',
          hint: 'Quién llama, en los teléfonos de la tienda',
          allowed: true,
        },
      ].filter(Boolean),
    },
  ].filter(Boolean),
)
function onDesktopAction({ key }) {
  if (key.startsWith('vista:')) selectSegment(key.slice(6))
  else if (key === 'guardar') segmentOpen.value = true
  else if (key === 'personalizar') customize.value = true
  else if (key === 'importar') router.push('/contactos/importar')
  else if (key === 'importar-telefono')
    router.push('/contactos/importar/telefono')
  else if (key === 'importar-historial')
    router.push('/contactos/importar/historial')
  else if (key === 'telefonos') router.push('/contactos/telefonos')
}
const segmentOptions = computed(() => [
  ...Object.entries(names).map(([value, label]) => ({ value, label })),
  { value: 'duplicates', label: 'Posibles duplicados' },
  ...segments.value.map((s) => ({ value: s.name, label: s.title || s.name })),
])
const availableColumns = [
  { value: 'roles', label: 'Tipo / roles' },
  { value: 'phone', label: 'Teléfono / correo' },
  { value: 'company', label: 'Empresa' },
  { value: 'next', label: 'Próxima acción' },
]
const sectionLabels = {
  identity: 'Datos',
  followups: 'Pendientes',
  notes: 'Notas',
  addresses: 'Direcciones',
  relations: 'Relaciones',
  activity: 'Actividad',
  overview: 'Resumen',
  documents: 'Documentos',
  repairs: 'Reparaciones',
  conversations: 'Conversaciones',
  campaigns: 'Campañas',
  connections: 'Conexiones',
  storefront: 'Tienda',
  saldo: 'Saldo',
  extra: __('More details'),
}
// The table keeps the columns its own width holds (contactColumns).
const { width: listWidth } = useElementSize(scroller)
const shown = computed(() => contactColumns(state.columns, listWidth.value))
const gridStyle = computed(() => ({
  gridTemplateColumns: [
    'minmax(190px, 2fr)',
    ...shown.value.map((v) =>
      v === 'roles' ? 'minmax(100px, 1fr)' : 'minmax(130px, 1fr)',
    ),
  ].join(' '),
}))
const activeFilters = computed(() =>
  Object.entries(state.filters)
    .filter(([, value]) => !!value)
    .flatMap(([key, value]) => {
      if (key !== 'native_filters')
        return [
          {
            key,
            label:
              key === 'source'
                ? `Origen: ${sourceLabel(value)}`
                : ({
                    kind: 'Tipo',
                    role: 'Rol',
                    tags: 'Etiqueta',
                    missing_phone: 'Sin teléfono',
                    disabled: 'Deshabilitados',
                  }[key] || key) +
                  (typeof value === 'string' ? `: ${value}` : ''),
          },
        ]
      // «Más datos» clauses read like the record («Talla: M»), one chip each.
      const clauses = Array.isArray(value) ? value : []
      const others = clauses.filter((clause) => !isExtraClause(clause))
      return [
        ...clauses.filter(isExtraClause).map((clause) => ({
          key: `native:${JSON.stringify(clause)}`,
          clause,
          label: clauseLabel(clause, boot.value?.extra_fields),
        })),
        ...(others.length
          ? [{ key, label: `Filtros de origen: ${others.length}` }]
          : []),
      ]
    }),
)
// «Más datos» filter row: the clientes' extra fields this person may read.
const extraFilter = reactive({ field: '', value: '', from: '', to: '' })
// Only on lists of clientes (or any list not already scoped to another source),
// and only fields of a kind the row can filter.
const extraFilterFields = computed(() =>
  ['suppliers', 'addresses', 'followups'].includes(state.segment) ||
  (state.filters.source && state.filters.source !== 'customer')
    ? []
    : (boot.value?.extra_fields || []).filter((field) => field.kind),
)
const extraFilterField = computed(() =>
  extraFilterFields.value.find(
    (field) => field.fieldname === extraFilter.field,
  ),
)
const extraFilterClauses = computed(() =>
  extraClauses(extraFilterField.value, extraFilter),
)
watch(
  () => extraFilter.field,
  () => Object.assign(extraFilter, { value: '', from: '', to: '' }),
)
function addExtraFilter() {
  const clauses = extraFilterClauses.value
  if (!clauses.length) return
  const kept = (state.filters.native_filters || []).filter(
    (clause) => clause[0] !== extraFilter.field,
  )
  // Contactos filters a source's own fields: these live on Clientes.
  state.filters = {
    ...state.filters,
    source: 'customer',
    native_filters: [...kept, ...clauses],
  }
  Object.assign(extraFilter, { field: '', value: '', from: '', to: '' })
}
function removeClauses(test) {
  const remaining = (state.filters.native_filters || []).filter(
    (clause) => !test(clause),
  )
  const next = { ...state.filters }
  if (remaining.length) next.native_filters = remaining
  else {
    delete next.native_filters
    if (next.source === 'customer') delete next.source
  }
  state.filters = next
}
function removeChip(chip) {
  if (chip.clause) return removeClauses((clause) => clause === chip.clause)
  if (chip.key === 'native_filters')
    return removeClauses((clause) => !isExtraClause(clause))
  const next = { ...state.filters }
  delete next[chip.key]
  state.filters = next
}
/** A segment on a retired extra field: «Quitar filtro» or (the owner) «Reactivar». */
async function runListGuard(action) {
  if (action.kind === 'remove_filter') {
    removeClauses((clause) => clause[0] === action.target)
    return
  }
  if (action.kind === 'reactivate') {
    try {
      await personalizarApi('change_field', {
        record_type: 'clientes',
        fieldname: action.target,
        change: { action: 'reactivate' },
        modified: action.modified,
      })
      await reloadBoot()
      await fetchRows()
    } catch (e) {
      error.value = e
    }
    return
  }
  await retry()
}
const fieldsRequestCopied = ref(false)
async function copyFieldsRequest() {
  try {
    await navigator.clipboard.writeText(requestText())
    fieldsRequestCopied.value = true
  } catch {
    fieldsRequestCopied.value = false
  }
}
let generation = 0,
  debounce
function filters() {
  const value = Object.fromEntries(
    Object.entries(state.filters).filter(([, v]) => !!v),
  )
  if (state.segment === 'people') value.kind = 'person'
  if (state.segment === 'companies') value.kind = 'company'
  if (state.segment === 'customers') value.role = 'customer'
  if (state.segment === 'suppliers') value.role = 'supplier'
  if (state.segment === 'addresses') value.source = 'address'
  return value
}
async function fetchRows(restore = false) {
  appended = false
  if (legacyBlocked.value) {
    rows.value = []
    hasMore.value = false
    loading.value = false
    return
  }
  const own = ++generation
  const from = taps.readFrom()
  error.value = null
  const [method, args] = listRequest()
  const key = contactosReadKey(method, args)
  // The first page of a list without a search is kept across visits.
  const kept =
    args.q || args.cursor ? null : listKey('contactos', [method, args])
  // A page seen before (back from a record, segment switch, the last visit)
  // renders at once; the server answer then replaces its rows without moving
  // the scroll.
  const hit = contactosReads.get(key)?.value || (kept && readCachedList(kept))
  loading.value = !hit
  try {
    if (hit) await showRows(hit, restore)
    const result = await contactosReads.load(key, () =>
      contactosApi(method, args),
    )
    if (own !== generation) return
    await showRows(result, restore && !hit, !!hit)
    if (state.segment === 'followups') {
      taps.painted('open', from)
      if (!args.cursor) loadDone()
    }
    if (kept) writeCachedList(kept, result)
  } catch (e) {
    if (own === generation) {
      rows.value = []
      error.value = e
    }
  } finally {
    if (own === generation) loading.value = false
  }
}
function listRequest() {
  if (state.segment === 'followups')
    return ['list_followups', { status: 'Open', cursor: state.cursor }]
  return [
    'search',
    {
      q: state.q,
      filters: filters(),
      cursor: state.cursor,
      segment:
        names[state.segment] || hydratedSegment.value === state.segment
          ? null
          : state.segment,
    },
  ]
}
async function showRows(result, restore, keepScroll = false) {
  if (result.available === false)
    throw new Error(
      result.reason ||
        'No tienes permiso para leer tus pendientes. Pide acceso al responsable.',
    )
  rows.value = result.rows || []
  hasMore.value = !!result.has_more
  nextCursor.value = result.next_cursor
  partial.value = !!result.partial
  if (keepScroll) return
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = restore ? state.scrollTop : 0
}
// Palette «New contact» and the PWA shortcut open the create dialog.
watch(
  () => route.query.create,
  (value) => {
    if (value) newIdentity.value = true
  },
  { immediate: true },
)
function remember() {
  if (scroller.value) state.scrollTop = scroller.value.scrollTop
  saveContactState(storage, scope, 'list', state)
}
function resetPage() {
  state.cursor = null
  state.cursorStack = []
  state.scrollTop = 0
}
function selectSegment(value) {
  // Duplicate review is its own page, not a directory filter.
  if (value === 'duplicates') return router.push('/contactos/duplicados')
  const selected = segments.value.find((segment) => segment.name === value)
  let scope = { q: '', filters: {} }
  try {
    if (!names[value] && selected) scope = segmentScope(selected.filters)
  } catch (e) {
    error.value = e
    return
  }
  state.segment = value
  state.filters = scope.filters
  state.q = scope.q
  hydratedSegment.value = names[value] || selected ? value : null
  if (names[value] || selected) {
    legacyBlocked.value = false
    legacyReview.value = false
  }
  filtersOpen.value = false
  segmentOpen.value = false
  mobileActions.value = false
  resetPage()
}
// Template handlers stay single calls: Vue only splits inline statements on ';',
// which Prettier (semi: false) removes.
function openFromMobileMenu(dialog) {
  if (dialog === 'segment') segmentOpen.value = true
  else customize.value = true
  mobileActions.value = false
}
function clearSearch() {
  state.q = ''
  clearFilters()
}
function clearFilters() {
  state.filters = {}
  resetPage()
}
function reviewLegacy() {
  filtersOpen.value = true
  legacyReview.value = true
  state.filters = { source: legacySource }
}
function applyLegacyReview() {
  legacyReview.value = false
  legacyBlocked.value = false
  resetPage()
  router.replace({ name: 'Contactos', query: { segment: state.segment } })
  fetchRows()
}
function discardLegacy() {
  legacyBlocked.value = false
  state.filters = {}
  state.q = ''
  state.segment = 'all'
  resetPage()
  router.replace({ name: 'Contactos' })
  fetchRows()
}
// Desktop only: resting on a row for 150 ms loads its record ahead of the click.
let hoverTimer
function hoverRow(row, event) {
  clearTimeout(hoverTimer)
  if (!row || event?.pointerType !== 'mouse') return
  hoverTimer = setTimeout(() => prefetchRecord(row), 150)
}
// The contacts opened lately on this device, as bubbles in the search panel.
const recentContacts = useRecentPicks('muelle:contactos-recent')
const searchOpen = ref(false)
function openRecent(pick) {
  searchOpen.value = false
  router.push(contactoRoute({ source: pick.doctype, name: pick.name }))
}
function setFilter(key, value) {
  const next = { ...state.filters }
  if (value) next[key] = value
  else delete next[key]
  state.filters = next
}
function setFlags(keys) {
  const next = { ...state.filters }
  for (const key of ['missing_phone', 'disabled'])
    if (keys.includes(key)) next[key] = true
    else delete next[key]
  state.filters = next
}
// The rare filters (origin tag, the clientes' extra details) keep their form:
// the panel closes onto it.
function openMoreFilters() {
  searchOpen.value = false
  filtersOpen.value = !filtersOpen.value
}
// Closed phone search: the list (when not the default) and each filter, with ×.
const phoneChips = computed(() => [
  ...(state.segment !== 'all'
    ? [
        {
          key: 'segment',
          label: title.value,
          remove: () => selectSegment('all'),
        },
      ]
    : []),
  ...(state.segment !== 'followups'
    ? activeFilters.value.map((chip) => ({
        ...chip,
        remove: () => removeChip(chip),
      }))
    : []),
])
function openRow(row) {
  if (isPhone.value)
    recentContacts.touch({
      name: row.name,
      doctype: row.source,
      label: row.title || row.name,
    })
  state.selected = row.source + ':' + row.name
  remember()
  router.push(contactoRoute(row))
}
function openTask(task) {
  router.push(
    contactoRoute({
      source: sourceSlug(task.reference_type),
      name: task.reference_name,
    }),
  )
}
// Line 2 of a phone row: how to reach them, else where they work. Never the ID.
function rowLine(row) {
  const f = row.fields || {}
  return (
    f.mobile_no ||
    f.phone ||
    f.email_id ||
    f.company_name ||
    f.organization ||
    row.subtitle ||
    f.designation ||
    ''
  )
}
// A teammate's new or changed contact shows without a reload: this page is
// read again (not a phone list grown by «Cargar más», which would shrink).
const rowKey = (row) => `${row.source}:${row.name}`
let appended = false
const live = useLiveList(
  ['Contact', 'Customer', 'Supplier', 'Address'],
  async () => {
    if (appended || legacyBlocked.value) return
    const before = rows.value.map(rowKey)
    contactosReads.clear()
    await fetchRows()
    live.mark(before, rows.value.map(rowKey))
  },
)

// Phones read on instead of paging: the next page is added under the list.
const loadingMore = ref(false)
async function loadMore() {
  if (!hasMore.value || loadingMore.value) return
  const own = generation
  loadingMore.value = true
  try {
    const [method, args] = listRequest()
    const result = await contactosApi(method, {
      ...args,
      cursor: nextCursor.value,
    })
    if (own !== generation) return
    if (result.available === false)
      throw new Error(result.reason || 'No se pudo cargar más contactos.')
    rows.value = [...rows.value, ...(result.rows || [])]
    appended = true
    hasMore.value = !!result.has_more
    nextCursor.value = result.next_cursor
  } catch (e) {
    if (own === generation) error.value = e
  } finally {
    loadingMore.value = false
  }
}
function nextPage() {
  state.cursorStack.push(state.cursor)
  state.cursor = nextCursor.value
  fetchRows()
}
function previousPage() {
  state.cursor = state.cursorStack.pop() || null
  fetchRows()
}
async function retry() {
  await reloadBoot()
  await fetchRows(true)
}
async function created(result) {
  // Created for another screen: back there, which checks again with the new record.
  if (returnTo.value) {
    goToReturn(router, returnTo.value)
    return
  }
  await fetchRows()
  if (result.source && result.name) router.push(contactoRoute(result))
  else if (result.refs?.[0]) router.push(contactoRoute(result.refs[0]))
}
async function saveSegment() {
  if (state.segment === 'followups') return
  try {
    const payload = {
      title: segmentTitle.value,
      filters: saveSegmentScope(state.q, filters()),
      visibility: segmentVisibility.value,
    }
    await contactosApi('save_segment', { payload, request_id: id(payload) })
    segmentOpen.value = false
    await reloadBoot()
  } catch (e) {
    segmentError.value = e
  }
}
function moveSection(index, delta) {
  const value = sectionOrder.value.splice(index, 1)[0]
  sectionOrder.value.splice(index + delta, 0, value)
}
async function saveConfiguration() {
  try {
    const payload = {
      modified: boot.value?.configuration_modified,
      configuration: {
        ...boot.value?.configuration,
        section_order: sectionOrder.value,
        country: configurationCountry.value,
      },
    }
    await contactosApi('save_configuration', {
      payload,
      request_id: id(payload),
    })
    await reloadBoot()
    customize.value = false
  } catch (e) {
    configError.value = e
  }
}
// «Hecho y siguiente» in the queue: this one done, and the next one's record opens.
function completeTask(task) {
  const next = taskRows.value.find((row) => row.name !== task.name)
  taps.complete(task)
  if (next) openTask(next)
}
function tags(row) {
  return (
    row.tags ||
    String(row.fields?._user_tags || '')
      .split(',')
      .filter(Boolean)
  )
}
function roleLabel(row) {
  return [
    ...new Set(
      (row.refs || [])
        .map(
          (r) =>
            ({
              Customer: 'Cliente',
              Supplier: 'Proveedor',
              'CRM Organization': 'Empresa',
              Lead: 'Prospecto',
              'CRM Lead': 'Prospecto',
            })[r.doctype],
        )
        .filter(Boolean),
    ),
  ].join(', ')
}
function plainText(value) {
  return String(value || '').replace(/<[^>]*>/g, '')
}
// Typing waits for a pause; a segment, filter or status choice loads at once
// (a page seen before then renders from memory without any wait).
watch(
  () => [state.q, JSON.stringify(state.filters), state.segment],
  ([q], [previousQ]) => {
    resetPage()
    clearTimeout(debounce)
    generation++
    if (q !== previousQ) debounce = setTimeout(() => fetchRows(), 200)
    else fetchRows()
  },
)
watch(() => [state.columns, state.density], remember, { deep: true })
onMounted(async () => {
  // A built-in segment needs nothing from the boot: its rows load meanwhile.
  const early =
    names[state.segment] && !route.query.view && !legacyBlocked.value
      ? JSON.stringify(listRequest())
      : null
  if (early) fetchRows(true)
  await ensureBoot()
  if (route.query.view && route.query.legacy_view) {
    try {
      const legacy = await call('crm.api.contactos.get_legacy_view', {
        source: legacySource,
        view: String(route.query.view),
      })
      if (legacy.supported) {
        state.filters = legacy.filters
        legacyBlocked.value = false
        segmentTitle.value = legacy.title || ''
      }
    } catch (e) {
      error.value = e
      legacyBlocked.value = true
    }
  }
  if (
    !saved &&
    !route.query.segment &&
    !route.query.legacy_view &&
    !legacyBlocked.value
  )
    state.segment = boot.value?.default_segment || 'all'
  if (!names[state.segment]) {
    const selected = segments.value.find(
      (segment) => segment.name === state.segment,
    )
    if (selected) {
      try {
        const scope = segmentScope(selected.filters)
        if (!saved || route.query.segment) {
          state.filters = scope.filters
          state.q =
            route.query.q !== undefined ? String(route.query.q) : scope.q
        }
        hydratedSegment.value = state.segment
      } catch (e) {
        error.value = e
        legacyBlocked.value = true
      }
    }
  }
  configurationCountry.value = boot.value?.configuration?.country || ''
  // An order saved before «Más datos» existed shows it last, ready to move.
  sectionOrder.value = sectionOrderFor(
    boot.value?.configuration,
    boot.value?.capabilities,
  )
  // «Ver campos» from a cliente opens Personalizar on its client fields.
  if (route.query.customize === 'fields') customize.value = true
  if (early !== JSON.stringify(listRequest())) await fetchRows(true)
})
onBeforeUnmount(() => {
  clearTimeout(debounce)
  clearTimeout(hoverTimer)
  generation++
  remember()
})
</script>
