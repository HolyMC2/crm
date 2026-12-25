<template>
  <ContactosLayout>
    <!-- A phone's title is the shell bar's «Contactos»; create is the FAB. -->
    <Button
      v-if="isPhone && returnTo"
      :label="`Volver a ${returnLabel}`"
      :icon-left="LucideArrowLeft"
      variant="ghost"
      data-testid="contactos-return"
      @click="goToReturn(router, returnTo)"
    />
    <header v-if="!isPhone" class="c-page-heading yields">
      <h1>{{ title }}</h1>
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
    <!-- Phone: the search pill opens the views, filters and recent contacts
         (ui/SearchPanel); closed, active filters show as removable chips and
         the trailing bolt opens the same AccionesMenu sheet as desktop. -->
    <SearchPanel
      v-if="isPhone"
      v-model:open="searchOpen"
      :query="state.q"
      placeholder="Buscar contactos"
      label="Buscar nombre, teléfono, correo o RFC"
      @update:query="(value) => (state.q = value)"
    >
      <template #trailing>
        <AccionesMenu
          phone
          :groups="listActions"
          subtitle="Contactos"
          @pick="onListAction"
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
          :options="KIND_OPTIONS"
          :model-value="state.filters.kind || ''"
          testid="contactos-kind"
          @update:model-value="(value) => setFilter('kind', value)"
        />
        <ChipGroup
          label="Rol"
          :options="ROLE_OPTIONS"
          :model-value="state.filters.role || ''"
          testid="contactos-role"
          @update:model-value="(value) => setFilter('role', value)"
        />
        <ChipGroup
          label="Datos"
          multiple
          :options="DATA_OPTIONS"
          :model-value="activeFlags"
          testid="contactos-data"
          @update:model-value="setFlags"
        />
        <button
          type="button"
          :class="chipClass(moreFiltersOpen)"
          data-contactos-more-filters
          @click="openMoreFilters"
        >
          <LucideFunnel class="size-3.5" aria-hidden="true" />
          Más filtros
        </button>
      </template>
    </SearchPanel>
    <div v-if="!isPhone" class="c-toolbar">
      <div
        v-if="state.segment !== 'followups'"
        class="ui-focus c-search flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface-gray-4 px-3.5 text-[var(--muelle-on-surface-variant)]"
      >
        <span
          v-if="searching || loading"
          class="lucide-loader-circle size-4 flex-none animate-spin"
          aria-hidden="true"
          data-testid="contactos-search-spinner"
        />
        <span
          v-else
          class="lucide-search size-4 flex-none"
          aria-hidden="true"
        />
        <input
          ref="searchControl"
          v-model="state.q"
          data-list-search
          type="search"
          placeholder="Buscar contactos"
          aria-label="Buscar nombre, teléfono, correo o RFC"
          class="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-ink-gray-9 placeholder:text-[var(--muelle-on-surface-variant)] focus:outline-none focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          v-if="state.q"
          type="button"
          class="press -mr-1.5 flex size-7 flex-none items-center justify-center rounded-full"
          aria-label="Limpiar búsqueda"
          @click="state.q = ''"
        >
          <span class="lucide-x size-3.5" aria-hidden="true" />
        </button>
      </div>
      <Button
        v-if="state.segment !== 'followups'"
        label="Filtros"
        :icon-left="LucideFunnel"
        :data-state="filtersOpen ? 'open' : undefined"
        data-testid="contactos-filters-toggle"
        @click="filtersOpen = !filtersOpen"
      />
      <!-- The list's bolt: saved Vistas, «Guardar como vista», Personalizar and imports. -->
      <AccionesMenu
        :groups="listActions"
        subtitle="Contactos"
        @pick="onListAction"
      />
    </div>
    <!-- Wider screens: views only as chips (no kinds, no side column). -->
    <ChipGroup
      v-if="!isPhone"
      class="c-list-chips yields"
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
    <!-- Desktop inline filter groups: the same ChipGroups as the phone search panel. -->
    <ExpandTransition>
      <div
        v-if="!isPhone && filtersOpen && state.segment !== 'followups'"
        class="c-desktop-filters yields"
        data-testid="contactos-desktop-filters"
      >
        <div class="flex flex-wrap items-start gap-x-6 gap-y-3">
          <ChipGroup
            label="Tipo"
            :options="KIND_OPTIONS"
            :model-value="state.filters.kind || ''"
            testid="contactos-kind"
            @update:model-value="(value) => setFilter('kind', value)"
          />
          <ChipGroup
            label="Rol"
            :options="ROLE_OPTIONS"
            :model-value="state.filters.role || ''"
            testid="contactos-role"
            @update:model-value="(value) => setFilter('role', value)"
          />
          <ChipGroup
            label="Datos"
            multiple
            :options="DATA_OPTIONS"
            :model-value="activeFlags"
            testid="contactos-data"
            @update:model-value="setFlags"
          />
        </div>
        <div class="c-actions">
          <button
            type="button"
            :class="chipClass(moreFiltersOpen)"
            data-contactos-more-filters
            @click="moreFiltersOpen = true"
          >
            <LucideFunnel class="size-3.5" aria-hidden="true" />
            Más filtros
          </button>
          <Button
            v-if="activeFilters.length"
            label="Limpiar filtros"
            variant="ghost"
            @click="clearFilters"
          />
          <Button
            v-if="legacyReview"
            label="Aplicar este alcance revisado"
            variant="solid"
            @click="applyLegacyReview"
          />
        </div>
      </div>
    </ExpandTransition>
    <div
      v-if="activeFilters.length && state.segment !== 'followups' && !isPhone"
      class="c-filter-chips yields"
    >
      <button
        v-for="chip in activeFilters"
        :key="chip.key"
        type="button"
        :class="chipClass(true)"
        :data-chip="chip.key"
        :aria-label="`Quitar filtro ${chip.label}`"
        @click="removeChip(chip)"
      >
        {{ chip.label }}
        <span class="lucide-x size-3 flex-none" aria-hidden="true" />
      </button>
      <Button label="Limpiar" variant="ghost" @click="clearFilters" />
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
    <div
      v-if="loading || (provisional && !rows.length)"
      class="c-loading"
      :class="{ 'c-loading-over': rows.length || taskRows.length }"
      role="status"
    >
      <span>Buscando…</span>
    </div>
    <div ref="scroller" class="c-list-scroll" @scroll="onScroll">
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
           reach them with grouped numbers in tabular figures; no ID. -->
      <div
        v-else-if="isPhone"
        data-testid="contactos-phone-list"
        :data-provisional="provisional || undefined"
      >
        <ListRow
          v-for="row in rows"
          :key="row.source + ':' + row.name"
          data-key-row
          :avatar="row.source === 'address' ? undefined : row.title || ''"
          :icon="row.source === 'address' ? 'lucide-map-pin' : undefined"
          :title="row.title || row.name"
          :selected="state.selected === row.source + ':' + row.name"
          :data-fresh="live.fresh.value.has(rowKey(row)) || undefined"
          @click="openRow(row)"
        >
          <template v-if="rowLine(row).text" #subtitle>
            <span :class="{ num: rowLine(row).isPhone }">{{
              rowLine(row).text
            }}</span>
          </template>
        </ListRow>
      </div>
      <div
        v-else
        data-testid="contactos-desktop-list"
        :data-provisional="provisional || undefined"
      >
        <div v-if="rows.length" class="c-list-head yields" :style="gridStyle">
          <span>Nombre</span
          ><span v-if="shown.includes('roles')">Tipo / roles</span
          ><span v-if="shown.includes('phone')">Teléfono / correo</span
          ><span v-if="shown.includes('company')">Empresa</span
          ><span v-if="shown.includes('next')">Próxima acción</span>
        </div>
        <button
          v-for="row in rows"
          :key="row.source + ':' + row.name"
          type="button"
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
          <span
            v-if="shown.includes('phone')"
            class="c-row-channel"
            :class="{ num: rowChannel(row).isPhone }"
            >{{ rowChannel(row).text }}</span
          >
          <span v-if="shown.includes('company')" class="c-row-company">{{
            row.fields?.company_name || row.fields?.organization || ''
          }}</span>
          <!-- The follow-up itself: what and when, red only when overdue. -->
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
      </div>
      <button
        v-if="hasMore && shownRows.length && !provisional"
        type="button"
        class="state-layer flex min-h-12 w-full items-center justify-center text-base-medium text-ink-gray-8"
        :disabled="loadingMore"
        data-testid="contactos-load-more"
        @click="loadMore"
      >
        {{ loadingMore ? 'Cargando…' : 'Cargar más' }}
      </button>
      <div
        v-if="isPhone && shownRows.length && state.segment !== 'followups'"
        class="h-20"
        aria-hidden="true"
      />
      <div
        v-if="!loading && !provisional && !shownRows.length && !error"
        class="c-empty"
      >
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
        <!-- An empty «Mis pendientes» is the goal, not a dead end: no advice, no buttons. -->
        <template v-if="!pendientesAlDia">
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
              variant="subtle"
              @click="newIdentity = true"
            />
          </div>
        </template>
      </div>
      <DoneFold
        v-if="state.segment === 'followups'"
        v-model:open="doneOpen"
        :count="doneShown.length"
        :more="doneMore"
      >
        <!-- A done row is quiet: the row itself opens its record. -->
        <RouterLink
          v-for="task in doneShown"
          :key="task.name"
          :to="taskRoute(task)"
          class="c-task-row state-layer text-ink-gray-6"
          data-testid="followup-done-row"
        >
          <div>
            <h3>{{ plainText(task.description) }}</h3>
            <p>
              {{ task.status === 'Cancelled' ? 'Cancelado ·' : '' }}
              {{ formatDay(task.date || task.due_date) || 'Sin fecha' }} ·
              {{ task.reference_label || task.reference_name }}
            </p>
          </div>
        </RouterLink>
      </DoneFold>
    </div>
    <Fab
      v-if="isPhone && capabilities.create"
      label="Nuevo contacto"
      @click="newIdentity = true"
    />
    <IdentityEditor
      v-if="newIdentity"
      v-model="newIdentity"
      :defaults="createDefaults"
      @saved="created"
    />
    <BottomSheet v-model:open="moreFiltersOpen" title="Más filtros">
      <div class="c-editor">
        <Field
          :model-value="state.filters.tags || ''"
          label="Etiqueta"
          data-input="filter-tags"
          @update:model-value="
            (value) =>
              setFilter('tags', String(value || '').trim() ? value : '')
          "
        />
        <div
          v-if="extraFilterFields.length"
          class="c-extra-filter"
          data-filter="extra"
        >
          <Field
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
            <Field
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
            <Field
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
            <Field
              v-else-if="extraFilterField.kind === 'text'"
              v-model="extraFilter.value"
              :label="__('Contains')"
              data-input="extra-value"
            />
            <template v-else>
              <Field
                v-model="extraFilter.from"
                :type="extraFilterField.kind === 'date' ? 'date' : 'number'"
                :label="__('From')"
                data-input="extra-from"
              />
              <Field
                v-model="extraFilter.to"
                :type="extraFilterField.kind === 'date' ? 'date' : 'number'"
                :label="__('Up to')"
                data-input="extra-to"
              />
            </template>
            <Button
              :label="__('Add filter')"
              variant="subtle"
              :disabled="!extraFilterClauses.length"
              data-act="add-extra-filter"
              @click="addExtraFilter"
            />
          </template>
        </div>
      </div>
      <template #actions>
        <Button
          v-if="activeFilters.length"
          label="Limpiar filtros"
          variant="ghost"
          @click="clearFilters"
        />
        <Button
          v-if="legacyReview"
          label="Aplicar este alcance revisado"
          variant="solid"
          @click="applyLegacyReview"
        />
        <Button
          v-else
          label="Listo"
          variant="solid"
          @click="moreFiltersOpen = false"
        />
      </template>
    </BottomSheet>
    <BottomSheet
      v-model:open="segmentOpen"
      title="Guardar como vista"
      :dismissible="!segmentTitle.trim()"
    >
      <div class="c-editor">
        <Field
          v-model="segmentTitle"
          label="Nombre"
          required
          data-input="segment-title"
        />
        <ChipGroup
          v-model="segmentVisibility"
          label="Visibilidad"
          :options="visibilityOptions"
          :allow-empty="false"
          testid="segment-visibility"
        />
        <RecoveryMessage :error="segmentError" @retry="saveSegment" />
      </div>
      <template #actions>
        <Button label="Cancelar" variant="ghost" @click="segmentOpen = false" />
        <Button
          label="Guardar vista"
          variant="solid"
          :disabled="!segmentTitle.trim()"
          @click="saveSegment"
        />
      </template>
    </BottomSheet>
    <BottomSheet v-model:open="customize" title="Personalizar Contactos">
      <div class="c-editor">
        <ListGroup>
          <div class="px-4 py-3">
            <ChipGroup
              v-model="state.density"
              label="Densidad"
              :options="[
                { value: 'compact', label: 'Compacta' },
                { value: 'comfortable', label: 'Cómoda' },
              ]"
              :allow-empty="false"
            />
          </div>
          <label
            v-for="column in availableColumns"
            :key="column.value"
            class="c-candidate px-4 py-2.5"
            ><input
              v-model="state.columns"
              type="checkbox"
              :value="column.value"
            />{{ column.label }}</label
          >
        </ListGroup>
        <ListGroup v-if="capabilities.manager">
          <div class="px-4 py-3">
            <Link
              v-model="configurationCountry"
              doctype="Country"
              :label="__('Shop country for phone numbers')"
            />
          </div>
          <div
            v-for="(section, index) in sectionOrder"
            :key="section"
            class="c-order-row px-4 py-2"
          >
            <span>{{ sectionLabels[section] || section }}</span
            ><Button
              :icon="LucideArrowUp"
              variant="ghost"
              :aria-label="`Subir ${sectionLabels[section] || section}`"
              :disabled="index === 0"
              @click="moveSection(index, -1)"
            /><Button
              :icon="LucideArrowDown"
              variant="ghost"
              :aria-label="`Bajar ${sectionLabels[section] || section}`"
              :disabled="index === sectionOrder.length - 1"
              @click="moveSection(index, 1)"
            />
          </div>
          <div v-if="configError" class="px-4 py-3">
            <RecoveryMessage :error="configError" @retry="saveConfiguration" />
          </div>
          <div class="px-4 py-3">
            <Button
              label="Guardar configuración de tienda"
              variant="subtle"
              @click="saveConfiguration"
            />
          </div>
        </ListGroup>
        <ExtraFieldsSettings
          v-if="capabilities.fields?.define"
          @changed="reloadBoot"
        />
        <template v-else-if="capabilities.manager">
          <h3>{{ __('Client fields') }}</h3>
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
          />
          <span v-if="fieldsRequestCopied" role="status">{{
            __('Request copied. Send it to the owner.')
          }}</span>
        </template>
      </div>
      <template #actions>
        <Button label="Listo" variant="solid" @click="customize = false" />
      </template>
    </BottomSheet>
    <PinToTableroSheet
      v-if="listToHoja.pinMounted.value"
      v-model:open="listToHoja.pinOpen.value"
      :spec="listToHoja.pinSpec.value"
    />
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
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import ContactosLayout from '@/components/contactos/ContactosLayout.vue'
import {
  BottomSheet,
  Button,
  ChipGroup,
  ExpandTransition,
  Fab,
  Field,
  ListGroup,
  ListRow,
  RecentPicks,
  SearchPanel,
  chipClass,
} from '@/components/ui'
import AccionesMenu from '@/components/documentos/AccionesMenu.vue'
import { PinToTableroSheet, useListToHoja } from '@/composables/useListToHoja'
import Link from '@/components/Controls/Link.vue'
import { useRecentPicks } from '@/composables/useRecentPicks'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { focusSearch, useListKeys } from '@/composables/pageKeys'
import IdentityEditor from '@/components/contactos/IdentityEditor.vue'
import RecoveryMessage from '@/components/contactos/RecoveryMessage.vue'
import ExtraFieldsSettings from '@/components/contactos/ExtraFieldsSettings.vue'
import DoneFold from '@/components/contactos/DoneFold.vue'
import {
  contactosApi,
  contactosReadKey,
  contactosReads,
  personalizarApi,
  prefetchRecord,
  readDoneFollowups,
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
  contactRowChannel,
  contactRowLine,
  filterLoadedContacts,
  normalizeContactSegment,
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
import LucideArrowLeft from '~icons/lucide/arrow-left'
import LucidePlus from '~icons/lucide/plus'
import LucideFunnel from '~icons/lucide/funnel'
import LucideUsers from '~icons/lucide/users'
import LucideArrowUp from '~icons/lucide/arrow-up'
import LucideArrowDown from '~icons/lucide/arrow-down'

const KIND_OPTIONS = [
  { value: 'person', label: 'Personas' },
  { value: 'company', label: 'Empresas' },
]
const ROLE_OPTIONS = [
  { value: 'customer', label: 'Cliente' },
  { value: 'supplier', label: 'Proveedor' },
]
const DATA_OPTIONS = [
  { value: 'missing_phone', label: 'Sin teléfono' },
  { value: 'disabled', label: 'Deshabilitados' },
]
const FILTER_VALUE_LABELS = {
  kind: { person: 'Personas', company: 'Empresas' },
  role: { customer: 'Cliente', supplier: 'Proveedor' },
}
const SEARCH_DEBOUNCE_MS = 120
const MAX_LOCAL_POOL = 300

const route = useRoute(),
  router = useRouter(),
  scope = contactScope()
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
  selected: '',
  scrollTop: 0,
  density: 'compact',
  columns: ['roles', 'phone', 'company', 'next'],
  ...saved,
})
const rawSegment = route.query.segment
  ? String(route.query.segment)
  : state.segment
