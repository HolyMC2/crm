<template>
  <!-- A purchase order, read like a chat with the supplier (Shell look,
       record-header): the bar names them with the state and the order under
       it, the ways to reach them, the bolt with the order's steps and «⋯»
       with every tool (print, share, mail…). The amount, the delivery and the
       one next step are the hero; then the lines with what arrived, the
       totals and the order's data. Receipts (Escáner), bills (Gastos),
       follow-ups, Archivos and the engine's Actividad sit beside them on a
       desk and below them on a phone. A new or draft order edits in place. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      island
      :back="true"
      :back-label="backLabel"
      :title="title"
      :bell="phone"
      :loading="loading && loaded"
      @back="onBack"
    >
      <template v-if="loaded && (doc.name || writing)" #title>
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ title }}</span
          >
          <span class="flex min-w-0 items-center gap-2 pt-0.5">
            <StatusChip
              :label="chip.label"
              :tone="chip.tone"
              data-testid="orden-status"
            />
            <span class="truncate text-sm leading-tight text-ink-gray-6">{{
              kindLine
            }}</span>
          </span>
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="loaded && !isNew && doc.name"
          :reach="kit.record.value?.header?.reach || {}"
          :who="doc.party || ''"
          :mail="kit.record.value?.actions?.email || null"
          :groups="boltGroups"
          :phone="phone"
          :subtitle="kit.scopeTitle.value"
          @mail="mail"
          @pick="onBolt"
          @tools="kit.openTools()"
        />
      </template>
    </AppBar>

    <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <EmptyState
        v-if="guard"
        role="alert"
        state="error"
        :title="guard.title"
        :message="guard.detail"
        :action="__('Retry', null, 'Compras')"
        @action="load"
      />
      <EmptyState
        v-else-if="loading && !loaded"
        role="status"
        state="loading"
        :title="
          registeringReceipt
            ? __('Registering the receipt…', null, 'Recepción')
            : __('Loading purchase…')
        "
      />

      <div
        v-else-if="loaded"
        class="mx-auto grid w-full gap-x-6"
        :class="
          isNew ? 'max-w-4xl' : 'max-w-6xl lg:grid-cols-[minmax(0,1fr)_22rem]'
        "
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <!-- What was asked of me on this purchase (Pendientes «Por aprobar»).
               Hidden while editing: the save bar owns the phone's bottom edge;
               it stays mounted, so a save reads its asks no second time. -->
          <div
            v-if="!isNew && doc.name"
            v-show="!editing"
            class="px-4 empty:hidden"
          >
            <ApprovalAsk
              doctype="Purchase Order"
              :name="doc.name"
              :settle-kinds="['compras.review']"
              :settle-label="__('Reviewed', null, 'Compras')"
              @declined="goBack"
              @settled="reviewed"
            >
              <template #primary>
                <button
                  v-if="
                    primary?.allowed && primary.key === 'confirm' && !writing
                  "
                  type="button"
                  :class="['press', BTN.filled]"
                  :disabled="busy"
                  @click="runAction(primary)"
                >
                  {{ primary.label }}
                </button>
              </template>
            </ApprovalAsk>
          </div>

          <!-- What just happened and what needs the worker: Escáner's receipt
               came back, an unsaved draft, a refusal, someone else's change. -->
          <div class="flex flex-col gap-3 px-4 empty:hidden">
            <div
              v-if="doneNotice"
              role="status"
              class="flex flex-wrap items-center gap-2 rounded-6 bg-surface-green-1 p-3 text-base text-ink-green-8"
            >
              <span class="min-w-0 flex-1">{{ doneNotice }}</span>
              <RouterLink
                v-if="doneBill"
                class="min-h-11 py-2 text-ink-blue-link underline"
                :to="billRoute(doneBill, returnHere)"
                >{{ __('Open bill') }}</RouterLink
              >
              <button
                v-if="doneRule && canEdit && !editing"
                type="button"
                :class="['press', BTN.tonal]"
                :disabled="busy"
                data-testid="orden-aplicar-descuentos"
                @click="applyDiscounts"
              >
                {{ __('Apply to this purchase') }}
              </button>
            </div>
            <div
              v-if="registeringReceipt"
              role="status"
              class="rounded-6 bg-surface-gray-2 p-3 text-base text-ink-gray-8"
              data-testid="orden-registrando"
            >
              {{ __('Registering the receipt…', null, 'Recepción') }}
            </div>
            <div
              v-if="refusedReceipt"
              role="alert"
              class="space-y-2 rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
              data-testid="orden-recepcion-rechazada"
            >
              <p>
                {{
                  __(
                    'The receipt was not confirmed. {0}',
                    [refusedReceipt.message],
                    'Recepción',
                  )
                }}
              </p>
              <!-- Held by a count that did not save: the receipt, read again,
                   confirms it; nothing is sent again from here. -->
              <div
                v-if="!refusedReceipt.recount || !continuesReceipt"
                class="flex flex-wrap items-center gap-x-4 gap-y-2"
              >
                <button
                  v-if="!refusedReceipt.recount"
                  type="button"
                  :class="['press', BTN.tonal]"
                  data-testid="orden-recepcion-reintentar"
                  @click="retryReceipt"
                >
                  {{ __('Try again', null, 'Recepción') }}
                </button>
                <RouterLink
                  v-if="!continuesReceipt"
                  class="min-h-11 py-2 text-ink-blue-link underline"
                  :to="receiptRoute(refusedReceipt.name, doc.name, listQuery)"
                  >{{ __('Open receipt', null, 'Recepción') }}</RouterLink
                >
              </div>
            </div>
            <!-- Fotos de lo que llega: the receipt just confirmed brought
                 products without a photo; the camera walks them now. -->
            <div
              v-if="arrivalWalk.length"
              role="status"
              class="flex flex-wrap items-center gap-2 rounded-6 bg-surface-gray-2 p-3 text-base text-ink-gray-8"
              data-testid="orden-fotos-llegada"
            >
              <span class="lucide-camera size-5 flex-none" aria-hidden="true" />
              <span class="min-w-0 flex-1">{{
                arrivalWalk.length === 1
                  ? __('1 product arrived without a photo.', null, 'Fotos')
                  : __(
                      '{0} products arrived without a photo.',
                      [arrivalWalk.length],
                      'Fotos',
                    )
              }}</span>
              <button
                type="button"
                :class="['press', BTN.filled]"
                data-testid="orden-tomar-fotos"
                @pointerenter="loadCameraSheet"
                @click="shootArrivals"
              >
                {{ __('Take photos', null, 'Fotos') }}
              </button>
            </div>
            <div
              v-if="draftNotice"
              role="status"
              class="flex flex-wrap items-center gap-2 rounded-6 bg-surface-amber-1 p-3 text-base text-ink-amber-9"
            >
              <span class="min-w-0 flex-1">{{ draftNotice }}</span>
              <button
                type="button"
                :class="['press', BTN.tonal]"
                @click="recoverDraft"
              >
                {{ __('Recover', null, 'Compras') }}
              </button>
              <button
                type="button"
                :class="['press', BTN.text]"
                @click="discardDraft"
              >
                {{ __('Discard', null, 'Compras') }}
              </button>
            </div>
            <div
              v-if="problem"
              role="alert"
              class="space-y-2 rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
            >
              <p>
                <strong>{{ problem.title }}.</strong> {{ problem.detail }}
              </p>
              <div class="flex flex-wrap gap-2">
                <button
                  v-if="problem.kind === 'offline'"
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="retryLast"
                >
                  {{ __('Check result') }}
                </button>
                <button
                  v-if="problem.kind === 'conflict'"
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="compare"
                >
                  {{ __('Refresh and compare') }}
                </button>
                <button
                  v-if="problem.kind === 'permission' && !isNew"
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="
                    openHandoff(
                      'review',
                      __('Ask for a review'),
                      problem.detail,
                    )
                  "
                >
                  {{ __('Ask for help') }}
                </button>
              </div>
            </div>

            <!-- Conflict: your version beside the current one; input is kept. -->
            <section
              v-if="conflict"
              class="rounded-6 border border-outline-amber-2 p-3 text-base"
              :aria-label="__('Compare versions')"
            >
              <p class="mb-2 font-semibold">
                {{ __('Someone else changed this purchase') }}
              </p>
              <table class="w-full text-left text-sm">
                <thead>
                  <tr class="text-ink-gray-6">
                    <th class="py-1">{{ __('Field', null, 'Compras') }}</th>
                    <th class="py-1">{{ __('Your version') }}</th>
                    <th class="py-1">{{ __('Current', null, 'Compras') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="diff in conflict.diffs" :key="diff.label">
                    <td class="py-1">{{ diff.label }}</td>
                    <td class="py-1">{{ diff.mine }}</td>
                    <td class="py-1">{{ diff.current }}</td>
                  </tr>
                </tbody>
              </table>
              <div class="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  :class="['press', BTN.filled]"
                  @click="reapply"
                >
                  {{ __('Reapply my changes') }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="useCurrent"
                >
                  {{ __('Use the current one') }}
                </button>
              </div>
            </section>
          </div>

          <!-- The hero: how much, when it arrives, how much arrived, and the
               one next step (filled) with the order's other doors (tonal). -->
          <section
            v-if="viewing"
            class="flex flex-col gap-2 px-4"
            :aria-label="__('Purchase', null, 'Compras')"
            data-testid="orden-hero"
          >
            <!-- While «Guardar» saves: the lines' total the device reckons,
                 quiet until the server's (taxes and charges) replaces it. -->
            <p
              class="num text-3xl font-semibold tabular-nums leading-tight"
              :class="
                writing === 'save' ? 'text-ink-gray-6' : 'text-ink-gray-9'
              "
              :data-provisional="writing === 'save' ? '' : undefined"
              data-testid="orden-total"
            >
              {{ money(doc.grand_total, doc.currency) }}
            </p>
            <StageSteps v-if="stages" :stages="stages" class="py-2" />
            <p
              v-if="doc.schedule_date"
              class="text-base text-ink-gray-7"
              :class="lateDays ? 'font-medium text-ink-red-7' : ''"
              data-testid="compra-entrega"
            >
              {{ __('delivery {0}', [formatDay(doc.schedule_date)])
              }}<template v-if="lateDays"> · {{ lateText }}</template>
            </p>
            <p v-if="summaryLine" class="break-words text-base text-ink-gray-8">
              {{ summaryLine }}
            </p>
            <PresupuestoChip
              v-if="budgetOn && doc.name && writing !== 'save'"
              doctype="Purchase Order"
              :name="doc.name"
              :version="doc.modified"
            />
            <p
              v-if="primary && !primary.allowed && primary.reason"
              class="break-words text-base text-ink-gray-8"
            >
              {{ primary.reason }}
            </p>
            <p
              v-else-if="!primary && Number(doc.docstatus) === 1"
              class="break-words text-base text-ink-gray-8"
            >
              <template v-if="!summaryLine"
                >{{ __('Nothing left to receive on this purchase.') }}
              </template>
              <RouterLink
                class="text-ink-blue-link underline"
                :to="{ name: 'Compras', query: { segment: 'por-recibir' } }"
                >{{ __('Back to the queue') }}</RouterLink
              >
            </p>
            <div class="flex flex-wrap gap-2 pt-2" data-testid="orden-next">
              <!-- A save or a confirmation on its way: where its step was,
                   until the server says; «Revisar y confirmar» waits for it. -->
              <SavingPill
                v-if="writingLabel"
                :label="writingLabel"
                data-orden-escribiendo
              />
              <button
                v-for="(step, i) in nextSteps"
                :key="step.key"
                type="button"
                :class="['press', i === 0 ? BTN.filled : BTN.tonal]"
                :disabled="busy && step.busy"
                :data-step="step.key"
                :data-testid="step.testid"
                @click="step.run()"
              >
                <span :class="[step.icon, 'size-5']" aria-hidden="true" />
                {{ step.label }}
              </button>
            </div>
          </section>

          <!-- Editor: draft purchases only, never a submitted one. -->
          <section
            v-if="editing"
            class="space-y-4 px-4"
            :aria-label="__('Purchase details', null, 'Compras')"
          >
            <div class="compra-fields grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
              <ComprasPicker
                v-model="form.supplier"
                class="sm:col-span-2"
                :display="form.supplier_label"
                :label="__('Supplier', null, 'Compras')"
                :placeholder="__('Search supplier')"
                :empty-text="__('No supplier you can use matches.')"
                :invalid="showMissing && missing.includes('supplier')"
                :load="(q) => comprasApi('suppliers', { search: q })"
                @pick="pickSupplier"
              />
              <ComprasPicker
                v-model="form.set_warehouse"
                :display="form.set_warehouse"
                :label="__('Destination warehouse', null, 'Compras')"
                :placeholder="__('Search warehouse')"
                :empty-text="__('No warehouse of this company you can use.')"
                :invalid="showMissing && missing.includes('warehouse')"
                :disabled="!form.company"
                :load="
                  (q) =>
                    comprasApi('warehouses', {
                      company: form.company,
                      search: q,
                    })
                "
              />
              <!-- One company to buy for: nothing to choose, so no field. -->
              <label v-if="companies.length > 1 || !form.company" class="block">
                <span class="mb-1 block text-sm text-ink-gray-7">{{
                  __('Company', null, 'Compras')
                }}</span>
                <span class="relative block">
                  <select
                    :value="form.company"
                    class="compra-campo w-full appearance-none pr-9"
                    data-testid="compra-empresa"
                    @change="pickCompany($event.target.value)"
                  >
                    <option
                      v-for="option in companyOptions"
                      :key="option.value"
                      :value="option.value"
                    >
                      {{ option.label }}
                    </option>
                  </select>
                  <span
                    class="lucide-chevron-down pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </span>
              </label>
              <div class="sm:col-span-2">
                <span class="mb-1 block text-sm text-ink-gray-7">{{
                  __('Delivery date', null, 'Compras')
                }}</span>
                <DateField
                  v-model="form.schedule_date"
                  mode="date"
                  :label="__('Delivery date', null, 'Compras')"
                />
              </div>
            </div>
            <p
              v-if="missing.length && showMissing"
              role="status"
              class="text-base text-ink-amber-9"
            >
              {{ __('Missing: {0}.', [missingText]) }}
              <RouterLink
                v-if="isNew && missing.includes('supplier')"
                class="ml-1 underline"
                :to="{
                  name: 'Contactos',
                  query: { return_to: route.fullPath },
                }"
                >{{ __('Add a supplier in Contactos') }}</RouterLink
              >
              <button
                v-if="!isNew"
                type="button"
                class="ml-1 min-h-11 underline"
                @click="
                  openHandoff(
                    'setup',
                    __('Ask for setup'),
                    __(
                      'Ask someone to add the missing supplier, warehouse or configuration.',
                    ),
                  )
                "
              >
                {{ __('Ask for setup') }}
              </button>
            </p>

            <!-- The lines as a table: one header from 640 px, a label per
                 field on the phone; the add field and scan close it. -->
            <div>
              <h2
                class="flex items-baseline gap-2 pb-1 text-base font-semibold text-ink-gray-9"
              >
                <span class="flex-1">{{
                  __('Items ({0})', [form.items.length])
                }}</span>
                <span
                  v-if="formTotal"
                  class="num text-md font-semibold text-ink-gray-9"
                  data-testid="compra-total"
                  >{{ money(formTotal, doc.currency) }}</span
                >
              </h2>
              <div
                v-if="form.items.length"
                class="compra-linea hidden border-b border-outline-gray-2 py-1.5 text-sm text-ink-gray-6 sm:grid"
                aria-hidden="true"
              >
                <span>{{ __('Item', null, 'Compras') }}</span>
                <span class="text-right">{{
                  __('Quantity', null, 'Compras')
                }}</span>
                <span>{{ __('Unit', null, 'Compras') }}</span>
                <span class="text-right">{{ __('Price (optional)') }}</span>
                <span class="text-right">{{
                  __('% disc.', null, 'Compras')
                }}</span>
                <span class="text-right">{{
                  __('Total', null, 'Compras')
                }}</span>
                <span />
              </div>
              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="(row, index) in form.items"
                  :key="row.key"
                  class="compra-linea relative grid grid-cols-2 gap-2 py-3 sm:items-center sm:py-2"
                  :data-compra-linea="row.item_code"
                >
                  <div class="col-span-2 min-w-0 pr-11 sm:col-span-1 sm:pr-0">
                    <p
                      class="break-words text-base font-medium text-ink-gray-9"
                    >
                      {{ row.item_label || row.item_code }}
                    </p>
                    <p class="break-words text-sm text-ink-gray-6">
                      {{ row.item_code
                      }}<template v-if="row.material_request">
                        , {{ __('from {0}', [row.material_request]) }}</template
                      ><template
                        v-if="
                          row.warehouse && row.warehouse !== form.set_warehouse
                        "
                      >
                        , {{ __('to {0}', [row.warehouse]) }}
                        <button
                          type="button"
                          class="underline"
                          @click="row.warehouse = form.set_warehouse"
                        >
                          {{ __('use destination') }}
                        </button></template
                      ><template v-if="row.tracked">
                        ,
                        {{ __('serial/batch: reviewed on receipt') }}</template
                      >
                    </p>
                    <p
                      v-if="
                        row.note &&
                        Number(row.qty) === row.note_for?.qty &&
                        row.uom === row.note_for?.uom
                      "
                      class="text-sm text-ink-gray-6"
                    >
                      {{ row.note }}
                    </p>
                  </div>
                  <label class="block min-w-0">
                    <span
                      class="mb-1 block text-xs text-ink-gray-6 sm:sr-only"
                      >{{ __('Quantity', null, 'Compras') }}</span
                    >
                    <input
                      v-model="row.qty"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      step="any"
                      class="compra-campo num w-full text-right"
                    />
                  </label>
                  <label class="block min-w-0">
                    <span
                      class="mb-1 block text-xs text-ink-gray-6 sm:sr-only"
                      >{{ __('Unit', null, 'Compras') }}</span
                    >
                    <select
                      v-model="row.uom"
                      class="compra-campo w-full truncate"
                      :disabled="(row.uoms || []).length < 2"
                    >
                      <option
                        v-for="u in row.uoms?.length
                          ? row.uoms
                          : [{ uom: row.uom }]"
                        :key="u.uom"
                        :value="u.uom"
                      >
                        {{
                          u.factor && u.factor !== 1
                            ? `${u.uom} (×${u.factor})`
                            : u.uom
                        }}
                      </option>
                    </select>
                  </label>
                  <label class="block min-w-0">
                    <span
                      class="mb-1 block text-xs text-ink-gray-6 sm:sr-only"
                      >{{ __('Price (optional)') }}</span
                    >
                    <input
                      v-model="row.rate"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      step="any"
                      class="compra-campo num w-full text-right"
                    />
                  </label>
                  <label class="block min-w-0">
                    <span
                      class="mb-1 block text-xs text-ink-gray-6 sm:sr-only"
                      >{{ __('% disc.', null, 'Compras') }}</span
                    >
                    <input
                      v-model="row.discount_percentage"
                      type="number"
                      inputmode="decimal"
                      min="0"
                      max="100"
                      step="any"
                      :disabled="ruleLocked(row, form)"
                      class="compra-campo num w-full text-right"
                    />
                  </label>
                  <p
                    class="num col-span-2 self-center text-right text-base font-semibold text-ink-gray-9 sm:col-span-1"
                  >
                    {{
                      lineAmount(row) === null
                        ? ''
                        : money(lineAmount(row), doc.currency)
                    }}
                  </p>
                  <button
                    type="button"
                    class="press absolute right-0 top-2 flex size-11 items-center justify-center rounded-full text-ink-gray-6 sm:static sm:size-9 [@media(hover:hover)]:hover:bg-surface-gray-2 [@media(hover:hover)]:hover:text-ink-gray-9"
                    :aria-label="
                      __('Remove {0}', [row.item_label || row.item_code])
                    "
                    :title="__('Remove {0}', [row.item_label || row.item_code])"
                    @click="form.items.splice(index, 1)"
                  >
                    <LucideTrash2 class="size-5" aria-hidden="true" />
                  </button>
                  <p
                    v-if="linePriceNote(row)"
                    class="col-span-2 break-words text-sm sm:col-span-7"
                    :class="
                      ruleLocked(row, form)
                        ? 'text-ink-green-8'
                        : 'text-ink-gray-6'
                    "
                  >
                    {{ linePriceNote(row) }}
                  </p>
                </li>
                <li class="flex items-end gap-2 pt-3">
                  <ComprasPicker
                    class="min-w-0 flex-1"
                    model-value=""
                    bare
                    :label="__('Add item')"
                    :placeholder="__('Search item, code or barcode')"
                    :empty-text="
                      __('Only existing purchasable items appear here.')
                    "
                    clear-on-pick
                    :load="(q) => comprasApi('items', { search: q })"
                    @pick="addItem"
                  />
                  <button
                    type="button"
                    class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 sm:size-10 [@media(hover:hover)]:hover:bg-surface-gray-3"
                    :aria-label="__('Scan a code', null, 'Compras')"
                    :title="__('Scan a code', null, 'Compras')"
                    data-testid="compra-escanear"
                    @click="scanItem"
                  >
                    <span
                      class="lucide-scan-barcode size-5"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              </ul>
            </div>
            <OrdenMasDatos
              :values="moreForm"
              :company="form.company"
              :currency="doc.currency || tenantCurrency()"
              :order-rules="isNew ? [] : doc.order_rules || []"
              :can-ignore="
                isNew
                  ? Boolean(boot?.capabilities?.ignore_rules)
                  : Boolean(doc.can_ignore_pricing_rule)
              "
              :can-ship="Boolean(boot?.capabilities?.shipping)"
              :supplier="form.supplier"
              :supplier-changed="supplierChanged"
              @patch="(patch) => Object.assign(form, patch)"
            />
            <div
              class="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t border-outline-gray-2 bg-surface-base p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:static sm:border-0 sm:p-0 sm:pt-1"
            >
              <p
                v-if="form.items.length"
                class="min-w-0 flex-1 truncate text-sm text-ink-gray-6 sm:hidden"
                data-testid="compra-resumen"
              >
                <span
                  v-if="formTotal"
                  class="num block text-md font-semibold text-ink-gray-9"
                  >{{ money(formTotal, doc.currency) }}</span
                >
                {{
                  formPieces === '1'
                    ? __('1 piece', null, 'Compras')
                    : __('{0} pieces', [formPieces], 'Compras')
                }}
              </p>
              <button
                type="button"
                :class="[
                  'press sm:flex-none',
                  form.items.length ? '' : 'flex-1',
                  BTN.filled,
                ]"
                :disabled="busy"
                data-testid="compra-guardar"
                @click="save"
              >
                <span
                  :class="[
                    busy ? 'lucide-loader-circle animate-spin' : 'lucide-check',
                    'size-5',
                  ]"
                  aria-hidden="true"
                />
                {{ isNew ? __('Save purchase') : __('Save changes') }}
              </button>
              <button
                v-if="!isNew"
                type="button"
                :class="['press', BTN.tonal]"
                @click="cancelEditing"
              >
                {{ __('Cancel', null, 'Compras') }}
              </button>
            </div>
          </section>

          <!-- Lines of a saved purchase: ordered, received, in a draft
               receipt, missing; then the totals with their taxes. -->
          <section v-if="viewing" class="px-4" aria-labelledby="orden-items">
            <h2
              id="orden-items"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Items ({0})', [data.rows_scope?.total || rows.length]) }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="row in shownRows"
                :key="row.name"
                class="flex min-w-0 gap-3 py-3"
              >
                <div class="min-w-0 flex-1">
                  <p class="break-words text-base text-ink-gray-9">
                    {{ row.item_name || row.item_code }}
                  </p>
                  <p class="break-words text-sm text-ink-gray-6">
                    {{
                      [
                        row.item_code,
                        row.warehouse ||
                          (row.warehouse_restricted
                            ? __('restricted warehouse')
                            : ''),
                        row.material_request,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    }}
                  </p>
                  <p
                    v-if="Number(doc.docstatus) === 1"
                    class="pt-0.5 text-sm"
                    :class="
                      row.remaining_qty > 0
                        ? 'text-ink-gray-8'
                        : 'text-ink-green-8'
                    "
                  >
                    {{ rowProgress(row) }}
                  </p>
                  <p
                    v-if="Number(row.discount_percentage) > 0"
                    class="pt-0.5 text-sm text-ink-green-8"
                  >
                    {{ rowDiscount(row) }}
                  </p>
                  <p v-if="row.tracked" class="pt-0.5 text-sm text-ink-amber-9">
                    {{ __('Needs serial/batch review when it arrives.') }}
                  </p>
                </div>
                <div class="num shrink-0 text-right tabular-nums">
                  <p class="text-base text-ink-gray-9">
                    {{ formatQty(row.qty, row.uom) }}
                  </p>
                  <p
                    v-if="row.uom !== row.stock_uom"
                    class="text-sm text-ink-gray-6"
                  >
                    = {{ formatQty(row.stock_qty, row.stock_uom) }}
                  </p>
                  <p class="text-sm text-ink-gray-6">
                    {{ money(row.amount, doc.currency) }}
                  </p>
                </div>
              </li>
            </ul>
            <button
              v-if="rows.length > shownRows.length"
              type="button"
              :class="['press mt-1', BTN.text]"
              data-testid="orden-items-more"
              @click="allRows = true"
            >
              {{ __('Show {0} more items', [rows.length - shownRows.length]) }}
            </button>
            <button
              v-else-if="data.rows_scope?.has_more"
              type="button"
              :class="['press mt-1', BTN.text]"
              @click="loadMoreRows"
            >
              {{ __('Show more items') }}
            </button>
          </section>
          <!-- The engine's totals and Datos come back once its record reads
               the order on screen: never a total from before a save. -->
          <DocTotals
            v-if="viewing && !kitStale && kit.record.value?.totals"
            :totals="kit.record.value.totals"
            :taxes="kit.record.value.taxes"
            :currency="doc.currency || tenantCurrency()"
            :docstatus="Number(doc.docstatus)"
          />

          <!-- The order's own data as rows; Datos lists the rest. -->
          <section v-if="viewing" class="px-4" aria-labelledby="orden-datos">
            <h2
              id="orden-datos"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Purchase details', null, 'Compras') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="fact in facts"
                :key="fact.key"
                class="flex min-h-14 min-w-0 items-center gap-3 py-2"
              >
                <span
                  class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                  aria-hidden="true"
                >
                  <span :class="[fact.icon, 'size-5']" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm text-ink-gray-6">{{ fact.label }}</span>
                  <span class="flex flex-wrap gap-x-3 break-words text-base">
                    <template v-if="fact.links">
                      <RouterLink
                        v-for="link in fact.links"
                        :key="link.name"
                        class="min-h-11 py-2 text-ink-blue-link underline sm:min-h-0 sm:py-0"
                        :to="link.to"
                        >{{ link.name }}</RouterLink
                      >
                    </template>
                    <template v-else>{{ fact.value }}</template>
                  </span>
                </span>
              </li>
            </ul>
          </section>
          <DatosList
            v-if="viewing && !kitStale && kit.record.value?.fields?.length"
            :fields="kit.record.value.fields"
            :hide="DATOS_SHOWN"
            :currency="doc.currency || tenantCurrency()"
            :boot="shellBoot"
          />
        </div>

        <aside
          v-if="!isNew && doc.name"
          class="flex min-w-0 flex-col gap-5 pt-5 lg:pt-4"
        >
          <RecordQuickButtons
            doctype="Purchase Order"
            :name="doc.name"
            class="px-4"
          />

          <DocumentChainStrip
            doctype="Purchase Order"
            :name="doc.name"
            class="px-4"
          />

          <!-- Escáner's side: the receipts that brought the goods, labels. -->
          <BillAlmacen
            :rows="almacenRows"
            :bill="doc.name"
            doctype="Purchase Order"
          />

          <!-- The supplier's discounts: ERPNext applies them on every save. -->
          <OrdenDescuentos
            :discounts="data.discounts || {}"
            :supplier="doc.supplier || ''"
            :currency="doc.currency || tenantCurrency()"
            :return-to="returnHere"
          />

          <!-- Gastos' side: the supplier bills of this order. -->
          <section class="px-4" aria-labelledby="orden-facturas">
            <h2
              id="orden-facturas"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Billing', null, 'Compras') }}
            </h2>
            <p class="break-words text-base text-ink-gray-7">
              {{
                doc.billing_pending
                  ? __(
                      'The supplier bill is pending. Bills are registered and paid in Gastos.',
                    )
                  : Number(doc.docstatus) === 1
                    ? __('Billed.', null, 'Compras')
                    : __('Billing starts after the purchase is confirmed.')
              }}
            </p>
            <ul
              v-if="data.bills?.length"
              class="divide-y divide-outline-gray-1"
              data-order-bills
            >
              <li v-for="b in data.bills" :key="b.name">
                <RouterLink
                  class="press flex min-h-14 w-full items-center gap-3 rounded-6 py-2 [@media(hover:hover)]:hover:bg-surface-gray-1"
                  :to="billRoute(b.name, returnHere)"
                >
                  <span
                    class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                    aria-hidden="true"
                  >
                    <span class="lucide-receipt size-5" />
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="break-words text-base text-ink-gray-9">{{
                      b.bill_no || b.name
                    }}</span>
                    <span class="text-sm text-ink-gray-6">{{
                      billState(b)
                    }}</span>
                  </span>
                </RouterLink>
              </li>
            </ul>
            <RouterLink
              v-if="gastosOn && Number(doc.docstatus) === 1"
              class="inline-block min-h-11 py-2 text-base text-ink-blue-link underline"
              :to="orderBillsRoute(doc.name)"
              >{{ __('See this order’s bills in Gastos') }}</RouterLink
            >
          </section>

          <section
            v-if="data.followups?.rows?.length"
            class="px-4"
            aria-labelledby="orden-seguimiento"
          >
            <h2
              id="orden-seguimiento"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Assigned', null, 'Compras') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="task in data.followups.rows"
                :key="task.name"
                class="flex min-h-14 min-w-0 items-center gap-3 py-2"
              >
                <span
                  class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                  aria-hidden="true"
                >
                  <span class="lucide-list-checks size-5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="break-words text-base text-ink-gray-9">{{
                    task.description
                  }}</span>
                  <span class="text-sm text-ink-gray-6">{{
                    formatDay(task.date)
                  }}</span>
                </span>
              </li>
            </ul>
          </section>

          <ArchivosRegistroPanel
            v-if="archivosEnabled"
            class="px-4"
            doctype="Purchase Order"
            :name="doc.name"
            :return-to="`/crm${route.fullPath}`"
            :return-label="__('Compras', null, 'Compras')"
          />
          <!-- Shell SPEC §6 DD2: the engine's «Creado desde», Conexiones,
               Actividad and the sheets behind «⋯». -->
          <RecordKit :kit="kit" :title="doc.party || ''" />
        </aside>
      </div>
    </div>

    <!-- «Revisar y confirmar»: what is committed with the supplier. -->
    <ConfirmSheet
      v-model:open="reviewOpen"
      :copy="reviewCopy"
      :error="reviewError || confirmProblem"
      @confirm="confirm"
    />

    <HandoffDialog
      v-if="!isNew"
      v-model="handoff.open"
      doctype="Purchase Order"
      :name="doc.name || ''"
      :action="handoff.action"
      :title="handoff.title"
      :reason="handoff.reason"
      @sent="load"
    />

    <!-- A confirmed purchase: its lines, the supplier's confirmation and the
         delivery date, and its state (Desk's «Update Items» and «Estado»). -->
    <OrdenCambiarLineas
      v-if="!isNew"
      v-model:open="linesOpen"
      :rows="rows"
      :currency="doc.currency || tenantCurrency()"
      :busy="busy"
      :error="sheetError"
      @save="saveLines"
    />
    <OrdenConfirmacion
      v-if="!isNew"
      v-model:open="detailsOpen"
      :document="doc"
      :busy="busy"
      :error="sheetError"
      @save="saveDetails"
    />
    <OrdenEstado
      v-if="!isNew"
      v-model:open="estado.open"
      :mode="estado.mode"
      :busy="busy"
      :error="sheetError"
      @confirm="(reason) => setStatus(estado.mode, reason)"
    />
    <OrdenReparaciones
      v-if="reparaciones && doc?.name"
      :open="reparaciones"
      :order="doc.name"
      @close="reparaciones = false"
      @linked="load"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  onBeforeUnmount,
  nextTick,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { ArchivosRegistroPanel } from '@/components/archivos'
import { AppBar, DateField, EmptyState, StatusChip } from '@/components/ui'
import ComprasPicker from '@/components/compras/ComprasPicker.vue'
import HandoffDialog from '@/components/compras/HandoffDialog.vue'
import OrdenDescuentos from '@/components/compras/OrdenDescuentos.vue'
import OrdenMasDatos from '@/components/compras/OrdenMasDatos.vue'
import OrdenCambiarLineas from '@/components/compras/OrdenCambiarLineas.vue'
import OrdenConfirmacion from '@/components/compras/OrdenConfirmacion.vue'
import OrdenEstado from '@/components/compras/OrdenEstado.vue'
const OrdenReparaciones = defineAsyncComponent(
  () => import('@/components/compras/OrdenReparaciones.vue'),
)
import ApprovalAsk from '@/components/pendientes/ApprovalAsk.vue'
import ConfirmSheet from '@/components/documentos/ConfirmSheet.vue'
import DatosList from '@/components/documentos/DatosList.vue'
import DocTotals from '@/components/documentos/DocTotals.vue'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import BillAlmacen from '@/components/gastos/BillAlmacen.vue'
import DocumentChainStrip from '@/components/common/DocumentChainStrip.vue'
const RecordQuickButtons = defineAsyncComponent(
  () => import('@/components/disparadores/RecordQuickButtons.vue'),
)
import SavingPill from '@/components/gastos/SavingPill.vue'
import PresupuestoChip from '@/components/presupuesto/PresupuestoChip.vue'
import { isMobile } from '@/composables/breakpoint'
import { etiquetasHref } from '@/composables/useEtiquetas'
import { preciosHref, sourceName } from '@/composables/preciosLink'
import { pricesRow } from '@/components/gastos/billAlmacen'
import { recordActionsFor } from '@/documentos/acciones'
import { BTN } from '@/documentos/tools'
import { openScan } from '@/components/escaneo/scanDoor'
import { shellBoot } from '@/composables/muelleShell'
import { appleKeys, registerPageShortcuts } from '@/composables/shellKeyboard'
import { hoyLive } from '@/composables/useHoy'
import { isTypingTarget, moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { keyAction } from '@/utils/powerList'
import { orderBillsRoute, resendLost } from '@/composables/useGastos'
import {
  NEW_BILL,
  billRefusals,
  newBillQuery,
  startBilling,
  takeBillRefusal,
} from '@/composables/useBillRegistrations'
import { useTapWrites } from '@/composables/useTapWrites'
import { can } from '@/vendor/muelle-shell/contracts'
import { formatDay } from '@/utils/contactos'
import { dayDiff, formatQty, parseServerDate, unitLabel } from '@/utils/display'
import StageSteps from '@/components/documentos/StageSteps.vue'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import { documentRoute } from '@/documentos/registry'
import { loadCameraSheet } from '@/components/captura/cameraDoor'
import { arrivalApi } from '@/composables/useProductos'
import { shootProducts, whyNot } from '@/composables/useProductPhotos'
import {
  CHANGE_ICONS,
  MISSING_LABELS,
  ORDER_PICKS,
  RECORD_KEYS,
  billRoute,
  clearDraft,
  comprasApi,
  comprasBoot,
  createOrder,
  followDestination,
  forgetCompanyData,
  forgetSupplierData,
  loadComprasBoot,
  loadDraft,
  loadWholeOrder,
  missingFields,
  money,
  moreFrom,
  moreValues,
  netRate,
  orderPayload,
  outcomeUnknown,
  parseDone,
  pendingSave,
  prefillFromQuery,
  prefillLine,
  problemOf,
  reapplyRows,
  returnWithDone,
  qty,
  recordShortcuts,
  requestId,
  rowPrice,
  ruleLocked,
  safeReturn,
  saveDraft,
  receiptRoute,
  statusLabel,
} from '@/composables/useCompras'
import {
  dismissRegistration,
  followRegistrations,
  newReceiptRoute,
  orderSeedLines,
  refusals,
  registrations,
  retryRegistration,
  startReceiving,
  takeRefusal,
} from '@/composables/useRecepcion'
import { whenIdle } from '@/utils/idleWarm'
import LucideTrash2 from '~icons/lucide/trash-2'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({ name: { type: String, default: '' } })
const route = useRoute()
const router = useRouter()
const boot = comprasBoot
const phone = isMobile
const isNew = computed(() => !props.name)
// Supplier bills of this order: for bill readers (an employee filing expenses has Gastos too).
const gastosOn = computed(() => can(shellBoot.value, 'gastos', 'read'))
const budgetOn = computed(() => can(shellBoot.value, 'gastos', 'presupuesto'))
// Files on this record come from Archivos when the worker has it.
const archivosEnabled = computed(() =>
  moduleEnabled(shellBoot.value, 'archivos'),
)
const data = ref({})
const rows = ref([])
const loading = ref(false)
const loaded = ref(false)
const busy = ref(false)
const problem = ref(null)
const guard = ref(null)
const editing = ref(false)
const triedSave = ref(false)
// A new purchase starts empty: no red until the user tries to save.
const showMissing = computed(() => triedSave.value || !isNew.value)
const reviewOpen = ref(false)
// Why the last «Confirmar compra» did not go: the review opens again with it.
const confirmProblem = ref('')
watch(reviewOpen, (open) => {
  if (!open) confirmProblem.value = ''
})
// «Guardar» and «Confirmar compra» answer at the tap: the write queues here and
// `writing` says which one is on its way ('save' | 'confirm') until it answers.
const writes = useTapWrites()
const writing = ref('')
// The order on screen as a record: the server's, or a new one's form while
// its save answers.
const viewing = computed(
  () => !editing.value && (!isNew.value || Boolean(writing.value)),
)
const writingLabel = computed(() =>
  writing.value === 'save'
    ? __('Saving…')
    : writing.value === 'confirm'
      ? __('Confirming…')
      : '',
)
// The page's scroller: the order that replaces the editor (and the editor that
// comes back with why) shows from its top, never at the editor's offset.
const scroller = ref(null)
const toTop = () => nextTick(() => scroller.value?.scrollTo?.({ top: 0 }))
// A write's own realtime echo, until a moment after its answer painted it.
const OWN_MS = 4000
let ownUntil = 0
let gone = false
const conflict = ref(null)
const doneNotice = ref('')
const draftNotice = ref('')
const companies = ref([])
const handoff = reactive({ open: false, action: '', title: '', reason: '' })
const pending = {
  save: null,
  confirm: null,
  receive: null,
  bill: null,
  lines: null,
  details: null,
  status: null,
}
// A confirmed purchase's sheets: its lines, its confirmation and delivery, its state.
const linesOpen = ref(false)
const detailsOpen = ref(false)
const estado = reactive({ open: false, mode: 'hold' })
const sheetOpen = computed(
  () => linesOpen.value || detailsOpen.value || estado.open,
)
// A refusal shows in the open sheet, beside what the worker typed.
const sheetError = computed(() =>
  sheetOpen.value && problem.value
    ? [problem.value.title, problem.value.detail].filter(Boolean).join('. ')
    : '',
)
watch(sheetOpen, (open) => {
  if (!open && problem.value?.kind !== 'offline') problem.value = null
})
let lastCall = null
let rowKey = 0

const blankForm = () => ({
  name: '',
  modified: '',
  supplier:
    typeof route.query.supplier === 'string' ? route.query.supplier : '',
  supplier_label: '',
  company: boot.value?.default_company || '',
  schedule_date: '',
  set_warehouse: prefillFromQuery(route.query).warehouse,
  ...moreFrom(),
  more_base: moreValues(moreFrom()),
  items: [],
})
const form = reactive(blankForm())
// «Más datos» as the section edits them (useCompras moreFrom keys).
const MORE_KEYS = Object.keys(moreFrom())
const moreForm = computed(() =>
  Object.fromEntries(MORE_KEYS.map((key) => [key, form[key]])),
)
const doc = computed(() => data.value.document || {})
// The engine's shared record parts (Shell SPEC §6 DD2/DD5): loaded after paint.
const kit = useRecordKit('Purchase Order', {
  name: () => props.name,
  title: () => doc.value.party || '',
  modified: () => doc.value.modified,
  changed: () => load(),
})
// From a save's tap until the engine's record reads the saved order: its
// totals and Datos are the version before the save, so they wait.
const kitStale = ref(false)
function settleKit() {
  const at = kit.record.value?.modified
  if (kitStale.value && !writing.value && at && at >= doc.value.modified)
    kitStale.value = false
}
watch(() => [kit.record.value?.modified, doc.value.modified], settleKit)
// «Confirmar compra» moves the order to its next step at the tap; the engine's
// stages take over once its record reads the confirmed order.
const stages = computed(() => {
  const all = kit.stages.value
  const ahead =
    writing.value === 'confirm' ||
    (Number(doc.value.docstatus) === 1 &&
      Number(kit.record.value?.header?.docstatus) === 0)
  if (!all || !ahead) return all
  const at = all.findIndex((stage) => stage.current)
  if (at < 0 || at + 1 >= all.length) return all
  return all.map((stage, i) => ({
    ...stage,
    done: stage.done || i <= at,
    current: i === at + 1,
  }))
})
// A delivery that should have arrived and has not: red, with the days.
const lateDays = computed(() => {
  const d = doc.value
  if (Number(d.docstatus) !== 1 || Number(d.per_received) >= 100) return 0
  if (['Closed', 'Completed', 'On Hold'].includes(d.status)) return 0
  const date = parseServerDate(d.schedule_date)
  const diff = date ? dayDiff(date) : 0
  return diff < 0 ? -diff : 0
})
const missing = computed(() => missingFields(form))
const missingText = computed(() =>
  missing.value
    .map((key) => __(MISSING_LABELS[key], null, 'Compras'))
    .join(', '),
)
const companyOptions = computed(() => [
  { label: __('Choose a company'), value: '' },
  ...companies.value.map((c) => ({ label: c.label, value: c.value })),
])
const primary = computed(() =>
  (data.value.actions || []).find((action) => action.primary),
)
// The other next steps (registering the bill while goods still arrive).
const secondary = computed(() =>
  (data.value.actions || []).filter(
    (action) =>
      !action.primary &&
      action.key === 'bill' &&
      (action.allowed || action.resolve),
  ),
)
// What a confirmed purchase still lets change (service `changes`).
const changes = computed(() => data.value.changes || [])
// The supplier picked in this edit is not the saved one: its contact and
// address come with the save.
const supplierChanged = computed(
  () =>
    editing.value &&
    !isNew.value &&
    Boolean(form.supplier) &&
    form.supplier !== (doc.value.supplier || ''),
)
// The queue this order was opened from, kept through Escáner and Gastos.
const listQuery = computed(() =>
  typeof route.query.list === 'string' &&
  (route.query.list.startsWith('/compras') ||
    route.query.list.startsWith('/documentos/'))
    ? route.query.list
    : '',
)
const returnHere = computed(() => {
  const path = `/crm/compras/orden/${encodeURIComponent(props.name)}`
  return listQuery.value
    ? `${path}?${new URLSearchParams({ list: listQuery.value })}`
    : path
})
const doneBill = ref('')
// Back from a new supplier discount: one tap saves the draft so ERPNext applies it.
const doneRule = ref(false)

const title = computed(() => {
  if (isNew.value && !writing.value) return __('New purchase')
  return loaded.value
    ? doc.value.party || __('Supplier not visible')
    : __('Compras', null, 'Compras')
})
const kindLine = computed(() =>
  doc.value.name
    ? __('Purchase order {0}', [doc.value.name])
    : __('Purchase order'),
)
const chip = computed(() => {
  if (writing.value) return { label: writingLabel.value, tone: 'info' }
  const label = statusLabel(doc.value)
  const docstatus = Number(doc.value.docstatus)
  if (docstatus === 0) return { label, tone: 'warning' }
  if (docstatus === 2) return { label, tone: 'neutral' }
  if (lateDays.value) return { label, tone: 'danger' }
  if (doc.value.status === 'On Hold') return { label, tone: 'warning' }
  if (['Completed', 'Closed'].includes(doc.value.status))
    return { label, tone: 'success' }
  return { label, tone: 'info' }
})
const lateText = computed(() =>
  lateDays.value === 1
    ? __('1 day late', null, 'Compras')
    : __('{0} days late', [lateDays.value], 'Compras'),
)

// ── the hero's steps: the engine's next step first (filled), then billing,
const STEP_ICONS = {
  confirm: 'lucide-check',
  receive: 'lucide-scan-barcode',
  bill: 'lucide-receipt',
  edit: 'lucide-pencil',
}
const canEdit = computed(
  () =>
    !!doc.value.can_write &&
    Number(doc.value.docstatus) === 0 &&
    !writing.value,
)
const canPrint = computed(() => !!kit.record.value?.actions?.print?.allowed)
const nextSteps = computed(() => {
  const out = []
  // A save or a confirmation on its way: its pill holds the steps' place.
  if (writing.value) return out
  const p = primary.value
  if (p?.allowed)
    out.push({
      key: p.key,
      label: p.label,
      icon: STEP_ICONS[p.key] || 'lucide-check',
      busy: true,
      run: () => runAction(p),
    })
  else if (p?.resolve)
    out.push({
      key: `resolve-${p.key}`,
      label: p.resolve.label,
      icon: p.resolve.kind === 'edit' ? 'lucide-pencil' : 'lucide-send',
      run: () => resolve(p),
    })
  if (p && !p.allowed && p.resolve?.recheck)
    out.push({
      key: 'recheck',
      label: __('Check again'),
      icon: 'lucide-refresh-cw',
      run: recheck,
    })
  // Escáner is not ready here: the receipt can still be made in Muelle, as
  // a draft from ERPNext's mapper (the engine's «Recibir»).
  if (receiveHere.value)
    out.push({
      key: 'receive-here',
      label: __('Receive without Escáner'),
      icon: 'lucide-truck',
      testid: 'compra-recibir-aqui',
      run: receiveInMuelle,
    })
  for (const action of secondary.value)
    out.push({
      key: action.key,
      label: action.allowed ? action.label : action.resolve?.label,
      icon: STEP_ICONS[action.key] || 'lucide-send',
      busy: true,
      run: () => (action.allowed ? runAction(action) : resolve(action)),
    })
  const lines = changes.value.find((change) => change.key === 'lines')
  if (lines?.allowed)
    out.push({
      key: 'lines',
      label: lines.label,
      icon: CHANGE_ICONS.lines,
      testid: 'orden-cambiar-lineas',
      run: () => runChange(lines),
    })
  if (canEdit.value && p?.resolve?.kind !== 'edit')
    out.push({
      key: 'edit',
      label: __('Edit purchase'),
      icon: 'lucide-pencil',
      run: startEditing,
    })
  if (canPrint.value)
    out.push({
      key: 'print',
      label: __('Print', null, 'Compras'),
      icon: 'lucide-printer',
      run: () => kit.onTool('print'),
    })
  return out
})

const ROWS_SHOWN = 8
const allRows = ref(false)
const shownRows = computed(() =>
  allRows.value || rows.value.length <= ROWS_SHOWN + 1
    ? rows.value
    : rows.value.slice(0, ROWS_SHOWN),
)

const DATOS_SHOWN = [
  'supplier',
  'supplier_name',
  'company',
  'set_warehouse',
  'schedule_date',
  'transaction_date',
  'taxes_and_charges',
  'apply_discount_on',
  'additional_discount_percentage',
  'discount_amount',
  'payment_terms_template',
  'terms',
  'ignore_pricing_rule',
  'grand_total',
  'rounded_total',
  'status',
  'per_received',
  'per_billed',
  'order_confirmation_no',
  'order_confirmation_date',
  'contact_person',
  'contact_display',
  'contact_email',
  'contact_mobile',
  'supplier_address',
  'address_display',
  'shipping_address',
  'shipping_address_display',
  'billing_address',
  'billing_address_display',
  'currency',
  'conversion_rate',
  'buying_price_list',
  'project',
  'cost_center',
  'incoterm',
  'named_place',
]
const facts = computed(() => {
  const d = doc.value
  const out = []
  if (d.set_warehouse)
    out.push({
      key: 'almacen',
      icon: 'lucide-warehouse',
      label: __('Destination warehouse', null, 'Compras'),
      value: d.set_warehouse,
    })
  if (d.schedule_date)
    out.push({
      key: 'entrega',
      icon: 'lucide-calendar-clock',
      label: __('Delivery date', null, 'Compras'),
      value: formatDay(d.schedule_date),
    })
  if (d.order_confirmation_no || d.order_confirmation_date)
    out.push({
      key: 'confirmacion',
      icon: 'lucide-badge-check',
      label: __('Supplier confirmation'),
      value: [d.order_confirmation_no, formatDay(d.order_confirmation_date)]
        .filter(Boolean)
        .join(', '),
    })
  for (const fact of orderDataFacts(d)) out.push(fact)
  if (data.value.requests?.length)
    out.push({
      key: 'solicitudes',
      icon: 'lucide-clipboard-list',
      label: __('From requests'),
      links: data.value.requests.map((mr) => ({
        name: mr.name,
        to: { name: 'CompraSolicitud', params: { name: mr.name } },
      })),
    })
  if (d.company)
    out.push({
      key: 'empresa',
      icon: 'lucide-store',
      label: __('Company', null, 'Compras'),
      value: d.company,
    })
  if (d.transaction_date)
    out.push({
      key: 'fecha',
      icon: 'lucide-calendar',
      label: __('Purchase date', null, 'Compras'),
      value: formatDay(d.transaction_date),
    })
  if (d.taxes_and_charges || d.taxes_restricted)
    out.push({
      key: 'impuestos',
      icon: 'lucide-percent',
      label: __('Taxes', null, 'Compras'),
      value: d.taxes_and_charges_label || __('a template you cannot see'),
    })
  if (d.shipping_rule || d.shipping_restricted)
    out.push({
      key: 'envio',
      icon: 'lucide-truck',
      label: __('Shipping', null, 'Compras'),
      value: d.shipping_restricted
        ? __('a shipping rule you cannot see')
        : [
            d.shipping_rule_label || d.shipping_rule,
            // A rule picked in the save on its way: its charge comes with the answer.
            d.shipping_charge === undefined
              ? ''
              : Number(d.shipping_charge)
                ? money(d.shipping_charge, d.currency)
                : __('no charge'),
          ]
            .filter(Boolean)
            .join(', '),
    })
  const extra = Number(d.additional_discount_percentage) || 0
  if (extra || Number(d.discount_amount))
    out.push({
      key: 'descuento',
      icon: 'lucide-badge-percent',
      label: __('Extra discount on the whole purchase'),
      value: extra
        ? __('{0} % off', [qty(extra)])
        : __('{0} off', [money(d.discount_amount, d.currency)]),
    })
  if (d.payment_terms_template)
    out.push({
      key: 'pago',
      icon: 'lucide-wallet',
      label: __('Payment terms', null, 'Compras'),
      value: d.payment_terms_template,
    })
  if (d.terms)
    out.push({
      key: 'notas',
      icon: 'lucide-sticky-note',
      label: __('Notes for the supplier'),
      value: d.terms,
    })
  if (d.ignore_pricing_rule)
    out.push({
      key: 'sin-descuentos',
      icon: 'lucide-ban',
      label: __('Automatic discounts'),
      value: __('Not applied on this purchase'),
    })
  return out
})
// Desk's order data as rows: who at the supplier, where it goes, the money, the accounts.
function orderDataFacts(d) {
  const labels = d.labels || {}
  const restricted = d.restricted || []
  const shown = (key) =>
    restricted.includes(key) ? __('one you cannot see') : labels[key] || d[key]
  const out = []
  const add = (key, icon, label, field) => {
    if (d[field] || restricted.includes(field))
      out.push({ key, icon, label, value: shown(field) })
  }
  add('contacto', 'lucide-contact', __('Supplier contact'), 'contact_person')
  add(
    'dir-proveedor',
    'lucide-map-pin',
    __('Supplier address'),
    'supplier_address',
  )
  add('entregar-en', 'lucide-warehouse', __('Deliver to'), 'shipping_address')
  add('facturar-a', 'lucide-building-2', __('Bill to'), 'billing_address')
  if (d.incoterm)
    out.push({
      key: 'incoterm',
      icon: 'lucide-ship',
      label: __('Incoterm'),
      value: [d.incoterm, d.named_place].filter(Boolean).join(', '),
    })
  if (d.currency && d.company_currency && d.currency !== d.company_currency)
    out.push({
      key: 'moneda',
      icon: 'lucide-coins',
      label: __('Currency'),
      value: __('{0}, 1 {0} = {1}', [
        d.currency,
        money(d.conversion_rate, d.company_currency),
      ]),
    })
  add('lista', 'lucide-list', __('Price list'), 'buying_price_list')
  add('proyecto', 'lucide-folder-kanban', __('Project'), 'project')
  add('centro', 'lucide-landmark', __('Cost center'), 'cost_center')
  return out
}

const STATUS_DONE = {
  hold: () => __('The purchase is on hold.'),
  resume: () => __('The purchase is open again.'),
  close: () => __('The purchase is closed.'),
  reopen: () => __('The purchase is open again.'),
}
function runChange(change) {
  if (!change.allowed) return resolve(change)
  problem.value = null
  if (change.key === 'lines') linesOpen.value = true
  else if (change.key === 'details') detailsOpen.value = true
  else if (change.key === 'hold' || change.key === 'close')
    Object.assign(estado, { open: true, mode: change.key })
  // Resume and re-open are undone as easily as they are done: one tap.
  else setStatus(change.key)
}
async function saveLines(items) {
  try {
    await call('lines', 'update_lines', {
      name: doc.value.name,
      modified: doc.value.modified,
      items,
    })
  } catch {
    return
  }
  linesOpen.value = false
  toast.success(__('Items changed. Tell the supplier.'))
  await load()
}
async function saveDetails(values) {
  try {
    await call('details', 'save_confirmed', {
      name: doc.value.name,
      modified: doc.value.modified,
      data: values,
    })
  } catch {
    return
  }
  detailsOpen.value = false
  toast.success(__('Purchase saved'))
  await load()
}
async function setStatus(change, reason = '') {
  try {
    await call('status', 'change_status', {
      name: doc.value.name,
      modified: doc.value.modified,
      change,
      reason,
    })
  } catch {
    return
  }
  estado.open = false
  toast.success(STATUS_DONE[change]?.() || __('Purchase saved'))
  await load()
}

// The editor's supplier and company: what belonged to the previous one goes.
function pickSupplier(option) {
  form.supplier_label = option.label
  if (option.value !== (doc.value.supplier || '')) forgetSupplierData(form)
}
function pickCompany(value) {
  if (value === form.company) return
  form.company = value
  forgetCompanyData(form)
}

// A line's discount on the saved purchase, with the supplier discount that set it.
function rowDiscount(row) {
  const off = __('{0} % off', [qty(row.discount_percentage)])
  const rules = (row.rules || []).map((rule) => rule.title).filter(Boolean)
  return rules.length
    ? __('{0}, supplier discount «{1}»', [off, rules.join(', ')])
    : off
}
// Under a line in the editor: who sets its % and what it costs with it.
function linePriceNote(row) {
  const off = Number(row.discount_percentage) || 0
  const priced = row.rate !== '' && row.rate !== null && row.rate !== undefined
  const net =
    off > 0 && priced
      ? __('With the discount: {0} each.', [
          money(netRate(row.rate, off), doc.value.currency),
        ])
      : ''
  if (ruleLocked(row, form))
    return [
      __('The supplier discount «{0}» sets this % when you save.', [
        row.rules.map((rule) => rule.title).join(', '),
      ]),
      net,
    ]
      .filter(Boolean)
      .join(' ')
  return net
}
function billState(b) {
  if (Number(b.docstatus) === 0)
    return __('draft, to register', null, 'Compras')
  if (Number(b.outstanding_amount) > 0)
    return __('{0} to pay', [money(b.outstanding_amount, b.currency)])
  return __('paid', null, 'Compras')
}

// ── the warehouse side: receipts open in Recepción with the way back; labels
const labelsOn = computed(() => moduleEnabled(shellBoot.value, 'productos'))
// «Revisar precios» on what the order buys, before it arrives or after.
const pricesTo = computed(() =>
  labelsOn.value &&
  !isNew.value &&
  doc.value.name &&
  Number(doc.value.docstatus) !== 2
    ? preciosHref({
        desde: `Purchase Order:${doc.value.name}`,
        returnTo: `/crm${route.fullPath}`,
        returnLabel: sourceName('Purchase Order'),
      })
    : '',
)
const almacenRows = computed(() => {
  if (isNew.value || !doc.value.name) return []
  const out = (data.value.receipts?.rows || []).map((receipt) => ({
    key: `pr:${receipt.name}`,
    icon: 'lucide-truck',
    title: receipt.name,
    subtitle: [
      Number(receipt.docstatus) === 1
        ? __('confirmed', null, 'Compras')
        : registrations.get(receipt.name)?.state === 'registering'
          ? __('registering', null, 'Recepción')
          : __('draft, not stock yet'),
      formatDay(receipt.posting_date),
    ]
      .filter(Boolean)
      .join(' · '),
    to: receiptRoute(receipt.name, doc.value.name, listQuery.value),
  }))
  for (const bill of data.value.bills || []) {
    if (Number(bill.docstatus) !== 1 || !bill.update_stock) continue
    out.push({
      key: `pi:${bill.name}`,
      icon: 'lucide-receipt',
      title: bill.bill_no || bill.name,
      subtitle: [__('Received on bill'), formatDay(bill.posting_date)]
        .filter(Boolean)
        .join(' · '),
      to: billRoute(bill.name, returnHere.value),
    })
  }
  if (
    !out.length &&
    Number(doc.value.docstatus) === 1 &&
    Number(data.value.summary?.per_received || 0) <= 0
  )
    out.push({
      key: 'sin-recepcion',
      icon: 'lucide-truck',
      title: __('Receipts', null, 'Compras'),
      reason: __('Nothing received yet.'),
    })
  if (pricesTo.value) out.push(pricesRow(pricesTo.value))
  if (labelsOn.value && Number(doc.value.docstatus) === 1)
    out.push({
      key: 'etiquetas',
      icon: 'lucide-tag',
      title: __('Print labels'),
      subtitle: __('One per piece on this order'),
      labels: true,
    })
  return out
})

// ── the bolt: the hero's steps, prices and labels; «⋯» keeps print, share, mail ──
const reparaciones = ref(false)
const boltSteps = computed(() => {
  const out = nextSteps.value.filter((step) => step.key !== 'edit')
  // The confirmed purchase's other changes; one not the worker's asks someone.
  for (const change of changes.value) {
    if (out.some((step) => step.key === change.key)) continue
    out.push({
      key: change.key,
      label: change.allowed ? change.label : change.resolve?.label,
      icon: change.allowed ? CHANGE_ICONS[change.key] : 'lucide-send',
      run: () => runChange(change),
    })
  }
  if (pricesTo.value)
    out.push({
      label: __('Review prices'),
      icon: 'lucide-percent',
      run: () => router.push(pricesTo.value),
    })
  // A confirmed purchase is the part repairs wait for (Taller): link them here.
  if (Number(doc.value?.docstatus) === 1)
    out.push({
      label: __('For repairs', null, 'EnLinea'),
      icon: 'lucide-wrench',
      run: () => (reparaciones.value = true),
    })
  if (almacenRows.value.some((row) => row.labels))
    out.push({
      label: __('Print labels'),
      icon: 'lucide-tag',
      run: () =>
        router.push(
          etiquetasHref([], { desde: `Purchase Order:${doc.value.name}` }),
        ),
    })
  return out
})
const boltGroups = computed(() =>
  recordActionsFor({
    steps: boltSteps.value,
    canEdit: canEdit.value,
    tools: kit.tools.value,
  }),
)
function onBolt({ key }) {
  if (key === 'editar') startEditing()
  else if (key.startsWith('paso:')) boltSteps.value[Number(key.slice(5))]?.run()
  else kit.onTool(key)
}
function mail() {
  const action = kit.record.value?.actions?.email
  if (action?.allowed) kit.onTool('correo')
  else
    toast.error(action?.reason || __('This purchase cannot be sent by email.'))
}

// «Revisar y confirmar»: what is committed with the supplier, in one sentence.
const reviewCopy = computed(() => ({
  title: __('Review and confirm'),
  message: [
    __('{0}: {1} for {2} item(s), to {3}, delivery {4}.', [
      doc.value.party || doc.value.name,
      `${money(doc.value.grand_total, doc.value.currency)} (${doc.value.currency || ''})`,
      data.value.rows_scope?.total ?? rows.value.length,
      doc.value.set_warehouse || __('per item'),
      formatDay(doc.value.schedule_date) || '—',
    ]),
    __(
      'Confirming commits this purchase with the supplier. Stock moves only when goods are received.',
    ),
  ].join(' '),
  confirm: __('Confirm purchase'),
  back: __('Back', null, 'Compras'),
}))
// Never confirm from an incomplete review: every line has to be loaded.
const reviewError = computed(() =>
  data.value.rows_scope?.has_more
    ? __('Some items are still loading. Show them all before confirming.')
    : '',
)
const summaryLine = computed(() => {
  const s = data.value.summary
  if (!s || Number(doc.value.docstatus) !== 1) return ''
  if (s.ordered_qty === null || s.ordered_qty === undefined)
    return __('{0}% received · {1} item(s) pending', [
      qty(s.per_received),
      s.rows_pending,
    ])
  const unit = s.uom ? ` ${unitLabel(s.uom, s.ordered_qty)}` : ''
  return s.remaining_qty > 0
    ? __('Received {0} of {1}; {2} missing', [
        qty(s.received_qty),
        qty(s.ordered_qty) + unit,
        qty(s.remaining_qty),
      ])
    : __('Received {0} of {1}; nothing missing', [
        qty(s.received_qty),
        qty(s.ordered_qty) + unit,
      ])
})
const returnTo = computed(() => safeReturn(route.query.return_to))
const fromApprovals = computed(() =>
  /^\/crm\/pendientes(\?|$)/.test(returnTo.value || ''),
)
const backLabel = computed(() =>
  returnTo.value
    ? __('Back to {0}', [
        String(route.query.return_label || 'Compras').slice(0, 40),
      ])
    : __('Compras', null, 'Compras'),
)
const draftKey = computed(
  () => `${boot.value?.user || ''}:${props.name || 'new'}`,
)

function rowProgress(row) {
  const unit = row.uom ? ` ${unitLabel(row.uom, row.qty)}` : ''
  const parts = [
    __('Received {0} of {1}', [qty(row.received_qty), qty(row.qty) + unit]),
  ]
  if (row.in_receipt_qty)
    parts.push(__('{0} counted in a draft receipt', [qty(row.in_receipt_qty)]))
  parts.push(
    row.remaining_qty > 0
      ? __('{0} missing', [qty(row.remaining_qty)])
      : __('complete', null, 'Compras'),
  )
  return parts.join(' · ')
}

function formFrom(payload) {
  const document = payload.document || {}
  return {
    name: document.name,
    modified: document.modified,
    supplier: document.supplier || '',
    supplier_label: document.party || '',
    company: document.company || '',
    schedule_date: document.schedule_date || '',
    set_warehouse: document.set_warehouse || '',
    ...moreFrom(document),
    more_base: moreValues(moreFrom(document)),
    row_total: rows.value.length,
    items: rows.value.map((row) => ({
      key: ++rowKey,
      name: row.name,
      item_code: row.item_code,
      item_label: row.item_name,
      qty: row.qty,
      uom: row.uom,
      uoms: [
        { uom: row.uom, factor: row.conversion_factor },
        ...(row.stock_uom !== row.uom
          ? [{ uom: row.stock_uom, factor: 1 }]
          : []),
      ],
      // The price before the line's discount, so «% desc.» reads on top of it.
      rate: rowPrice(row),
      discount_percentage: Number(row.discount_percentage) || 0,
      rules: row.rules || [],
      warehouse: row.warehouse || '',
      material_request: row.material_request,
      tracked: row.tracked,
    })),
  }
}

// An answer for an order the page no longer shows (another order opened, a
// newer read went out) paints nothing.
let reading = 0
async function load() {
  const mine = ++reading
  const name = props.name
  const stale = () => mine !== reading || name !== props.name
  if (isNew.value) {
    loaded.value = true
    editing.value = true
    offerDraft()
    return
  }
  loading.value = true
  problem.value = null
  guard.value = null
  try {
    // Never confirm or edit from an incomplete review: every row page is loaded.
    const payload = await loadWholeOrder(comprasApi, name)
    if (stale()) return
    paint(payload)
    offerDraft()
  } catch (error) {
    if (stale()) return
    const p = problemOf(error)
    if (!loaded.value)
      guard.value = {
        title:
          p.kind === 'permission'
            ? __('You cannot open this purchase')
            : __('Could not open this purchase'),
        detail: p.detail,
      }
    else problem.value = p
  } finally {
    if (mine === reading) loading.value = false
  }
}
function loadMoreRows() {
  load()
}
// The order as the server says it: a read, or a write's answer.
function paint(payload) {
  data.value = payload
  rows.value = payload.rows
  loaded.value = true
  if (!editing.value) Object.assign(form, formFrom(payload))
  // A receipt confirmed since (Escáner, Desk) drops its refusal here.
  for (const receipt of payload.receipts?.rows || [])
    if (
      Number(receipt.docstatus) === 1 &&
      registrations.get(receipt.name)?.state === 'failed'
    )
      dismissRegistration(receipt.name)
}
/** A write that answered with the order (`with_order`): painted as it is, nothing reads it again, and its realtime echo is this tab's. A long order reads only its other row pages. */
function paintAnswer(order) {
  ownUntil = Date.now() + OWN_MS
  paint(order)
  if (!order.rows_scope?.has_more) return
  const name = order.document?.name
  loadWholeOrder(
    (method, args) =>
      args.row_start ? comprasApi(method, args) : Promise.resolve(order),
    name,
  ).then(
    (whole) => name === props.name && !editing.value && paint(whole),
    () => {},
  )
}

function offerDraft() {
  const stored = loadDraft(draftKey.value)
  if (!stored) return
  if (!isNew.value && stored.form.modified !== doc.value.modified) {
    draftNotice.value = __(
      'You have unsaved changes from {0} min ago, made on an older version.',
      [Math.max(1, Math.round((Date.now() - stored.at) / 60000))],
    )
  } else {
    draftNotice.value = __('You have unsaved changes from {0} min ago.', [
      Math.max(1, Math.round((Date.now() - stored.at) / 60000)),
    ])
  }
}
function recoverDraft() {
  const stored = loadDraft(draftKey.value)
  if (stored) Object.assign(form, stored.form)
  draftNotice.value = ''
  editing.value = true
}
function discardDraft() {
  clearDraft(draftKey.value)
  draftNotice.value = ''
}

watch(
  form,
  () => {
    if (editing.value && loaded.value) saveDraft(draftKey.value, form)
  },
  { deep: true },
)
// «No aplicar descuentos automáticos»: lines the supplier discount set go back
// to their price before it, as ERPNext leaves them on save.
watch(
  () => form.ignore_pricing_rule,
  (on, was) => {
    if (!editing.value || !on || was) return
    for (const row of form.items)
      if (row.rules?.length) row.discount_percentage = 0
  },
)
// One destination: rows that followed the previous one follow the new one.
watch(
  () => form.set_warehouse,
  (next, previous) => {
    if (editing.value) followDestination(form.items, previous, next)
  },
)

function startEditing() {
  if (writing.value) return
  Object.assign(form, formFrom(data.value))
  editing.value = true
}
function cancelEditing() {
  clearDraft(draftKey.value)
  editing.value = false
  Object.assign(form, formFrom(data.value))
}
// What a line comes to with its price and discount; null without a price.
function lineAmount(row) {
  if (row.rate === '' || row.rate === null || row.rate === undefined)
    return null
  return netRate(row.rate, row.discount_percentage) * (Number(row.qty) || 0)
}
const formTotal = computed(() =>
  form.items.reduce((sum, row) => sum + (lineAmount(row) || 0), 0),
)
const formPieces = computed(() =>
  formatQty(form.items.reduce((sum, row) => sum + (Number(row.qty) || 0), 0)),
)
// A code read by the camera or a gun: the purchasable item with that code.
function scanItem() {
  openScan({
    doctype: 'Purchase Order',
    onItem: async (item) => {
      const code = item?.item_code
      if (!code) return
      try {
        const options = await comprasApi('items', { search: code })
        const hit = (options || []).find((o) => o.value === code)
        if (hit) return addItem(hit)
        toast.error(
          __('{0} is not an item you can buy.', [item.item_name || code]),
        )
      } catch (error) {
        toast.error(problemOf(error).detail)
      }
    },
  })
}
function addItem(option) {
  const existing = form.items.find(
    (row) => row.item_code === option.value && !row.name,
  )
  if (existing) {
    existing.qty = Number(existing.qty || 0) + 1
    return
  }
  form.items.push({
    key: ++rowKey,
    name: '',
    item_code: option.value,
    item_label: option.label,
    qty: 1,
    uom: option.uom,
    uoms: option.uoms,
    rate: '',
    discount_percentage: '',
    rules: [],
    warehouse: '',
    tracked: option.tracked,
  })
}

async function call(kind, method, args) {
  // One id per user action; a retry after a lost answer reuses it.
  pending[kind] ||= requestId()
  lastCall = { kind, method, args }
  busy.value = true
  problem.value = null
  try {
    const result = await comprasApi(method, {
      request_id: pending[kind],
      ...args,
    })
    pending[kind] = null
    return result
  } catch (error) {
    // Same id while the outcome is unknown; a definite answer frees it.
    if (!outcomeUnknown(error)) pending[kind] = null
    problem.value = problemOf(error)
    throw error
  } finally {
    busy.value = false
  }
}
function retryLast() {
  if (!lastCall) return load()
  if (lastCall.kind === 'save') return save()
  if (lastCall.kind === 'confirm') return confirm()
  if (['lines', 'details', 'status'].includes(lastCall.kind))
    return comprasApi(lastCall.method, {
      request_id: pending[lastCall.kind],
      ...lastCall.args,
    })
      .then(() => {
        pending[lastCall.kind] = null
        linesOpen.value = detailsOpen.value = estado.open = false
        problem.value = null
        return load()
      })
      .catch((error) => (problem.value = problemOf(error)))
}

// The editor's form as a plain copy: what a save sends and a refusal gives back.
const typedCopy = () => JSON.parse(JSON.stringify(form))

/** What the device reckons a typed order comes to: the server's last total moved by what the lines changed (a new order: its lines). Taxes and charges on the change come with the answer. */
function typedTotal(typed, base) {
  const lines = (rows) => rows.reduce((sum, line) => sum + (line || 0), 0)
  const now = lines(typed.items.map(lineAmount))
  const total = base.document?.grand_total
  if (!base.document?.name || total === null || total === undefined) return now
  return (
    Number(total) +
    now -
    lines((base.rows || []).map((row) => Number(row.amount)))
  )
}

/** The order as the editor typed it, shown from the tap of «Guardar» until save_order answers: the lines and the data as typed, the total the device reckons (typedTotal). */
function typedOrder(typed, base) {
  const document = base.document || {}
  const more = Object.fromEntries(
    Object.entries(moreValues(typed)).filter(
      ([, value]) => value !== undefined,
    ),
  )
  const labels = { ...(document.labels || {}) }
  for (const key of ORDER_PICKS)
    labels[key] = typed[`${key}_label`] || typed[key] || ''
  return {
    ...base,
    document: {
      ...document,
      ...more,
      name: document.name || '',
      docstatus: 0,
      party: typed.supplier_label || document.party || '',
      supplier: typed.supplier,
      company: typed.company,
      schedule_date: typed.schedule_date,
      set_warehouse: typed.set_warehouse,
      taxes_and_charges_label: typed.taxes_label,
      shipping_rule_label: typed.shipping_label,
      shipping_charge:
        typed.shipping_rule === typed.shipping_saved
          ? typed.shipping_charge
          : undefined,
      labels,
      grand_total: typedTotal(typed, base),
      currency: typed.currency || document.currency,
    },
    rows: typed.items.map((line) => ({
      name: line.name || `nueva:${line.key}`,
      item_code: line.item_code,
      item_name: line.item_label || line.item_code,
      warehouse: line.warehouse || typed.set_warehouse,
      material_request: line.material_request,
      qty: Number(line.qty) || 0,
      uom: line.uom,
      stock_uom: line.uom,
      amount: lineAmount(line) ?? undefined,
      discount_percentage: Number(line.discount_percentage) || 0,
      rules: ruleLocked(line, typed) ? line.rules : [],
      tracked: line.tracked,
    })),
    rows_scope: { total: typed.items.length, has_more: false },
  }
}

/** «Guardar cambios» / «Guardar compra»: the editor closes at the tap on the order as typed, «Guardando…» with its device total quiet and «Revisar y confirmar» held until save_order answers with the order, which is painted as is. Refused or never answered, the editor opens again as typed, with why; a conflict shows the order as it is now beside it. */
async function save() {
  triedSave.value = true
  if (writing.value) return
  // A creation already sent is re-asked as sent, whatever the form shows now.
  const resending = isNew.value && Boolean(pendingSave(draftKey.value))
  if (
    !resending &&
    missing.value.some((key) =>
      ['supplier', 'company', 'items', 'qty', 'discount'].includes(key),
    )
  ) {
    problem.value = {
      kind: 'error',
      title: __('Not saved yet'),
      detail: __('Missing: {0}.', [missingText.value]),
    }
    return
  }
  problem.value = null
  conflict.value = null
  lastCall = { kind: 'save' }
  const typed = typedCopy()
  const before = data.value
  const name = props.name
  const key = draftKey.value
  const creating = isNew.value
  data.value = typedOrder(typed, before)
  rows.value = data.value.rows
  editing.value = false
  writing.value = 'save'
  kitStale.value = true
  toTop()
  const answer = await writes.run(
    () =>
      resendLost(() => (creating ? createNew(typed, key) : sendSave(typed))),
    { settle: false },
  )
  if (!creating && answer.status !== 'unknown') pending.save = null
  const here = !gone && props.name === name
  if (here) writing.value = ''
  if (answer.status === 'done') {
    const result = answer.result
    clearDraft(key)
    toast.success(__('Purchase saved'))
    if (result.resent)
      toast.warning(
        __(
          'The purchase was saved as first sent; changes made afterwards were not included. Review it.',
        ),
      )
    if (result.party_refreshed)
      toast.warning(
        __(
          'New supplier: its currency, taxes and address were applied. Review prices before confirming.',
        ),
      )
    if (!here) return
    if (result.order) paintAnswer(result.order)
    settleKit()
    if (creating)
      return router.replace({
        name: 'CompraOrden',
        params: { name: result.name },
        query: route.query,
      })
    if (!result.order) load()
    return
  }
  // Left meanwhile: the typed draft is kept on this device, one tap away.
  if (!here)
    return toast.error(answer.problem.detail, {
      action: {
        label: __('Open purchase'),
        onClick: () =>
          router.push(
            creating
              ? { name: 'CompraNueva' }
              : { name: 'CompraOrden', params: { name } },
          ),
      },
    })
  kitStale.value = false
  data.value = before
  rows.value = before.rows || []
  Object.assign(form, typed)
  editing.value = true
  problem.value = answer.problem
  toTop()
  if (answer.problem.kind === 'conflict' && !creating) compare()
}
// One id per save; a lost answer is asked again with it.
function sendSave(typed) {
  pending.save ||= requestId()
  return comprasApi('save_order', {
    request_id: pending.save,
    data: orderPayload(typed),
    with_order: 1,
  })
}

/** A new purchase is one stored operation until the server answers, so a lost answer plus a reload asks about the same purchase instead of making two. */
function createNew(typed, key) {
  return createOrder(
    (method, args) => comprasApi(method, { ...args, with_order: 1 }),
    key,
    typed,
  )
}

/** «Confirmar compra»: the review closes at the tap and the order moves to «Por recibir», «Confirmando…» until confirm_order answers with the order (from Pendientes it goes back at the tap). A refusal puts the step back and opens the review again with the server's words; a lost answer is first settled by reading the order. */
async function confirm() {
  if (reviewError.value || writing.value) return
  const name = doc.value.name
  const party = doc.value.party || name
  const modified = doc.value.modified
  confirmProblem.value = ''
  reviewOpen.value = false
  problem.value = null
  lastCall = { kind: 'confirm' }
  pending.confirm ||= requestId()
  const rid = pending.confirm
  writing.value = 'confirm'
  // Opened from Pendientes «Por aprobar»: the decision is taken; back to the list.
  const left = fromApprovals.value
  if (left) goBack()
  const answer = await writes.run(
    () =>
      resendLost(() =>
        comprasApi('confirm_order', {
          request_id: rid,
          name,
          modified,
          with_order: 1,
        }),
      ),
    { settle: false },
  )
  const here = () => !left && !gone && props.name === name
  if (here()) writing.value = ''
  let confirmed = answer.status === 'done'
  if (answer.status === 'unknown' && here()) {
    await load()
    confirmed = here() && Number(doc.value.docstatus) === 1
  }
  if (confirmed || answer.status === 'refused') pending.confirm = null
  if (confirmed) {
    toast.success(
      answer.result?.already
        ? __('This purchase was already confirmed')
        : __('Purchase confirmed. It now waits in To receive.'),
    )
    if (here() && answer.result) {
      if (answer.result.order) paintAnswer(answer.result.order)
      else load()
    }
    return
  }
  if (!here())
    return toast.error(
      answer.status === 'unknown'
        ? __('Confirming {0} got no answer. Open it to check.', [party])
        : answer.problem.detail,
      {
        action: {
          label: __('Open purchase'),
          onClick: () => router.push({ name: 'CompraOrden', params: { name } }),
        },
      },
    )
  confirmProblem.value = answer.problem.detail
  reviewOpen.value = true
  // Changed by someone meanwhile: the review shows the order as it is now.
  if (answer.problem.kind === 'conflict') load()
}

/** «Recibir»: Recepción opens at the tap with this order's lines; start_receipt prepares the draft behind it and a refusal comes back here. */
function receive() {
  const order = doc.value.name
  problem.value = null
  startReceiving(
    order,
    {
      party_label: title.value,
      currency: doc.value.currency,
      lines: orderSeedLines(rows.value, order),
    },
    { fresh: true },
  )
  router.push(newReceiptRoute(order, listQuery.value))
}
// Its page is loaded while the order is read, so the tap answers at once.
watch(
  () => primary.value?.key === 'receive' && primary.value.allowed,
  (receiving) => {
    if (receiving) whenIdle(() => import('@/pages/CompraRecepcion.vue'))
  },
)

// «Recibir» was refused after Recepción opened: the reason shows here.
watch(
  () => loaded.value && refusals.has(props.name),
  (refused) => {
    if (refused) problem.value = takeRefusal(props.name).problem
  },
)

// «Confirmar recepción» came back here at the tap: the receipt registers
// behind, and this page says so until the server answers.
followRegistrations(router)
const receipts = computed(() =>
  [...registrations.values()].filter(
    (entry) => entry.order && entry.order === props.name,
  ),
)
const registeringReceipt = computed(
  () => receipts.value.find((entry) => entry.state === 'registering') || null,
)
const refusedReceipt = computed(
  () => receipts.value.find((entry) => entry.state === 'failed') || null,
)
// «Continuar recepción» already opens the draft: no second way to it.
const continuesReceipt = computed(
  () => primary.value?.key === 'receive' && Boolean(primary.value.allowed),
)
const doneReceipts = computed(() =>
  receipts.value
    .filter((entry) => entry.state === 'done')
    .map((entry) => entry.name)
    .join(','),
)
watch(doneReceipts, (names) => {
  if (names && loaded.value) receiptsConfirmed(names)
})
function receiptsConfirmed(names) {
  for (const name of names.split(',')) {
    dismissRegistration(name)
    offerPhotos(name)
    doneBill.value = ''
    doneRule.value = false
    doneNotice.value = __(
      'Receipt {0} confirmed. Stock is updated; see what is still missing below.',
      [name],
    )
  }
  load()
}
function retryReceipt() {
  const entry = refusedReceipt.value
  if (entry) retryRegistration(entry.name)
}

/** «Registrar factura del proveedor»: the bill opens at the tap in Gastos, «Preparando» while start_bill makes the draft behind it (a draft already started opens as it is). Registering it comes back here, and so does a refusal. */
function startBill(action) {
  problem.value = null
  if (action?.bill) return router.push(billRoute(action.bill, returnHere.value))
  const order = doc.value.name
  startBilling(order, 'orden', {
    party_label: title.value,
    currency: doc.value.currency,
  })
  const to = billRoute(NEW_BILL, returnHere.value)
  router.push({ ...to, query: { ...to.query, ...newBillQuery(order) } })
}
// «Facturar» was refused after the bill opened: the reason shows here.
watch(
  () => loaded.value && billRefusals.has(props.name),
  (refused) => {
    if (refused) problem.value = takeBillRefusal(props.name).problem
  },
)
// The bill page is loaded while the order is read, so «Facturar» answers at once.
watch(
  () => (data.value.actions || []).some((a) => a.key === 'bill' && a.allowed),
  (billing) => {
    if (billing) whenIdle(() => import('@/pages/GastoFactura.vue'))
  },
)

function runAction(action) {
  if (writing.value) return
  if (action.key === 'confirm') {
    if (editing.value) return
    reviewOpen.value = true
  } else if (action.key === 'receive') receive()
  else if (action.key === 'bill') startBill(action)
  else if (action.key === 'edit') startEditing()
}
// Receiving without Escáner: when it is the blocked next step and the worker may
// create receipts (the engine record says so: actions.make_purchase_receipt).
const receiveHere = computed(
  () =>
    primary.value?.key === 'receive' &&
    !primary.value.allowed &&
    kit.record.value?.actions?.make_purchase_receipt?.allowed === true,
)
function receiveInMuelle() {
  const to = documentRoute('Purchase Receipt', 'nuevo')
  if (!to) return
  router.push({
    path: to.path,
    query: {
      origen: 'Purchase Order',
      desde: props.name,
      con: 'purchase_receipt',
    },
  })
}
function resolve(action) {
  const fix = action.resolve
  if (!fix) return
  if (fix.kind === 'edit') return startEditing()
  if (fix.kind === 'handoff') openHandoff(fix.action, fix.label, action.reason)
}
function openHandoff(action, title, reason) {
  Object.assign(handoff, { open: true, action, title, reason })
}
async function recheck() {
  await loadComprasBoot({ refresh: true })
  await load()
}

async function compare() {
  const mine = { ...form, items: form.items.map((row) => ({ ...row })) }
  const name = props.name
  let current
  try {
    current = await loadWholeOrder(comprasApi, name)
  } catch (error) {
    if (name === props.name) problem.value = problemOf(error)
    return
  }
  if (name !== props.name) return
  const document = current.document || {}
  const diffs = [
    [
      __('Supplier', null, 'Compras'),
      mine.supplier_label || mine.supplier,
      document.party,
    ],
    [__('Company', null, 'Compras'), mine.company, document.company],
    [
      __('Destination warehouse', null, 'Compras'),
      mine.set_warehouse,
      document.set_warehouse,
    ],
    [
      __('Delivery date', null, 'Compras'),
      mine.schedule_date,
      document.schedule_date,
    ],
    [
      __('Items', null, 'Compras'),
      mine.items.length,
      current.rows_scope?.total,
    ],
    [
      __('Quantities', null, 'Compras'),
      mine.items.map((row) => `${row.item_code}×${row.qty}`).join(', '),
      current.rows.map((row) => `${row.item_code}×${row.qty}`).join(', '),
    ],
    [
      __('Prices', null, 'Compras'),
      mine.items
        .map((row) => linePrice(row.rate, row.discount_percentage))
        .join(', '),
      current.rows
        .map((row) => linePrice(rowPrice(row), row.discount_percentage))
        .join(', '),
    ],
    [
      __('Taxes', null, 'Compras'),
      mine.taxes_label || mine.taxes_and_charges,
      document.taxes_and_charges_label || document.taxes_and_charges,
    ],
    [
      __('Shipping', null, 'Compras'),
      mine.shipping_label || mine.shipping_rule,
      document.shipping_rule_label || document.shipping_rule,
    ],
    [
      __('Extra discount on the whole purchase'),
      mine.discount_value || 0,
      moreFrom(document).discount_value || 0,
    ],
  ]
    .filter(([, a, b]) => String(a ?? '') !== String(b ?? ''))
    .map(([label, a, b]) => ({ label, mine: a, current: b }))
  conflict.value = { diffs, current, mine }
  problem.value = null
}
function linePrice(price, discount) {
  const off = Number(discount) || 0
  const value =
    price === '' || price === null || price === undefined ? '—' : price
  return off ? `${value} −${off} %` : String(value)
}
function useCurrent() {
  data.value = conflict.value.current
  rows.value = conflict.value.current.rows
  clearDraft(draftKey.value)
  conflict.value = null
  editing.value = false
  Object.assign(form, formFrom(data.value))
}
function reapply() {
  const current = conflict.value.current
  data.value = current
  rows.value = current.rows
  // Rows the other person removed come back as new rows of the same item,
  // except rows of a purchase request: those are listed, never recreated
  // without their link.
  const { items, dropped } = reapplyRows(form.items, current.rows)
  form.items = items
  form.modified = current.document.modified
  form.row_total = current.rows.length
  conflict.value = null
  editing.value = true
  if (dropped.length) {
    problem.value = {
      kind: 'error',
      title: __('Review before saving'),
      detail: __(
        'These request rows were removed by someone else and were not added back: {0}. Prepare them again from their request if they are still needed.',
        [
          dropped
            .map((row) => `${row.item_code} (${row.material_request})`)
            .join(', '),
        ],
      ),
    }
    return
  }
  save()
}

/** Save the draft as it is: ERPNext applies the supplier discounts on every save. */
async function applyDiscounts() {
  try {
    await call('save', 'save_order', {
      data: orderPayload(formFrom(data.value)),
    })
  } catch {
    return
  }
  doneRule.value = false
  doneNotice.value = ''
  toast.success(__('Supplier discounts applied'))
  await load()
}

// «Revisada»: the review asked of me is answered without confirming anything;
// who asked hears it. From another list, back there with `done`.
function reviewed() {
  toast.success(__('Review answered. We told who asked.'))
  if (returnTo.value) return goBack()
}

function onBack(event) {
  event?.preventDefault?.()
  goBack()
}
function goBack() {
  // Pendientes is in this SPA: back without reloading the shell.
  if (fromApprovals.value)
    return router.push(
      returnWithDone(returnTo.value, 'Purchase Order', doc.value.name).slice(4),
    )
  if (returnTo.value)
    return window.location.assign(
      returnWithDone(returnTo.value, 'Purchase Order', doc.value.name),
    )
  const list = typeof route.query.list === 'string' ? route.query.list : ''
  if (list.startsWith('/compras') || list.startsWith('/documentos/'))
    return router.push(list)
  router.push({ name: 'Compras' })
}

// Fotos de lo que llega: the products the confirmed receipt brought without a
// photo, while the shop asks for them and this worker may take them.
const arrivalWalk = ref([])
async function offerPhotos(receipt) {
  arrivalWalk.value = []
  try {
    const answer = await arrivalApi('for_document', {
      doctype: 'Purchase Receipt',
      name: receipt,
    })
    if (answer?.enabled && answer.can_photo)
      arrivalWalk.value = (answer.rows || []).map((row) => ({
        key: row.name,
        title: row.title || row.name,
      }))
  } catch {
    // The receipt is confirmed either way; the photos wait in Productos and Hoy.
  }
}
async function shootArrivals() {
  const result = await shootProducts(arrivalWalk.value, {
    onSaved: (product) => {
      arrivalWalk.value = arrivalWalk.value.filter(
        (row) => row.key !== product.key,
      )
    },
    onFailed: (product, error) =>
      toast.error(
        [__('The photo of {0} was not saved.', [product.title]), whyNot(error)]
          .filter(Boolean)
          .join(' '),
      ),
  })
  if (result.saved)
    toast.success(
      result.saved === 1
        ? __('1 photo saved', null, 'Fotos')
        : __('{0} photos saved', [result.saved], 'Fotos'),
    )
}

async function handleDone() {
  const done = parseDone(route.query.done)
  if (!done) return
  if (done.doctype === 'Purchase Receipt') offerPhotos(done.name)
  doneBill.value = done.doctype === 'Purchase Invoice' ? done.name : ''
  doneRule.value = done.doctype === 'Pricing Rule'
  // A bill comes back with `done` only once paid in full (registering goes
  // back without it: it finishes in the background).
  doneNotice.value =
    done.doctype === 'Pricing Rule'
      ? __(
          'Supplier discount saved. It applies to this purchase the next time it is saved.',
        )
      : done.doctype === 'Purchase Receipt'
        ? __(
            'Receipt {0} confirmed. Stock is updated; see what is still missing below.',
            [done.name],
          )
        : done.doctype === 'Purchase Invoice'
          ? __('Bill {0} paid.', [done.name])
          : __('{0} saved.', [done.name])
  const query = { ...route.query }
  delete query.done
  router.replace({ query })
}

watch(
  () => props.name,
  (name) => {
    // A write still on its way answers for its own order only.
    writing.value = ''
    kitStale.value = false
    // A new purchase took its name from its save's answer: painted already.
    if (name && loaded.value && data.value.document?.name === name) return
    loaded.value = false
    editing.value = false
    allRows.value = false
    data.value = {}
    rows.value = []
    load()
  },
)
onMounted(async () => {
  await loadComprasBoot()
  if (!boot.value?.enabled) {
    guard.value = {
      title: __('Compras is not available'),
      detail:
        boot.value?.reason ||
        __(
          'Ask your manager for access to purchase orders or purchase requests.',
        ),
    }
    return
  }
  if (isNew.value) Object.assign(form, blankForm())
  if (isNew.value && pendingSave(draftKey.value)) {
    // A creation was sent before this reload and never answered: ask the
    // server about that same operation before allowing another.
    const stored = loadDraft(draftKey.value)
    if (stored) Object.assign(form, stored.form)
    loaded.value = true
    editing.value = true
    await save()
    return
  }
  comprasApi('companies')
    .then((rows) => {
      companies.value = rows
      if (!form.company && rows.length === 1) form.company = rows[0].value
    })
    .catch(() => {})
  // «Pedir» from Productos: start with that product, store and quantity.
  const prefill = prefillFromQuery(route.query)
  if (isNew.value && prefill.item && !form.items.length)
    comprasApi('items', { search: prefill.item })
      .then((options) => {
        const option = options.find((row) => row.value === prefill.item)
        if (!option || form.items.length) return
        addItem(option)
        // Productos sends the stock-unit quantity; the line says both units.
        if (Number(route.query.qty) > 0) {
          const line = prefillLine(option, prefill.qty)
          Object.assign(form.items[0], line, { note_for: line })
        }
      })
      .catch(() => {})
  await handleDone()
  await load()
  if (doneReceipts.value) receiptsConfirmed(doneReceipts.value)
  await openFromList()
})
onBeforeUnmount(() => {
  gone = true
  window.removeEventListener('keydown', onKey)
})

// «Revisar y confirmar» handed over by the list (key O): opened once.
async function openFromList() {
  if (route.query.accion !== 'confirmar') return
  const query = { ...route.query }
  delete query.accion
  // A sheet closes on navigation: the query settles before it opens.
  await router.replace({ query })
  if (primary.value?.key !== 'confirm') return
  if (primary.value.allowed) reviewOpen.value = true
  // Missing data or not this worker's to confirm: its own way out.
  else if (primary.value.resolve) resolve(primary.value)
}

// ── keyboard: the order's next steps, never while typing or under a dialog ─
registerPageShortcuts(null, () =>
  isNew.value ? [] : recordShortcuts(boot.value?.capabilities),
)
function onKey(event) {
  if (event.defaultPrevented || isNew.value || editing.value || !loaded.value)
    return
  if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return
  const action = keyAction(event, RECORD_KEYS, { apple: appleKeys })
  if (!action || isTypingTarget(event.target)) return
  event.preventDefault()
  if (action === 'back') return goBack()
  // A save or a confirmation on its way: its pill says so; the steps wait.
  if (writing.value) return
  const step = (data.value.actions || []).find((a) => a.key === action)
  if (!step)
    return toast.success(
      {
        confirm: __('This purchase is already confirmed.'),
        receive: __('Nothing left to receive on this purchase.'),
        bill: __('Nothing to bill on this purchase yet.'),
      }[action],
    )
  if (step.allowed) runAction(step)
  else if (step.resolve) resolve(step)
}
window.addEventListener('keydown', onKey)

// ── live: Escáner counting, a receipt or a bill made elsewhere shows here ──
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
useLiveWatch(
  hoyLive(socket),
  ['Purchase Order', 'Purchase Receipt', 'Purchase Invoice'],
  (batch) => {
    // This tab's own save or confirmation: its answer paints the order.
    const own =
      !!batch &&
      !batch.full &&
      batch.reason === 'change' &&
      batch.names?.length > 0 &&
      batch.names.every((name) => name === props.name)
    if (own && (writing.value || Date.now() < ownUntil)) return true
    if (writing.value) return
    // Never under the worker's hands: the editor and open dialogs keep their input.
    if (isNew.value || editing.value || busy.value || reviewOpen.value) return
    if (sheetOpen.value) return
    if (handoff.open || conflict.value || problem.value) return
    load()
  },
  { minIntervalMs: 3000 },
)
</script>
<style scoped>
/* The editor's fields: the shell's filled field, 44 px on a phone, 40 on a desk. */
.compra-campo {
  height: 2.75rem;
  border: 1px solid transparent;
  border-radius: 0.5rem;
  background: var(--surface-gray-2);
  padding: 0 0.75rem;
  font-size: 1rem;
  color: var(--ink-gray-9);
}
.compra-campo:focus {
  outline: none;
  border-color: var(--outline-gray-4);
  background: var(--surface-base, transparent);
}
.compra-campo:disabled {
  opacity: 0.6;
}
/* The kit's date field, filled like the fields beside it; the chosen day on the accent. */
.compra-fields :deep([data-ui-date-field] input),
.compra-fields :deep([data-ui-date-field] button) {
  border-color: transparent;
  background: var(--surface-gray-2);
}
.compra-fields :deep([data-ui-date-field] button[aria-pressed='true']) {
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
}
@media (min-width: 640px) {
  .compra-fields :deep([data-ui-date-field] input),
  .compra-fields :deep([data-ui-date-field] button) {
    height: 2.5rem;
    min-height: 2.5rem;
    font-size: 0.875rem;
  }
  .compra-fields :deep([data-ui-date-field] button:not([aria-expanded])) {
    padding: 0 0.875rem;
  }
  .compra-campo {
    height: 2.5rem;
    font-size: 0.875rem;
  }
  /* item, quantity, unit, price, % off, line total, remove */
  .compra-linea {
    grid-template-columns: minmax(0, 1fr) 4.5rem 6.5rem 6.5rem 4.5rem 6.5rem 2.25rem;
    column-gap: 0.75rem;
  }
}
</style>
