<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-calidad-lotes
  >
    <AppBar
      title="Calidad y trazabilidad"
      context="Inventario"
      :back="{ name: 'Inventario' }"
      back-label="Volver a Inventario"
      :loading="activeLoading"
    >
      <template #actions>
        <Button
          v-if="canCreate"
          label="Nueva inspección"
          variant="solid"
          size="sm"
          data-open-draft-modal
          @click="openDraftSheet()"
        />
      </template>
    </AppBar>

    <div
      class="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-24 pt-3 sm:px-6 lg:pb-12"
    >
      <Segmented
        v-model="activeTab"
        :options="TAB_OPTIONS"
        label="Sección de calidad y trazabilidad"
        data-calidad-tabs
      />

      <section
        v-if="activeTab === 'inspecciones'"
        class="space-y-5"
        aria-label="Inspecciones de calidad"
        data-tab-inspecciones
      >
        <div
          v-if="draftSuccess"
          role="status"
          class="space-y-1 rounded-7 border border-outline-gray-2 bg-surface-green-2 p-4 text-sm text-ink-green-8"
          data-draft-success
        >
          <p class="font-semibold">
            Borrador guardado correctamente ({{ draftSuccess.name }})
          </p>
          <p>
            {{ draftSuccess.item_code }} · {{ draftSuccess.status_label }} ·
            pendiente de revisión antes de confirmar.
          </p>
        </div>

        <p
          v-if="listError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
          data-list-error
        >
          {{ listError }}
        </p>

        <div
          v-else-if="listLoading && !inspectionsLoaded"
          role="status"
          aria-label="Cargando inspecciones de calidad…"
          class="space-y-3"
        >
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else>
          <KpiGrid data-calidad-kpis>
            <KpiTile
              label="Aprobadas"
              :value="formatQty(kpis.aprobadas)"
              :hint="`${formatQty(kpis.total)} en total`"
              tone="success"
            />
            <KpiTile
              label="Rechazadas"
              :value="formatQty(kpis.rechazadas)"
              :hint="`${formatQty(kpis.borradores)} en borrador`"
              :tone="kpis.rechazadas > 0 ? 'danger' : 'neutral'"
            />
            <KpiTile
              label="Tasa de aprobación"
              :value="`${formatPct(kpis.tasa_aprobacion)}%`"
              hint="Sobre inspecciones evaluadas"
              :tone="kpis.tasa_aprobacion >= 90 ? 'success' : 'warning'"
            />
            <KpiTile
              label="Lotes con alertas"
              :value="formatQty(kpis.lotes_con_alertas)"
              hint="Lotes o series con rechazo"
              :tone="kpis.lotes_con_alertas > 0 ? 'warning' : 'neutral'"
            />
          </KpiGrid>

          <div
            class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3"
          >
            <div
              class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <FilterChips
                v-model="statusFilter"
                :chips="STATUS_CHIPS"
                label="Estado"
                :deselectable="false"
                inline
                data-status-chips
              />
              <FilterChips
                v-model="typeFilter"
                :chips="TYPE_CHIPS"
                label="Etapa"
                :deselectable="false"
                inline
                data-type-chips
              />
            </div>
          </div>

          <section
            class="space-y-3"
            aria-label="Listado de inspecciones"
            data-inspections-section
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold text-ink-gray-9">
                Inspecciones registradas
              </h2>
              <Button
                v-if="canCreate"
                label="Registrar borrador"
                variant="subtle"
                size="sm"
                data-inline-new-draft
                @click="openDraftSheet()"
              />
            </div>

            <EmptyState
              v-if="!inspections.length"
              state="empty"
              title="Sin inspecciones en esta vista"
              message="Registra una inspección de entrada, producción o salida para documentar el control de calidad."
            />

            <div
              v-else
              class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            >
              <ul
                class="divide-y divide-outline-gray-1 sm:hidden"
                data-inspections-cards
              >
                <li
                  v-for="row in inspections"
                  :key="row.name"
                  class="space-y-2 p-4"
                  data-inspection-row
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <p class="font-medium text-ink-gray-9">
                        {{ row.item_name }}
                      </p>
                      <p class="text-xs text-ink-gray-7">
                        {{ row.name }} · {{ row.inspection_type_label }} ·
                        {{ formatDate(row.report_date) }}
                      </p>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <StatusChip
                        v-if="row.es_borrador"
                        label="Borrador"
                        tone="warning"
                      />
                      <StatusChip
                        :label="row.status_label"
                        :tone="row.status === 'Rejected' ? 'danger' : 'success'"
                      />
                    </div>
                  </div>
                  <p v-if="row.remarks" class="text-sm text-ink-gray-7">
                    {{ row.remarks }}
                  </p>
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="text-ink-gray-7">
                      {{ row.batch_no || row.item_serial_no || 'Sin lote' }}
                      <template v-if="row.reference_name">
                        · {{ row.reference_name }}
                      </template>
                    </span>
                    <button
                      v-if="row.batch_no || row.item_serial_no"
                      type="button"
                      class="press rounded-6 px-2 py-1 font-medium text-ink-gray-9 underline"
                      :data-trace-from-row="row.batch_no || row.item_serial_no"
                      @click="jumpToTrace(row.batch_no || row.item_serial_no)"
                    >
                      Rastrear
                    </button>
                  </div>
                </li>
              </ul>

              <div
                class="hidden overflow-x-auto sm:block"
                data-inspections-table
              >
                <table class="w-full text-left text-sm">
                  <thead>
                    <tr
                      class="border-b border-outline-gray-2 bg-surface-gray-1 text-xs font-medium text-ink-gray-7"
                    >
                      <th class="px-4 py-2.5">Inspección y producto</th>
                      <th class="px-4 py-2.5">Etapa</th>
                      <th class="px-4 py-2.5">Lote / Serie</th>
                      <th class="px-4 py-2.5">Referencia</th>
                      <th class="px-4 py-2.5">Resultado</th>
                      <th class="px-4 py-2.5 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-outline-gray-1">
                    <tr
                      v-for="row in inspections"
                      :key="row.name"
                      class="hover:bg-surface-gray-1"
                      data-inspection-row
                    >
                      <td class="px-4 py-3">
                        <p class="font-medium text-ink-gray-9">
                          {{ row.item_name }}
                        </p>
                        <p class="text-xs text-ink-gray-7">
                          {{ row.name }} · {{ row.item_code }} ·
                          {{ formatDate(row.report_date) }}
                        </p>
                        <p
                          v-if="row.remarks"
                          class="mt-0.5 text-xs text-ink-gray-7"
                        >
                          {{ row.remarks }}
                        </p>
                      </td>
                      <td class="px-4 py-3 text-ink-gray-7">
                        {{ row.inspection_type_label }}
                      </td>
                      <td class="px-4 py-3 font-mono text-xs text-ink-gray-9">
                        {{ row.batch_no || row.item_serial_no || '—' }}
                      </td>
                      <td class="px-4 py-3 text-xs text-ink-gray-7">
                        {{ row.reference_name || '—' }}
                      </td>
                      <td class="px-4 py-3">
                        <div class="flex flex-wrap items-center gap-1.5">
                          <StatusChip
                            :label="row.status_label"
                            :tone="
                              row.status === 'Rejected' ? 'danger' : 'success'
                            "
                          />
                          <StatusChip
                            v-if="row.es_borrador"
                            label="Borrador"
                            tone="warning"
                          />
                        </div>
                      </td>
                      <td class="px-4 py-3 text-right">
                        <Button
                          v-if="row.batch_no || row.item_serial_no"
                          label="Rastrear"
                          variant="subtle"
                          size="sm"
                          :data-trace-from-row="
                            row.batch_no || row.item_serial_no
                          "
                          @click="
                            jumpToTrace(row.batch_no || row.item_serial_no)
                          "
                        />
                        <span v-else class="text-xs text-ink-gray-7">—</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </template>
      </section>

      <section
        v-else-if="activeTab === 'rastreo'"
        class="space-y-5"
        aria-label="Rastreo de lote o serie"
        data-tab-rastreo
      >
        <div
          class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
        >
          <form
            class="flex flex-col gap-2 sm:flex-row sm:items-end"
            data-trace-form
            @submit.prevent="runTrace()"
          >
            <label
              class="flex flex-1 flex-col gap-1 text-xs font-medium text-ink-gray-7"
            >
              Código de lote o número de serie
              <input
                v-model="traceQuery"
                type="search"
                placeholder="Ej. LOTE-2026-01 o SN-2026-888"
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
                data-trace-input
              />
            </label>
            <Button
              label="Rastrear cadena"
              variant="solid"
              :loading="traceLoading"
              data-trace-submit
              @click="runTrace()"
            />
          </form>

          <div
            v-if="kpis.lotes_alerta_codigos.length"
            class="flex flex-wrap items-center gap-1.5"
            data-alert-lot-shortcuts
          >
            <span class="text-xs font-medium text-ink-gray-7">
              Lotes con alerta:
            </span>
            <button
              v-for="code in kpis.lotes_alerta_codigos"
              :key="code"
              type="button"
              class="press rounded-full border border-outline-gray-2 bg-surface-red-1 px-2.5 py-1 text-xs font-medium text-ink-red-7"
              :data-quick-trace="code"
              @click="jumpToTrace(code)"
            >
              {{ code }}
            </button>
          </div>
        </div>

        <p
          v-if="traceError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
          data-trace-error
        >
          {{ traceError }}
        </p>

        <div
          v-else-if="traceLoading"
          role="status"
          aria-label="Rastreando cadena completa…"
          class="space-y-3"
        >
          <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <EmptyState
          v-else-if="!traceResult"
          state="empty"
          title="Rastrea cualquier lote o serie en segundos"
          message="Ingresa un lote o número de serie para ver proveedor, fabricación, inspecciones y clientes afectados."
        />

        <EmptyState
          v-else-if="!traceResult.found"
          state="empty"
          title="No encontramos ese lote o serie"
          :message="
            traceResult.mensaje || 'Verifica el código e inténtalo de nuevo.'
          "
          data-trace-not-found
        />

        <template v-else>
          <div
            class="space-y-1.5 rounded-7 border border-outline-gray-2 p-4 text-sm"
            :class="recallBannerClass"
            role="status"
            data-recall-banner
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="font-semibold">
                {{ recallBannerTitle }}
              </p>
              <Button
                v-if="canCreate"
                label="Inspeccionar este lote"
                variant="subtle"
                size="sm"
                data-inspect-traced-lot
                @click="
                  openDraftSheet({
                    item_code: traceResult.resumen.item_code,
                    batch_no: traceResult.resumen.batch_no,
                  })
                "
              />
            </div>
            <p>
              {{ traceResult.resumen.item_name }} ({{
                traceResult.resumen.item_code
              }}) ·
              {{ traceResult.tipo === 'serial' ? 'Serie' : 'Lote' }}
              <strong class="font-mono">{{ traceResult.codigo }}</strong>
              <template v-if="traceResult.resumen.fecha_caducidad">
                · Caduca
                {{ formatDate(traceResult.resumen.fecha_caducidad) }}
              </template>
            </p>
          </div>

          <KpiGrid data-trace-kpis>
            <KpiTile
              label="Clientes afectados"
              :value="formatQty(traceResult.alerta_retiro.clientes_unicos)"
              hint="Destinatarios únicos"
              :tone="
                traceResult.alerta_retiro.requiere_retiro ? 'danger' : 'neutral'
              "
            />
            <KpiTile
              label="Unidades entregadas"
              :value="formatQty(traceResult.alerta_retiro.unidades_entregadas)"
              hint="En remisiones o facturas"
            />
            <KpiTile
              label="En existencia"
              :value="formatQty(traceResult.alerta_retiro.unidades_en_stock)"
              hint="Saldo actual en bodega"
            />
            <KpiTile
              label="Rechazos de calidad"
              :value="
                formatQty(traceResult.alerta_retiro.inspecciones_rechazadas)
              "
              hint="Inspecciones rechazadas"
              :tone="
                traceResult.alerta_retiro.inspecciones_rechazadas > 0
                  ? 'danger'
                  : 'success'
              "
            />
          </KpiGrid>

          <div
            class="grid grid-cols-1 gap-4 lg:grid-cols-2"
            data-recall-timeline
          >
            <section
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
              aria-label="Origen del lote"
              data-stage-origen
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink-gray-9">
                  1. Origen
                </h2>
                <StatusChip
                  :label="`${traceResult.origen.length} registro(s)`"
                  tone="neutral"
                />
              </div>
              <p
                v-if="!traceResult.origen.length"
                class="text-sm text-ink-gray-7"
              >
                Sin documento de origen registrado.
              </p>
              <ul v-else class="divide-y divide-outline-gray-1">
                <li
                  v-for="item in traceResult.origen"
                  :key="`${item.voucher_type}-${item.voucher_no}`"
                  class="space-y-0.5 py-2.5 text-sm"
                >
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="font-medium text-ink-gray-9">
                      {{
                        item.proveedor ||
                        item.orden_produccion ||
                        item.voucher_type
                      }}
                    </span>
                    <span class="tabular-nums text-ink-gray-7">
                      +{{ formatQty(item.cantidad) }}
                    </span>
                  </div>
                  <p class="text-xs text-ink-gray-7">
                    {{ item.voucher_no }} · {{ formatDate(item.fecha) }}
                    <template v-if="item.bodega">
                      · {{ item.bodega }}
                    </template>
                  </p>
                </li>
              </ul>
            </section>

            <section
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
              aria-label="Producción y movimientos"
              data-stage-movimientos
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink-gray-9">
                  2. Producción y movimientos
                </h2>
                <StatusChip
                  :label="`${traceResult.movimientos.length} movimiento(s)`"
                  tone="neutral"
                />
              </div>
              <p
                v-if="!traceResult.movimientos.length"
                class="text-sm text-ink-gray-7"
              >
                Sin movimientos internos registrados.
              </p>
              <ul v-else class="divide-y divide-outline-gray-1">
                <li
                  v-for="(mov, idx) in traceResult.movimientos"
                  :key="`${mov.voucher_no}-${idx}`"
                  class="space-y-0.5 py-2.5 text-sm"
                >
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="font-medium text-ink-gray-9">
                      {{ mov.proposito }}
                    </span>
                    <span class="tabular-nums text-ink-gray-7">
                      {{ mov.cantidad >= 0 ? '+' : ''
                      }}{{ formatQty(mov.cantidad) }}
                    </span>
                  </div>
                  <p class="text-xs text-ink-gray-7">
                    {{ mov.voucher_no }} · {{ formatDate(mov.fecha) }}
                    <template v-if="mov.bodega"> · {{ mov.bodega }} </template>
                    <template v-if="mov.orden_produccion">
                      · {{ mov.orden_produccion }}
                    </template>
                  </p>
                </li>
              </ul>
            </section>

            <section
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
              aria-label="Inspecciones de calidad del lote"
              data-stage-inspecciones
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink-gray-9">
                  3. Inspecciones de calidad
                </h2>
                <StatusChip
                  :label="`${traceResult.inspecciones.length} revisión(es)`"
                  :tone="
                    traceResult.alerta_retiro.inspecciones_rechazadas > 0
                      ? 'danger'
                      : 'success'
                  "
                />
              </div>
              <p
                v-if="!traceResult.inspecciones.length"
                class="text-sm text-ink-gray-7"
              >
                Aún no hay inspecciones ligadas a este lote o serie.
              </p>
              <ul v-else class="divide-y divide-outline-gray-1">
                <li
                  v-for="ins in traceResult.inspecciones"
                  :key="ins.name"
                  class="space-y-1 py-2.5 text-sm"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium text-ink-gray-9">
                      {{ ins.name }} · {{ ins.inspection_type_label }}
                    </span>
                    <StatusChip
                      :label="ins.status_label"
                      :tone="ins.status === 'Rejected' ? 'danger' : 'success'"
                    />
                  </div>
                  <p class="text-xs text-ink-gray-7">
                    {{ formatDate(ins.report_date) }}
                    <template v-if="ins.reference_name">
                      · {{ ins.reference_name }}
                    </template>
                    <template v-if="ins.remarks">
                      · {{ ins.remarks }}
                    </template>
                  </p>
                </li>
              </ul>
            </section>

            <section
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
              aria-label="Clientes afectados"
              data-stage-clientes
            >
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink-gray-9">
                  4. Clientes afectados
                </h2>
                <StatusChip
                  :label="`${traceResult.clientes_afectados.length} entrega(s)`"
                  :tone="
                    traceResult.alerta_retiro.requiere_retiro
                      ? 'danger'
                      : 'neutral'
                  "
                />
              </div>
              <p
                v-if="!traceResult.clientes_afectados.length"
                class="text-sm text-ink-gray-7"
              >
                Ninguna unidad de este lote ha salido hacia clientes.
              </p>
              <ul v-else class="divide-y divide-outline-gray-1">
                <li
                  v-for="(cli, idx) in traceResult.clientes_afectados"
                  :key="`${cli.voucher_no}-${idx}`"
                  class="space-y-0.5 py-2.5 text-sm"
                >
                  <div class="flex items-baseline justify-between gap-2">
                    <span class="font-medium text-ink-gray-9">
                      {{ cli.cliente || cli.voucher_type }}
                    </span>
                    <span class="font-semibold tabular-nums text-ink-gray-9">
                      {{ formatQty(cli.cantidad) }} u.
                    </span>
                  </div>
                  <p class="text-xs text-ink-gray-7">
                    {{ cli.voucher_no }} · {{ formatDate(cli.fecha) }}
                    <template v-if="cli.bodega"> · {{ cli.bodega }} </template>
                  </p>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </section>

      <FefoRadarPanel v-else data-tab-fefo @trace="jumpToTrace" />
    </div>

    <BottomSheet
      v-model:open="draftSheetOpen"
      title="Nueva inspección en borrador"
      subtitle="Se guarda como borrador para revisión antes de confirmar."
      data-draft-sheet
    >
      <div class="space-y-3">
        <p
          v-if="draftError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-draft-error
        >
          {{ draftError }}
        </p>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Código de producto
          <input
            v-model="draftForm.item_code"
            type="text"
            placeholder="Ej. CAFE-1KG"
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            data-draft-item
          />
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Tipo de inspección
            <select
              v-model="draftForm.inspection_type"
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              data-draft-type
            >
              <option value="Incoming">Entrada</option>
              <option value="In Process">En proceso</option>
              <option value="Outgoing">Salida</option>
            </select>
          </label>

          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Resultado
            <select
              v-model="draftForm.status"
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              data-draft-status
            >
              <option value="Accepted">Aprobada</option>
              <option value="Rejected">Rechazada</option>
            </select>
          </label>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Documento de referencia
            <select
              v-model="draftForm.reference_type"
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              data-draft-ref-type
            >
              <option value="Purchase Receipt">Recepción de compra</option>
              <option value="Stock Entry">Movimiento de inventario</option>
              <option value="Delivery Note">Nota de entrega</option>
              <option value="Sales Invoice">Factura de venta</option>
              <option value="Purchase Invoice">Factura de compra</option>
            </select>
          </label>

          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Folio de referencia (opcional)
            <input
              v-model="draftForm.reference_name"
              type="text"
              placeholder="Ej. MAT-PRE-2026-0010"
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              data-draft-ref-name
            />
          </label>
        </div>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Lote (opcional)
          <input
            v-model="draftForm.batch_no"
            type="text"
            placeholder="Ej. LOTE-2026-01"
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            data-draft-batch
          />
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Observaciones (opcional)
          <textarea
            v-model="draftForm.remarks"
            rows="3"
            placeholder="Notas de inspección o motivo del rechazo"
            class="rounded-6 border border-outline-gray-2 bg-surface-base p-3 text-sm text-ink-gray-9"
            data-draft-remarks
          />
        </label>
      </div>

      <template #actions>
        <Button
          label="Cancelar"
          variant="ghost"
          size="lg"
          class="min-h-11 w-full"
          @click="draftSheetOpen = false"
        />
        <Button
          label="Guardar borrador"
          variant="solid"
          size="lg"
          class="min-h-11 w-full"
          :loading="draftSaving"
          :disabled="!draftForm.item_code.trim()"
          data-submit-draft
          @click="submitDraft"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import { formatLocaleDate, formatNumber } from '@/utils/tenantFormat'