const normalizedInit = normalizeContactSegment(rawSegment, state.filters)
state.segment = normalizedInit.segment
state.filters = normalizedInit.filters
if (route.query.q) state.q = String(route.query.q)

// Another screen asked for a new contact (?create=1): its name, number and role filled in;
// otherwise filtering by Empresas starts «Nuevo» on Empresa.
const createDefaults = computed(() => {
  if (route.query.create) return identityPrefill(route.query)
  if (state.filters.kind === 'company') return { source: 'organization' }
  return {}
})

const legacyBlocked = ref(false),
  legacyReview = ref(false)
const hydratedSegment = ref(null)
const legacySource =
  route.query.legacy_source ||
  route.query.source ||
  (rawSegment === 'companies' || state.filters.kind === 'company'
    ? 'organization'
    : 'contact')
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
  searching = ref(false),
  provisional = ref(false),
  hasMore = ref(false),
  nextCursor = ref(null),
  filtersOpen = ref(false),
  moreFiltersOpen = ref(false),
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
const pendientes = computed(() =>
  state.segment === 'followups'
    ? taps.shown(rows.value, doneTasks.value)
    : { open: [], done: [] },
)
const taskRows = computed(() => pendientes.value.open)
const doneShown = computed(() => pendientes.value.done)
const shownRows = computed(() =>
  state.segment === 'followups' ? taskRows.value : rows.value,
)
let doneGeneration = 0
async function loadDone() {
  const own = ++doneGeneration
  const from = taps.readFrom()
  try {
    const { rows: done, more } = await readDoneFollowups()
    if (own !== doneGeneration) return
    doneTasks.value = done
    doneMore.value = more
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
const visibilityOptions = computed(() =>
  capabilities.value?.manager
    ? [
        { value: 'Private', label: 'Solo yo' },
        { value: 'Team', label: 'Equipo' },
      ]
    : [{ value: 'Private', label: 'Solo yo' }],
)
const names = {
  all: 'Todos los contactos',
  followups: 'Mis pendientes',
  addresses: 'Direcciones',
}
const title = computed(
  () =>
    names[state.segment] ||
    segments.value.find((s) => s.name === state.segment)?.title ||
    'Contactos',
)
// Views only: kinds and roles live in the filter ChipGroups.
const listChips = computed(() => [
  { value: 'all', label: 'Todos' },
  { value: 'followups', label: 'Mis pendientes' },
  { value: 'addresses', label: 'Direcciones' },
  { value: 'duplicates', label: 'Posibles duplicados' },
])
// One action menu on both phone (sheet) and desktop (popover).
const listToHoja = useListToHoja(
  () => ({
    source: 'contactos',
    filters: {
      q: state.q?.trim() || undefined,
      kind: state.filters.kind || undefined,
      role: state.filters.role || undefined,
      missing_phone: state.filters.missing_phone || undefined,
      disabled: state.filters.disabled || undefined,
      segment: state.segment !== 'all' ? state.segment : undefined,
    },
    title: title.value,
  }),
  { router },
)
const listActions = computed(() =>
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
        ...listToHoja.accionesItems.value,
        state.segment !== 'followups' && {
          key: 'guardar',
          label: 'Guardar como vista',
          icon: 'lucide-bookmark-plus',
          allowed: true,
        },
        {
          key: 'personalizar',
          label: 'Personalizar',
          icon: 'lucide-sliders-vertical',
          allowed: true,
        },
        canImport.value && {
          key: 'importar',
          label: 'Importar clientes',
          icon: 'lucide-upload',
          allowed: true,
        },
        capabilities.value?.manager && {
          key: 'importar-telefono',
          label: 'Importar del teléfono',
          icon: 'lucide-contact',
          allowed: true,
        },
        canImportHistory.value && {
          key: 'importar-historial',
          label: 'Importar de Intercom o Freshdesk',
          icon: 'lucide-messages-square',
          allowed: true,
        },
        capabilities.value?.manager && {
          key: 'telefonos',
          label: 'En los teléfonos',
          icon: 'lucide-smartphone',
          allowed: true,
        },
      ].filter(Boolean),
    },
  ].filter(Boolean),
)
function onListAction({ key }) {
  if (listToHoja.handleAction(key)) return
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
  ...listChips.value,
  ...segments.value.map((s) => ({ value: s.name, label: s.title || s.name })),
])
const activeFlags = computed(() =>
  ['missing_phone', 'disabled'].filter((key) => state.filters[key]),
)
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
      if (key !== 'native_filters') {
        const mapped = FILTER_VALUE_LABELS[key]?.[value]
        return [
          {
            key,
            label:
              key === 'source'
                ? `Origen: ${sourceLabel(value)}`
                : mapped ||
                  ({
                    kind: 'Tipo',
                    role: 'Rol',
                    tags: 'Etiqueta',
                    missing_phone: 'Sin teléfono',
                    disabled: 'Deshabilitados',
                  }[key] || key) +
                    (typeof value === 'string' ? `: ${value}` : ''),
          },
        ]
      }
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
// Every pendiente done and no search or filter on: the empty list is the goal.
const pendientesAlDia = computed(
  () =>
    state.segment === 'followups' && !state.q && !activeFilters.value.length,
)
// «Más datos» filter row: the clientes' extra fields this person may read.
const extraFilter = reactive({ field: '', value: '', from: '', to: '' })
// Only on lists of clientes (or any list not already scoped to another source),
// and only fields of a kind the row can filter.
const extraFilterFields = computed(() =>
  ['addresses', 'followups'].includes(state.segment) ||
  state.filters.role === 'supplier' ||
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
const rowKey = (row) => `${row.source}:${row.name}`
const rowChannel = (row) => contactRowChannel(row)
const rowLine = (row) => contactRowLine(row)

// Local instant filter pool for the current view+filters scope (reset whenever scope changes).
let poolScope = ''
const loadedPool = new Map()
let basePage = null
function scopeSignature() {
  return JSON.stringify([state.segment, filters()])
}
function resetPool() {
  poolScope = scopeSignature()
  loadedPool.clear()
  basePage = null
}
function rememberLoadedRows(list, pageResult = null, isBase = false) {
  if (state.segment === 'followups') return
  const currentScope = scopeSignature()
  if (poolScope !== currentScope) resetPool()
  for (const row of list || []) {
    const key = rowKey(row)
    if (!loadedPool.has(key) && loadedPool.size >= MAX_LOCAL_POOL) continue
    loadedPool.set(key, row)
  }
  if (isBase && pageResult) basePage = pageResult
}

function filters() {
  const value = Object.fromEntries(
    Object.entries(state.filters).filter(([, v]) => !!v),
  )
  if (state.segment === 'addresses') value.source = 'address'
  return value
}
async function fetchRows(
  restore = false,
  { keepScroll = false, quiet = false } = {},
) {
  appended = false
  if (legacyBlocked.value) {
    rows.value = []
    hasMore.value = false
    loading.value = false
    searching.value = false
    provisional.value = false
    return
  }
  const own = ++generation
  const from = taps.readFrom()
  error.value = null
  const [method, args] = listRequest()
  const key = contactosReadKey(method, args)
  // The first page of a list without a search is kept across visits.
  const kept = args.q ? null : listKey('contactos', [method, args])
  // A page seen before (back from a record, segment switch, the last visit)
  // renders at once; the server answer then replaces its rows without moving
  // the scroll.
  const hit = contactosReads.get(key)?.value || (kept && readCachedList(kept))
  loading.value = !hit && !quiet
  searching.value = quiet
  try {
    if (hit) {
      rememberLoadedRows(hit.rows, hit, !args.q)
      await showRows(hit, restore, keepScroll)
    }
    const result = await contactosReads.load(key, () =>
      contactosApi(method, args),
    )
    if (own !== generation) return
    rememberLoadedRows(result.rows, result, !args.q)
    const stay = keepScroll || !!hit || provisional.value
    provisional.value = false
    await showRows(result, restore && !hit, stay)
    if (state.segment === 'followups') {
      taps.painted('open', from)
      loadDone()
    }
    if (kept) writeCachedList(kept, result)
  } catch (e) {
    if (own === generation) {
      rows.value = []
      provisional.value = false
      error.value = e
    }
  } finally {
    if (own === generation) {
      loading.value = false
      searching.value = false
    }
  }
}
function listRequest() {
  if (state.segment === 'followups')
    return ['list_followups', { status: 'Open', cursor: null }]
  return [
    'search',
    {
      q: state.q,
      filters: filters(),
      cursor: null,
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
// Scroll updates stay in memory; sessionStorage persists only on navigation/leave.
function onScroll() {
  if (scroller.value) state.scrollTop = scroller.value.scrollTop
}
function remember() {
  if (scroller.value) state.scrollTop = scroller.value.scrollTop
  saveContactState(storage, scope, 'list', state)
}
function resetPage() {
  state.scrollTop = 0
}
function selectSegment(value) {
  // Duplicate review is its own page, not a directory filter.
  if (value === 'duplicates') return router.push('/contactos/duplicados')
  const selected = segments.value.find((segment) => segment.name === value)
  let nextScope = { q: '', filters: {} }
  try {
    if (!names[value] && selected) nextScope = segmentScope(selected.filters)
  } catch (e) {
    error.value = e
    return
  }
  const normalized = normalizeContactSegment(value, nextScope.filters)
  state.segment = normalized.segment
  state.filters = normalized.filters
  state.q = nextScope.q
  hydratedSegment.value =
    names[normalized.segment] || selected ? normalized.segment : null
  if (names[normalized.segment] || selected) {
    legacyBlocked.value = false
    legacyReview.value = false
  }
  filtersOpen.value = false
  moreFiltersOpen.value = false
  segmentOpen.value = false
  resetPage()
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
  legacyReview.value = true
  state.filters = { source: legacySource }
  if (isPhone.value) moreFiltersOpen.value = true
  else filtersOpen.value = true
}
function applyLegacyReview() {
  legacyReview.value = false
  legacyBlocked.value = false
  moreFiltersOpen.value = false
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
function openMoreFilters() {
  searchOpen.value = false
  moreFiltersOpen.value = true
}
// Closed phone search: the view (when not the default) and each active filter, with ×.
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
const taskRoute = (task) =>
  contactoRoute({
    source: sourceSlug(task.reference_type),
    name: task.reference_name,
  })
function openTask(task) {
  router.push(taskRoute(task))
}
// A teammate's new or changed contact shows without a reload: this page is
// read again (not a list grown by «Cargar más», which would shrink).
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

// Both phone and desktop load more rows cleanly at the end of the list.
const loadingMore = ref(false)
async function loadMore() {
  if (!hasMore.value || loadingMore.value || provisional.value) return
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
    const more = result.rows || []
    rows.value = [...rows.value, ...more]
    rememberLoadedRows(more)
    appended = true
    hasMore.value = !!result.has_more
    nextCursor.value = result.next_cursor
  } catch (e) {
    if (own === generation) error.value = e
  } finally {
    loadingMore.value = false
  }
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
  segmentError.value = null
  try {
    const payload = {
      title: segmentTitle.value,
      filters: saveSegmentScope(state.q, filters()),
      visibility: segmentVisibility.value,
    }
    await contactosApi('save_segment', { payload, request_id: id(payload) })
    segmentOpen.value = false
    segmentTitle.value = ''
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
function watchSignature() {
  return JSON.stringify([state.q, state.filters, state.segment])
}

// Each key filters loaded rows immediately with matchTokens while the debounced
// server search reconciles in order without stale clobbering.
watch(
  () => [state.q, JSON.stringify(state.filters), state.segment],
  ([q, filtersJson, segment], [previousQ, prevFiltersJson, prevSegment]) => {
    resetPage()
    clearTimeout(debounce)
    generation++
    const scopeChanged =
      filtersJson !== prevFiltersJson || segment !== prevSegment
    if (scopeChanged) {
      resetPool()
      provisional.value = false
      searching.value = false
      fetchRows()
      return
    }
    if (q !== previousQ) {
      if (state.segment === 'followups' || legacyBlocked.value) {
        fetchRows()
        return
      }
      const trimmed = String(q || '').trim()
      const [method, args] = listRequest()
      const key = contactosReadKey(method, args)
      const exactHit = contactosReads.get(key)?.value
      if (exactHit) {
        rows.value = exactHit.rows || []
        hasMore.value = !!exactHit.has_more
        nextCursor.value = exactHit.next_cursor
        provisional.value = false
      } else if (!trimmed && basePage) {
        rows.value = basePage.rows || []
        hasMore.value = !!basePage.has_more
        nextCursor.value = basePage.next_cursor
        provisional.value = false
      } else if (loadedPool.size) {
        rows.value = filterLoadedContacts([...loadedPool.values()], q)
        provisional.value = Boolean(trimmed)
      }
      searching.value = true
      if (!trimmed) {
        fetchRows(false, { keepScroll: true, quiet: true })
      } else {
        debounce = setTimeout(
          () => fetchRows(false, { keepScroll: true, quiet: true }),
          SEARCH_DEBOUNCE_MS,
        )
      }
    }
  },
)
watch(() => [state.columns, state.density], remember, { deep: true })
onMounted(async () => {
  window.addEventListener('pagehide', remember)
  // A built-in view needs nothing from the boot: its rows load meanwhile.
  const early =
    names[state.segment] && !route.query.view && !legacyBlocked.value
      ? JSON.stringify(listRequest())
      : null
  if (early) fetchRows(true)
  await ensureBoot()
  const beforeWatch = watchSignature()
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
  ) {
    const normalized = normalizeContactSegment(
      boot.value?.default_segment || 'all',
      state.filters,
    )
    state.segment = normalized.segment
    state.filters = normalized.filters
  }
  if (!names[state.segment]) {
    const selected = segments.value.find(
      (segment) => segment.name === state.segment,
    )
    if (selected) {
      try {
        const nextScope = segmentScope(selected.filters)
        if (!saved || route.query.segment) {
          state.filters = nextScope.filters
          state.q =
            route.query.q !== undefined ? String(route.query.q) : nextScope.q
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
  // If boot hydration changed segment/filters/q, the watcher already schedules one fetch.
  const willWatch = watchSignature() !== beforeWatch
  if (!willWatch && early !== JSON.stringify(listRequest()))
    await fetchRows(true)
})
onBeforeUnmount(() => {
  window.removeEventListener('pagehide', remember)
  clearTimeout(debounce)
  clearTimeout(hoverTimer)
  generation++
  remember()
})
</script>