import FefoRadarPanel from '@/components/inventario/FefoRadarPanel.vue'

const API_BASE = 'doco.workspaces.calidad_lotes'

const TAB_OPTIONS = [
  { value: 'inspecciones', label: 'Inspecciones de calidad' },
  { value: 'rastreo', label: 'Rastreo de lote o serie' },
  { value: 'fefo', label: 'Caducidad FEFO' },
]

const STATUS_CHIPS = [
  { value: '', label: 'Todas' },
  { value: 'Accepted', label: 'Aprobadas' },
  { value: 'Rejected', label: 'Rechazadas' },
]

const TYPE_CHIPS = [
  { value: '', label: 'Todas' },
  { value: 'Incoming', label: 'Entrada' },
  { value: 'In Process', label: 'En proceso' },
  { value: 'Outgoing', label: 'Salida' },
]

const activeTab = ref('inspecciones')
const statusFilter = ref('')
const typeFilter = ref('')

const inspections = ref([])
const inspectionsLoaded = ref(false)
const listLoading = ref(false)
const listError = ref('')
const canCreate = ref(false)
const kpis = ref({
  total: 0,
  aprobadas: 0,
  rechazadas: 0,
  borradores: 0,
  tasa_aprobacion: 0,
  lotes_con_alertas: 0,
  lotes_alerta_codigos: [],
})

const draftSheetOpen = ref(false)
const draftSaving = ref(false)
const draftError = ref('')
const draftSuccess = ref(null)
const draftForm = reactive({
  item_code: '',
  inspection_type: 'Incoming',
  reference_type: 'Purchase Receipt',
  reference_name: '',
  batch_no: '',
  status: 'Accepted',
  remarks: '',
})

const traceQuery = ref('')
const traceLoading = ref(false)
const traceError = ref('')
const traceResult = ref(null)

const activeLoading = computed(
  () => listLoading.value || traceLoading.value || draftSaving.value,
)

const recallBannerClass = computed(() => {
  const risk = traceResult.value?.alerta_retiro?.nivel_riesgo
  if (risk === 'alto') return 'bg-surface-red-1 text-ink-red-7'
  if (risk === 'medio') return 'bg-surface-amber-2 text-ink-amber-8'
  return 'bg-surface-green-2 text-ink-green-8'
})

const recallBannerTitle = computed(() => {
  const alert = traceResult.value?.alerta_retiro
  if (!alert) return ''
  if (alert.requiere_retiro) {
    return `Alerta de retiro: ${alert.clientes_unicos} cliente(s) afectados`
  }
  if (alert.inspecciones_rechazadas > 0) {
    return 'Lote con rechazo de calidad en almacén (sin entregas a clientes)'
  }
  return 'Cadena trazada sin alertas de calidad'
})

function formatQty(value) {
  return formatNumber(value ?? 0, { maximumFractionDigits: 2 }) || '0'
}

function formatPct(value) {
  return (
    formatNumber(value ?? 0, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 1,
    }) || '0'
  )
}

function formatDate(value) {
  if (!value) return '—'
  return formatLocaleDate(`${String(value).slice(0, 10)}T12:00:00`) || value
}

async function loadInspections() {
  listLoading.value = true
  listError.value = ''
  try {
    const params = { limit: 50 }
    if (statusFilter.value) params.status = statusFilter.value
    if (typeFilter.value) params.inspection_type = typeFilter.value
    const res = await call(`${API_BASE}.listar_inspecciones_calidad`, params)
    inspections.value = Array.isArray(res?.inspecciones) ? res.inspecciones : []
    if (res?.kpis) {
      kpis.value = {
        total: res.kpis.total ?? 0,
        aprobadas: res.kpis.aprobadas ?? 0,
        rechazadas: res.kpis.rechazadas ?? 0,
        borradores: res.kpis.borradores ?? 0,
        tasa_aprobacion: res.kpis.tasa_aprobacion ?? 0,
        lotes_con_alertas: res.kpis.lotes_con_alertas ?? 0,
        lotes_alerta_codigos: Array.isArray(res.kpis.lotes_alerta_codigos)
          ? res.kpis.lotes_alerta_codigos
          : [],
      }
    }
    canCreate.value = Boolean(res?.can_create)
    inspectionsLoaded.value = true
  } catch (err) {
    listError.value = errorText(
      err,
      'No se pudieron cargar las inspecciones de calidad.',
    )
  } finally {
    listLoading.value = false
  }
}

function openDraftSheet(prefill = {}) {
  draftError.value = ''
  draftForm.item_code = prefill.item_code || ''
  draftForm.inspection_type = prefill.inspection_type || 'Incoming'
  draftForm.reference_type = prefill.reference_type || 'Purchase Receipt'
  draftForm.reference_name = prefill.reference_name || ''
  draftForm.batch_no = prefill.batch_no || ''
  draftForm.status = prefill.status || 'Accepted'
  draftForm.remarks = prefill.remarks || ''
  draftSheetOpen.value = true
}

async function submitDraft() {
  const item = draftForm.item_code.trim()
  if (!item) {
    draftError.value = 'Indica el código del producto.'
    return
  }
  draftSaving.value = true
  draftError.value = ''
  try {
    const res = await call(`${API_BASE}.registrar_inspeccion_borrador`, {
      item_code: item,
      inspection_type: draftForm.inspection_type,
      reference_type: draftForm.reference_type,
      reference_name: draftForm.reference_name.trim(),
      batch_no: draftForm.batch_no.trim(),
      status: draftForm.status,
      remarks: draftForm.remarks.trim(),
    })
    draftSuccess.value = res
    draftSheetOpen.value = false
    activeTab.value = 'inspecciones'
    await loadInspections()
  } catch (err) {
    draftError.value = errorText(
      err,
      'No se pudo guardar el borrador de inspección.',
    )
  } finally {
    draftSaving.value = false
  }
}

async function runTrace(code) {
  const q = String(code ?? traceQuery.value).trim()
  if (!q) {
    traceError.value = 'Escribe un código de lote o número de serie.'
    return
  }
  traceQuery.value = q
  traceLoading.value = true
  traceError.value = ''
  try {
    traceResult.value = await call(`${API_BASE}.rastrear_lote_o_serie`, {
      query: q,
    })
  } catch (err) {
    traceError.value = errorText(
      err,
      'No se pudo rastrear ese lote o número de serie.',
    )
  } finally {
    traceLoading.value = false
  }
}

function jumpToTrace(code) {
  activeTab.value = 'rastreo'
  runTrace(code)
}

watch([statusFilter, typeFilter], () => {
  if (inspectionsLoaded.value) loadInspections()
})

onMounted(() => {
  loadInspections()
})
</script>
