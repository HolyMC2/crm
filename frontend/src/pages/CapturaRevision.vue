<template>
  <div
    ref="pageEl"
    class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
  >
    <div class="mx-auto w-full max-w-4xl px-4 pb-28 pt-4 sm:px-6 sm:pb-10">
      <nav class="mb-3">
        <button
          type="button"
          class="flex min-h-11 items-center gap-1 text-sm text-ink-gray-7 hover:text-ink-gray-9"
          @click="goBack"
        >
          <LucideArrowLeft class="h-4 w-4" />
          {{ backLabel }}
        </button>
      </nav>

      <section
        v-if="loadError && !review"
        role="alert"
        class="mx-auto max-w-xl space-y-4 py-6"
      >
        <h1 class="text-xl font-semibold">
          {{ __('We could not open this capture') }}
        </h1>
        <p class="text-base text-ink-gray-7">{{ loadError }}</p>
        <div class="flex flex-wrap gap-2">
          <Button
            class="min-h-11 sm:min-h-8"
            :label="__('Try again')"
            @click="load"
          />
          <Button
            class="min-h-11 sm:min-h-8"
            :label="backLabel"
            @click="goBack"
          />
        </div>
      </section>

      <div
        v-else-if="!review"
        role="status"
        class="py-10 text-sm text-ink-gray-6"
      >
        {{ __('Loading capture…') }}
      </div>

      <template v-else>
        <!-- Header: what is being captured, from which paper. -->
        <header class="mb-4 flex flex-wrap items-start gap-3">
          <div class="min-w-0 flex-1">
            <p class="text-sm text-ink-gray-6">
              {{ [review.doc_label, review.name].filter(Boolean).join(' · ') }}
              <Badge class="ml-1" :theme="status.theme" :label="status.label" />
            </p>
            <h1 class="truncate text-2xl font-semibold text-ink-gray-9">
              {{ title }}
            </h1>
            <p v-if="review.company" class="mt-1 text-sm text-ink-gray-6">
              {{ review.company }}
            </p>
          </div>
          <a
            v-if="review.file?.url"
            :href="review.file.url"
            target="_blank"
            rel="noopener"
            class="flex min-h-11 items-center gap-1 text-sm text-ink-blue-link underline sm:min-h-0"
          >
            <LucideExternalLink class="h-4 w-4" />
            {{ __('Open original') }}
          </a>
        </header>

        <p
          v-if="duplicate"
          role="status"
          class="mb-4 rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8"
        >
          {{ __('You already captured this document; this is that capture.') }}
        </p>
        <p
          v-if="problem"
          role="alert"
          class="mb-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
        </p>

        <!-- Already turned into a draft: open it. -->
        <section
          v-if="review.created"
          class="mb-4 flex flex-wrap items-center gap-3 rounded-7 bg-surface-green-1 p-4"
        >
          <p class="min-w-0 flex-1 text-base text-ink-green-8">
            {{
              __('Draft created: {0} {1}', [
                review.created.label,
                review.created.name,
              ])
            }}
          </p>
          <Button
            variant="solid"
            class="min-h-11 sm:min-h-8"
            :label="__('Open draft')"
            @click="openDraft(review.created)"
          />
        </section>

        <!-- The pipeline is still reading the paper. -->
        <section
          v-else-if="review.processing"
          role="status"
          class="mb-4 space-y-3 rounded-7 border border-outline-gray-2 p-4"
        >
          <template v-if="!timedOut">
            <p class="flex items-center gap-2 text-base text-ink-gray-9">
              <LucideLoader class="h-5 w-5 animate-spin" />
              {{ __('Reading the document…') }}
            </p>
            <p class="text-sm text-ink-gray-6">
              {{
                __(
                  'It usually takes 10 to 60 seconds. You can wait here; the capture is saved.',
                )
              }}
            </p>
          </template>
          <template v-else>
            <p class="text-base text-ink-gray-9">
              {{
                __(
                  'It is still being read after 4 minutes. The reading service may be busy; the capture is saved, look again in a moment.',
                )
              }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button
                class="min-h-11 sm:min-h-8"
                :label="__('Look again')"
                @click="lookAgain"
              />
              <Button
                class="min-h-11 sm:min-h-8"
                :label="__('Discard')"
                :loading="busy === 'discard'"
                :disabled="Boolean(busy)"
                @click="discard"
              />
            </div>
          </template>
        </section>

        <!-- The pipeline could not read it. -->
        <section
          v-else-if="review.error"
          role="alert"
          class="mb-4 space-y-3 rounded-7 bg-surface-red-1 p-4 text-ink-red-7"
        >
          <p class="text-base-medium">
            {{ __('We could not read this document.') }}
          </p>
          <p class="text-sm">{{ review.error }}</p>
          <div class="flex flex-wrap gap-2">
            <Button
              class="min-h-11 sm:min-h-8"
              :label="__('Discard')"
              :loading="busy === 'discard'"
              :disabled="Boolean(busy)"
              @click="discard"
            />
            <Button
              class="min-h-11 sm:min-h-8"
              :label="backLabel"
              @click="goBack"
            />
          </div>
        </section>

        <template v-if="!review.processing && !review.error">
          <!-- Supplier (orders and bills). -->
          <section
            v-if="isPurchase"
            class="mb-4 space-y-2 rounded-7 border border-outline-gray-2 p-4"
            :aria-label="__('Supplier', null, 'Compras')"
          >
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Supplier', null, 'Compras') }}
            </h2>
            <p v-if="review.supplier?.read_as" class="text-sm text-ink-gray-6">
              {{ __('The document says: {0}', [review.supplier.read_as]) }}
            </p>
            <ComprasPicker
              v-if="canEdit"
              :model-value="review.supplier?.name || ''"
              :display="review.supplier?.title || review.supplier?.name || ''"
              :label="__('Supplier', null, 'Compras')"
              :placeholder="__('Search supplier')"
              :empty-text="__('No supplier you can use matches.')"
              :invalid="!review.supplier?.name"
              :disabled="Boolean(busy)"
              :load="(q) => searchFor('supplier', q)"
              @pick="setSupplier"
            />
            <p
              v-if="refused.supplier"
              role="alert"
              class="text-sm text-ink-red-7"
            >
              {{ refused.supplier }}
            </p>
            <p v-if="!canEdit" class="text-base text-ink-gray-9">
              {{
                review.supplier?.title ||
                review.supplier?.name ||
                __('No supplier chosen')
              }}
            </p>
          </section>

          <!-- Payment (a transfer receipt against a bill). -->
          <section
            v-if="review.payment"
            class="mb-4 space-y-3 rounded-7 border border-outline-gray-2 p-4"
            :aria-label="__('Payment', null, 'Gastos')"
          >
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Payment', null, 'Gastos') }}
            </h2>
            <div
              v-if="review.payment.invoice"
              class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-8"
            >
              <p class="font-medium text-ink-gray-9">
                {{
                  [
                    review.payment.invoice.name,
                    review.payment.invoice.supplier_name ||
                      review.payment.invoice.supplier,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                }}
              </p>
              <p class="tabular-nums">
                {{
                  __('Bill total {0} · owed {1}', [
                    money(
                      review.payment.invoice.grand_total,
                      review.payment.invoice.currency,
                    ),
                    money(
                      review.payment.invoice.outstanding_amount,
                      review.payment.invoice.currency,
                    ),
                  ])
                }}
              </p>
            </div>
            <template v-if="canEdit">
              <FormControl
                v-model="payForm.bank_account"
                type="select"
                :label="__('Company account that paid')"
                :options="[
                  { label: __('Choose an account'), value: '' },
                  ...(review.payment.accounts || []).map((a) => ({
                    label: a.label,
                    value: a.name,
                  })),
                ]"
              />
              <p
                v-if="!(review.payment.accounts || []).length"
                class="text-sm text-ink-amber-9"
              >
                {{
                  __(
                    'This company has no active bank account you can use. Ask for it to be set up.',
                  )
                }}
              </p>
              <div class="grid gap-3 sm:grid-cols-3">
                <FormControl
                  v-model="payForm.amount"
                  type="number"
                  :label="__('Amount paid')"
                  :min="0"
                  :step="0.01"
                />
                <FormControl
                  v-model="payForm.posting_date"
                  type="date"
                  :label="__('Payment date')"
                />
                <FormControl
                  v-model="payForm.reference"
                  type="text"
                  :label="__('Reference (optional)')"
                />
              </div>
              <Button
                class="min-h-11 sm:min-h-8"
                :label="__('Save payment details')"
                :loading="busy === 'set_payment'"
                :disabled="Boolean(busy) || !payDirty"
                @click="savePayment"
              />
            </template>
            <dl v-else class="grid gap-1 text-sm text-ink-gray-8">
              <div>
                <dt class="inline text-ink-gray-6">{{ __('Amount paid') }}:</dt>
                <dd class="inline tabular-nums">
                  {{ money(review.payment.amount, totals.currency) }}
                </dd>
              </div>
              <div v-if="review.payment.posting_date">
                <dt class="inline text-ink-gray-6">
                  {{ __('Payment date') }}:
                </dt>
                <dd class="inline">{{ review.payment.posting_date }}</dd>
              </div>
              <div v-if="review.payment.reference">
                <dt class="inline text-ink-gray-6">
                  {{ __('Reference', null, 'Captura') }}:
                </dt>
                <dd class="inline">{{ review.payment.reference }}</dd>
              </div>
            </dl>
          </section>

          <!-- Lines: each one mapped to an item, created, or left out. -->
          <section
            v-if="review.lines?.length"
            class="mb-4 space-y-3"
            :aria-label="__('Lines', null, 'Captura')"
          >
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Lines', null, 'Captura') }}
              <span class="font-normal text-ink-gray-6">
                {{
                  pending.length
                    ? __('· {0} waiting for an item', [pending.length])
                    : ''
                }}
              </span>
            </h2>
            <ul class="space-y-2">
              <li
                v-for="line in review.lines"
                :key="line.idx"
                class="space-y-2 rounded-7 border border-outline-gray-2 p-3"
                :class="line.state === 'dropped' ? 'bg-surface-gray-1' : ''"
              >
                <div class="flex flex-wrap items-start gap-2">
                  <p
                    class="min-w-0 flex-1 text-base text-ink-gray-9"
                    :class="
                      line.state === 'dropped'
                        ? 'text-ink-gray-5 line-through'
                        : ''
                    "
                  >
                    {{ line.description || __('No description') }}
                  </p>
                  <Badge
                    :theme="lineStateTheme(line.state)"
                    :label="lineStateLabel(line.state)"
                  />
                </div>
                <p class="text-sm tabular-nums text-ink-gray-6">
                  {{ qtyText(line.qty) }} ×
                  {{ money(line.rate, totals.currency) }} =
                  <strong class="text-ink-gray-9">{{
                    money(line.amount, totals.currency)
                  }}</strong>
                </p>
                <p
                  v-if="refused[`line:${line.idx}`]"
                  role="alert"
                  class="text-sm text-ink-red-7"
                >
                  {{ refused[`line:${line.idx}`] }}
                </p>

                <!-- Mapped: the item, and a way to change it. -->
                <div
                  v-if="line.state === 'mapped' && !changing[line.idx]"
                  class="flex flex-wrap items-center gap-2 text-sm"
                >
                  <LucidePackage class="h-4 w-4 text-ink-gray-6" />
                  <span class="min-w-0 flex-1 text-ink-gray-9">
                    {{ line.item_name || line.item_code }}
                    <span
                      v-if="line.item_name && line.item_name !== line.item_code"
                      class="text-ink-gray-6"
                      >({{ line.item_code }})</span
                    >
                  </span>
                  <Button
                    v-if="canEdit"
                    class="min-h-11 sm:min-h-8"
                    :label="__('Change', null, 'Captura')"
                    :disabled="Boolean(busy)"
                    @click="startChange(line)"
                  />
                </div>
                <!-- Surtir's facts beside the line: what it cost last time
                     (its history one tap away) and what it sells for. -->
                <div
                  v-if="
                    line.state === 'mapped' &&
                    !changing[line.idx] &&
                    priceFacts(line)
                  "
                  class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
                  data-testid="captura-line-prices"
                >
                  <button
                    v-if="priceFacts(line).last"
                    type="button"
                    class="press inline-flex min-h-11 items-center gap-1.5 text-left sm:min-h-0"
                    :class="
                      priceFacts(line).last.unusual
                        ? 'text-ink-amber-8'
                        : 'text-ink-gray-6'
                    "
                    :title="
                      __('Price history of {0}', [
                        line.item_name || line.item_code,
                      ])
                    "
                    @click="openHistory(line)"
                  >
                    <LucideHistory class="h-3.5 w-3.5 flex-none" />
                    <span
                      class="tabular-nums underline decoration-dotted underline-offset-2"
                    >
                      {{ priceFacts(line).last.text }}
                    </span>
                    <span
                      v-if="priceFacts(line).last.change"
                      class="tabular-nums"
                      :class="
                        priceFacts(line).last.unusual ? 'font-semibold' : ''
                      "
                      >({{ priceFacts(line).last.change }})</span
                    >
                    <span
                      v-if="priceFacts(line).last.when"
                      class="text-ink-gray-5"
                      >{{ priceFacts(line).last.when }}</span
                    >
                  </button>
                  <span
                    v-if="priceFacts(line).sells"
                    class="tabular-nums text-ink-gray-6"
                  >
                    {{ priceFacts(line).sells.text }}
                    <span
                      v-if="priceFacts(line).sells.margin"
                      :class="
                        priceFacts(line).sells.thin ? 'text-ink-amber-8' : ''
                      "
                      >· {{ priceFacts(line).sells.margin }}</span
                    >
                  </span>
                </div>
                <div
                  v-else-if="
                    line.state === 'mapped' &&
                    line.prices_coming &&
                    !changing[line.idx]
                  "
                  class="min-h-11 text-sm sm:min-h-0"
                  aria-hidden="true"
                >
                  &nbsp;
                </div>

                <!-- Waiting (or changing): candidates, create, search. -->
                <div
                  v-if="
                    (line.state === 'ask' ||
                      line.state === 'new' ||
                      changing[line.idx]) &&
                    canEdit
                  "
                  class="space-y-2"
                >
                  <!-- What the web said about a line the bot was unsure of. -->
                  <div
                    v-if="line.research?.note"
                    class="rounded-7 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
                  >
                    <span class="block text-ink-gray-6">{{
                      __('Found on the web')
                    }}</span>
                    <p class="mt-1">{{ line.research.note }}</p>
                    <div class="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      <a
                        v-for="url in line.research.sources"
                        :key="url"
                        :href="url"
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        class="inline-flex min-h-11 items-center gap-1 text-ink-gray-6 underline sm:min-h-0"
                      >
                        {{ hostOf(url) }}
                        <LucideExternalLink class="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                  <div
                    v-if="line.candidates?.length"
                    class="flex flex-wrap gap-2"
                  >
                    <span class="w-full text-sm text-ink-gray-6">{{
                      __('Is it one of these?')
                    }}</span>
                    <Button
                      v-for="c in line.candidates"
                      :key="c.item_code"
                      class="min-h-11 sm:min-h-8"
                      :label="c.item_name || c.item_code"
                      :disabled="Boolean(busy)"
                      @click="mapLine(line, c.item_code, c.item_name)"
                    />
                  </div>
                  <!-- Create: the Item it would make, before making it. -->
                  <div
                    v-if="
                      (line.state === 'ask' ||
                        line.state === 'new' ||
                        changing[line.idx]) &&
                      review.can?.create_item
                    "
                    class="space-y-2 rounded-7 bg-surface-gray-1 p-3"
                  >
                    <span
                      v-if="line.candidates?.length || changing[line.idx]"
                      class="block text-sm text-ink-gray-6"
                    >
                      {{
                        line.candidates?.length
                          ? __('Not one of these? Create a new item')
                          : __('No item fits? Create a new one')
                      }}
                    </span>
                    <p
                      v-if="!previews[line.idx] || !drafts[line.idx]"
                      class="flex items-center gap-2 text-sm text-ink-gray-6"
                    >
                      <LucideLoader class="h-4 w-4 animate-spin" />
                      {{ __('Preparing the new item…') }}
                    </p>
                    <template v-else>
                      <FormControl
                        v-model="drafts[line.idx].item_name"
                        type="text"
                        :label="__('New item name')"
                        :maxlength="140"
                      />
                      <div class="grid gap-2 sm:grid-cols-2">
                        <ComprasPicker
                          v-model="drafts[line.idx].item_group"
                          :label="__('Item group')"
                          :placeholder="__('Search group')"
                          :empty-text="__('No group matches.')"
                          :disabled="Boolean(busy)"
                          :load="(q) => searchFor('item_group', q)"
                        />
                        <ComprasPicker
                          v-model="drafts[line.idx].stock_uom"
                          :label="__('Unit')"
                          :placeholder="__('Search unit')"
                          :empty-text="__('No unit matches.')"
                          :disabled="Boolean(busy)"
                          :load="(q) => searchFor('uom', q)"
                        />
                      </div>
                      <dl
                        class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"
                      >
                        <dt class="text-ink-gray-6">{{ __('Code') }}</dt>
                        <dd class="text-ink-gray-9">
                          {{
                            previews[line.idx].item_code
                              ? __('{0} (next free code)', [
                                  previews[line.idx].item_code,
                                ])
                              : __('Given by the item naming series')
                          }}
                        </dd>
                        <template v-if="previews[line.idx].description">
                          <dt class="text-ink-gray-6">
                            {{ __('Description') }}
                          </dt>
                          <dd
                            class="whitespace-pre-line break-words text-ink-gray-9"
                          >
                            {{ previews[line.idx].description }}
                          </dd>
                        </template>
                        <dt class="text-ink-gray-6">{{ __('Tracking') }}</dt>
                        <dd class="text-ink-gray-9">
                          {{ itemTracking(previews[line.idx]) }}
                        </dd>
                        <template v-if="previews[line.idx].warehouse">
                          <dt class="text-ink-gray-6">
                            {{ __('Default warehouse') }}
                          </dt>
                          <dd class="text-ink-gray-9">
                            {{ previews[line.idx].warehouse }}
                          </dd>
                        </template>
                        <dt class="text-ink-gray-6">
                          {{ __('Price on this document') }}
                        </dt>
                        <dd class="tabular-nums text-ink-gray-9">
                          {{ money(line.rate, totals.currency) }}
                          {{
                            __('per {0}', [
                              drafts[line.idx].stock_uom ||
                                previews[line.idx].stock_uom,
                            ])
                          }}
                        </dd>
                      </dl>
                      <div class="flex justify-end">
                        <Button
                          class="min-h-11 sm:min-h-8"
                          :icon-left="LucidePlus"
                          :label="__('Create item')"
                          :loading="busy === `create_item:${line.idx}`"
                          :disabled="Boolean(busy) || !newName(line)"
                          @click="createItem(line)"
                        />
                      </div>
                    </template>
                  </div>
                  <ComprasPicker
                    model-value=""
                    :label="__('Search item')"
                    :placeholder="__('Search item, code or barcode')"
                    :empty-text="__('No item you can use matches.')"
                    clear-on-pick
                    :disabled="Boolean(busy)"
                    :load="(q) => searchFor('item', q)"
                    @pick="(o) => mapLine(line, o.value, o.label)"
                  />
                  <Button
                    v-if="changing[line.idx]"
                    class="min-h-11 sm:min-h-8"
                    variant="ghost"
                    :label="__('Keep {0}', [line.item_name || line.item_code])"
                    @click="changing[line.idx] = false"
                  />
                </div>

                <div v-if="canEdit" class="flex justify-end">
                  <Button
                    v-if="line.state === 'dropped'"
                    class="min-h-11 sm:min-h-8"
                    variant="ghost"
                    :icon-left="LucideRotateCcw"
                    :label="__('Restore')"
                    :disabled="Boolean(busy)"
                    @click="dropLine(line, false)"
                  />
                  <Button
                    v-else
                    class="min-h-11 sm:min-h-8"
                    variant="ghost"
                    :icon-left="LucideX"
                    :label="__('Leave out')"
                    :disabled="Boolean(busy)"
                    @click="dropLine(line, true)"
                  />
                </div>
              </li>
            </ul>
          </section>

          <!-- Warehouse, when stock items need one or the warehouse question is open. -->
          <section
            v-if="review.warehouse?.required || review.warehouse?.reason"
            class="mb-4 space-y-2 rounded-7 border border-outline-gray-2 p-4"
          >
            <FormControl
              v-if="canEdit"
              :model-value="review.warehouse.value || ''"
              type="select"
              :label="__('Destination warehouse', null, 'Compras')"
              :disabled="Boolean(busy)"
              :options="[
                { label: __('Choose a warehouse'), value: '' },
                ...(review.warehouse.options || []).map((w) => ({
                  label: w.label,
                  value: w.name,
                })),
              ]"
              @update:model-value="setWarehouse"
            />
            <p v-else class="text-base text-ink-gray-9">
              {{ review.warehouse.value }}
            </p>
            <p
              v-if="refused.warehouse"
              role="alert"
              class="text-sm text-ink-red-7"
            >
              {{ refused.warehouse }}
            </p>
            <p v-if="review.warehouse.reason" class="text-sm text-ink-amber-9">
              {{ review.warehouse.reason }}
            </p>
          </section>

          <!-- Totals check: lines + shipping + tax against the paper. A payment
               has no lines: its panel shows the amount against the invoice. -->
          <section
            v-if="review.doc_type !== 'Payment Entry'"
            class="mb-4 space-y-2 rounded-7 border border-outline-gray-2 p-4"
            :aria-label="__('Totals')"
          >
            <div class="flex items-center gap-2">
              <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                {{ __('Totals') }}
              </h2>
              <Badge
                v-if="!totalsSaving"
                :theme="totals.verdict.theme"
                :label="totals.verdict.label"
              />
            </div>
            <dl class="space-y-1 text-sm" :aria-busy="totalsSaving">
              <div
                v-for="row in totals.rows"
                :key="row.key"
                class="flex justify-between gap-3"
              >
                <dt class="text-ink-gray-6">{{ row.label }}</dt>
                <dd class="tabular-nums" :class="figureInk">
                  {{ money(row.amount, totals.currency) }}
                </dd>
              </div>
              <div
                class="flex justify-between gap-3 border-t border-outline-gray-1 pt-1"
              >
                <dt class="text-ink-gray-6">{{ __('Sum') }}</dt>
                <dd class="tabular-nums font-medium" :class="figureInk">
                  {{ money(totals.sum, totals.currency) }}
                </dd>
              </div>
              <div v-if="totals.document" class="flex justify-between gap-3">
                <dt class="text-ink-gray-6">{{ __('Document total') }}</dt>
                <dd class="tabular-nums font-medium" :class="figureInk">
                  {{ money(totals.document, totals.currency) }}
                </dd>
              </div>
              <div
                v-if="totals.matches === false && totals.difference"
                class="flex justify-between gap-3"
                :class="totalsSaving ? 'text-ink-gray-6' : 'text-ink-red-7'"
              >
                <dt>{{ __('Difference') }}</dt>
                <dd class="tabular-nums">
                  {{ money(totals.difference, totals.currency) }}
                </dd>
              </div>
              <div
                v-if="totals.draft !== null"
                class="flex justify-between gap-3"
              >
                <dt class="text-ink-gray-6">{{ __('Draft total') }}</dt>
                <dd class="tabular-nums font-medium" :class="figureInk">
                  {{ money(totals.draft, totals.draftCurrency) }}
                </dd>
              </div>
              <!-- A decided payment is a fact here, not a check. -->
              <div
                v-if="settlement"
                class="flex justify-between gap-3 border-t border-outline-gray-1 pt-1"
                data-testid="captura-settlement"
              >
                <dt class="text-ink-gray-6">{{ __('Payment') }}</dt>
                <dd class="text-right" :class="figureInk">{{ settlement }}</dd>
              </div>
            </dl>
          </section>

          <section
            v-if="review.checks?.length"
            class="mb-4 space-y-1 rounded-7 bg-surface-amber-1 p-4 text-sm text-ink-amber-9"
            :aria-label="__('To check')"
          >
            <h2 class="font-semibold">{{ __('To check') }}</h2>
            <ul class="list-disc space-y-1 pl-5">
              <li v-for="(check, i) in review.checks" :key="i">{{ check }}</li>
            </ul>
          </section>
          <section
            v-if="review.questions?.length"
            class="mb-4 space-y-3 rounded-7 border border-outline-gray-2 p-4 text-sm"
            :aria-label="__('Questions')"
          >
            <h2 class="font-semibold text-ink-gray-9">{{ __('Questions') }}</h2>
            <div
              v-for="q in review.questions"
              :key="q.n ?? q.text"
              class="space-y-2"
            >
              <!-- «¿Ya se pagó?» is answered with taps; the other questions are answered in the chat. -->
              <template v-if="q.options?.length && canEdit">
                <p class="text-ink-gray-9">
                  {{
                    q.amount === undefined
                      ? __('Was it already paid?')
                      : __('Was it already paid? {0}', [
                          money(q.amount, totals.currency),
                        ])
                  }}
                </p>
                <template v-for="option in q.options" :key="option.value">
                  <FormControl
                    v-if="option.value === 'other'"
                    type="select"
                    :label="option.label"
                    :model-value="
                      asked?.choice === 'other' ? asked.account : ''
                    "
                    :disabled="Boolean(busy) || Boolean(asked)"
                    :options="[
                      { label: __('Choose an account'), value: '' },
                      ...(q.accounts || []).map((a) => ({
                        label: a.label,
                        value: a.name,
                      })),
                    ]"
                    @update:model-value="
                      (value) => value && answerPayment('other', value)
                    "
                  />
                  <!-- The answer shows as asked until the books keep it. -->
                  <Button
                    v-else
                    class="min-h-11 sm:min-h-8"
                    :label="option.label"
                    :loading="asked?.choice === option.value"
                    :disabled="
                      Boolean(busy) ||
                      (Boolean(asked) && asked.choice !== option.value)
                    "
                    @click="answerPayment(option.value)"
                  />
                </template>
                <p
                  v-if="refused.payment"
                  role="alert"
                  class="text-sm text-ink-red-7"
                >
                  {{ refused.payment }}
                </p>
                <p v-if="!q.accounts?.length" class="text-sm text-ink-gray-6">
                  {{
                    __('This company has no active bank account to pay from.')
                  }}
                </p>
              </template>
              <p v-else class="text-ink-gray-8">{{ q.text }}</p>
            </div>
          </section>

          <!-- The one next action. -->
          <footer
            v-if="!review.created && review.status !== 'Descartado'"
            class="space-y-3 border-t border-outline-gray-2 pt-4"
          >
            <p
              v-if="review.supported === false"
              class="text-sm text-ink-gray-7"
              data-testid="captura-unsupported"
            >
              {{
                __(
                  'This capture came from the chat and we could not tell which document it is, so this review cannot register it. Discard it here and capture the document again, or ask the assistant.',
                )
              }}
            </p>
            <ul
              v-if="review.can?.blockers?.length"
              class="space-y-1 text-sm"
              :class="saving ? 'text-ink-gray-6' : 'text-ink-gray-7'"
              :aria-label="__('Before creating the draft')"
              :aria-busy="saving"
            >
              <li
                v-for="(blocker, i) in review.can.blockers"
                :key="i"
                class="flex gap-2"
              >
                <LucideCircleAlert
                  class="mt-0.5 h-4 w-4 shrink-0"
                  :class="saving ? 'text-ink-gray-6' : 'text-ink-amber-9'"
                />
                {{ blocker }}
              </li>
            </ul>
            <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <template v-if="confirmDiscard">
                <span class="self-center text-sm text-ink-gray-7">{{
                  __('Discard this capture?')
                }}</span>
                <Button
                  class="min-h-11 sm:min-h-8"
                  :label="__('Keep it')"
                  @click="confirmDiscard = false"
                />
                <Button
                  class="min-h-11 sm:min-h-8"
                  theme="red"
                  :label="__('Discard')"
                  :loading="busy === 'discard'"
                  :disabled="Boolean(busy)"
                  @click="discard"
                />
              </template>
              <Button
                v-else-if="canEdit || review.can?.discard"
                class="min-h-11 sm:min-h-8"
                :label="__('Discard')"
                :disabled="Boolean(busy)"
                @click="confirmDiscard = true"
              />
              <Button
                v-if="review.supported !== false"
                variant="solid"
                class="min-h-11 sm:min-h-8"
                :label="__('Create draft')"
                :loading="busy === 'create_draft'"
                :disabled="Boolean(busy) || !canCreate"
                @click="createDraft"
              />
            </div>
          </footer>
          <p
            v-else-if="review.status === 'Descartado'"
            class="text-sm text-ink-gray-6"
          >
            {{ __('This capture was discarded.') }}
          </p>
        </template>
      </template>
    </div>
    <HistorySheet
      v-if="historyItem"
      v-model:open="historyOpen"
      :item="historyItem"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
  toRaw,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Badge, Button, FormControl, toast } from 'frappe-ui'
import ComprasPicker from '@/components/compras/ComprasPicker.vue'
import { money, qty as qtyText } from '@/composables/useCompras'
import { useTapWrites } from '@/composables/useTapWrites'
import { formatDate } from '@/utils/display'
import { httpStatus } from '@/utils/errorText'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  POLL_LIMIT_MS,
  POLL_MS,
  capturaApi,
  capturaMessage,
  capturaReturn,
  captureStatus,
  draftTarget,
  linePriceFacts,
  lineStateLabel,
  lineStateTheme,
  pendingLines,
  settlementText,
  totalsSummary,
} from '@/composables/useCaptura'
import LucideArrowLeft from '~icons/lucide/arrow-left'
import LucideExternalLink from '~icons/lucide/external-link'
import LucideHistory from '~icons/lucide/history'
import LucideLoader from '~icons/lucide/loader'
import LucidePackage from '~icons/lucide/package'
import LucidePlus from '~icons/lucide/plus'
import LucideRotateCcw from '~icons/lucide/rotate-ccw'
import LucideX from '~icons/lucide/x'
import LucideCircleAlert from '~icons/lucide/circle-alert'

// Precios' «Historial» of one product, the same sheet its own page opens.
const HistorySheet = defineAsyncComponent(
  () => import('@/components/precios/HistorySheet.vue'),
)

// «Capturar documento» review: what the books pipeline read from the paper,
// fixed by the worker, then one draft record (never submitted).
const props = defineProps({ name: { type: String, required: true } })
const route = useRoute()
const router = useRouter()

const review = ref(null)
const loadError = ref('')
const problem = ref('')
const busy = ref('')
const timedOut = ref(false)
const confirmDiscard = ref(false)
const changing = reactive({})
// «Create item»: what the server says the new Item would be, and the worker's edits.
const previews = reactive({})
const drafts = reactive({})
const payForm = reactive({
  bank_account: '',
  amount: '',
  posting_date: '',
  reference: '',
})
let paySeen = ''
let pollStart = 0
let timer = 0
let ticket = 0

// Line taps (supplier, item, leave out or restore, warehouse, «¿Ya se pagó?»)
// change the review at the tap and their writes queue one after another; every
// answer is the whole review, so the newest one replaces the screen once the
// run of taps ends, and a lost answer is settled by reading the review.
const taps = useTapWrites({ settle: settleRun })
let runAnswer = null
let runLost = false
let runRefused = false
let settling = Promise.resolve()
let refusals = 0
let gone = false
let tapSeq = 0
// the last review the books sent, untouched by taps: a run of refusals ends on it
let served = null
// a refusal's reason, shown on what it refused: supplier, warehouse, payment, line:<idx>
const refused = reactive({})
// a lost answer the next review read decides: key → { reason, kept(review) }
const unsure = new Map()
// the newest tap on each key: an older tap's lost answer no longer speaks for it
const newest = new Map()
// «¿Ya se pagó?» answered and not kept yet: { choice, account }
const asked = ref(null)
// a tap is on screen before the books answer: the blockers wait
const saving = ref(false)
// that tap leaves out or restores a line or answers «¿Ya se pagó?»: the totals' verdict waits too
const totalsSaving = ref(false)
const pageEl = ref(null)

const back = computed(() => capturaReturn(route.query))
const backLabel = computed(() =>
  back.value
    ? __('Back to {0}', [back.value.label])
    : __('Compras', null, 'Compras'),
)
const duplicate = computed(() => route.query.duplicate === '1')
const status = computed(() => captureStatus(review.value))
const supplierTitle = computed(
  () =>
    review.value?.supplier?.title ||
    review.value?.payment?.invoice?.supplier_name ||
    review.value?.supplier?.read_as ||
    '',
)
const title = computed(
  () =>
    supplierTitle.value || review.value?.doc_label || __('Capture document'),
)
const totals = computed(() => totalsSummary(review.value?.totals))
// what the books worked out before a tap they have not answered yet
const figureInk = computed(() =>
  totalsSaving.value ? 'text-ink-gray-6' : 'text-ink-gray-9',
)
const settlement = computed(() =>
  settlementText(review.value?.settlement, (n) =>
    money(n, totals.value.currency),
  ),
)
const historyItem = ref('')
const historyOpen = ref(false)
const pending = computed(() => pendingLines(review.value?.lines))
const isPurchase = computed(() =>
  ['Purchase Order', 'Purchase Invoice'].includes(review.value?.doc_type),
)
const canEdit = computed(() => Boolean(review.value?.can?.edit))
const canCreate = computed(() => Boolean(review.value?.can?.create_draft))
const payDirty = computed(() => {
  const p = review.value?.payment
  if (!p) return false
  return (
    (payForm.bank_account || '') !== (p.bank_account || '') ||
    Number(payForm.amount || 0) !== Number(p.amount || 0) ||
    (payForm.posting_date || '') !== (p.posting_date || '') ||
    (payForm.reference || '') !== (p.reference || '')
  )
})

// Pickers search with the requester's own read permissions (capture search).
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function priceFacts(line) {
  return linePriceFacts(line, {
    format: (n, currency) => money(n, currency || totals.value.currency),
    day: shortDay,
  })
}

function shortDay(value) {
  return formatDate(String(value).slice(0, 10))
}

function openHistory(line) {
  historyItem.value = line.item_code
  historyOpen.value = true
}

function searchFor(kind, txt) {
  return capturaApi('search', { name: props.name, kind, txt })
}

function newName(line) {
  return String(drafts[line.idx]?.item_name ?? '').trim()
}

function draftFrom(spec) {
  return {
    item_name: spec.item_name || '',
    item_group: spec.item_group || '',
    stock_uom: spec.stock_uom || '',
  }
}

function itemTracking(spec) {
  const parts = [__('Stock item, bought and sold')]
  if (spec.has_batch) parts.push(__('batches'))
  if (spec.has_serial) parts.push(__('serial numbers'))
  return parts.join(' · ')
}

// The payment form follows the server unless the worker is typing in it.
function syncPayForm(data) {
  const p = data?.payment
  if (!p) return
  const seen = JSON.stringify([
    p.bank_account,
    p.amount,
    p.posting_date,
    p.reference,
  ])
  if (seen === paySeen) return
  paySeen = seen
  Object.assign(payForm, {
    bank_account: p.bank_account || '',
    amount: p.amount || '',
    posting_date: p.posting_date || '',
    reference: p.reference || '',
  })
}

function apply(data) {
  if (!data) return
  served = structuredClone(data)
  review.value = data
  loadError.value = ''
  asked.value = null
  saving.value = false
  totalsSaving.value = false
  syncPayForm(data)
  for (const line of data.lines || []) {
    if (line.state !== 'mapped') delete changing[line.idx]
    else if (changing[line.idx] === undefined) changing[line.idx] = false
    if (line.new_item) {
      previews[line.idx] = line.new_item
      if (!drafts[line.idx]) drafts[line.idx] = draftFrom(line.new_item)
    }
  }
  schedule()
}

function schedule() {
  window.clearTimeout(timer)
  if (!review.value?.processing) {
    pollStart = 0
    timedOut.value = false
    return
  }
  if (!pollStart) pollStart = Date.now()
  if (Date.now() - pollStart > POLL_LIMIT_MS) {
    timedOut.value = true
    return
  }
  timer = window.setTimeout(poll, POLL_MS)
}

async function poll() {
  const mine = ticket
  try {
    const data = await capturaApi('review', { name: props.name })
    if (mine === ticket) apply(data)
  } catch {
    // A missed poll is retried on the next tick until the limit.
    if (mine === ticket) schedule()
  }
}

async function load() {
  const mine = ++ticket
  window.clearTimeout(timer)
  loadError.value = ''
  pollStart = 0
  timedOut.value = false
  try {
    const data = await capturaApi('review', { name: props.name })
    if (mine === ticket) apply(data)
  } catch (error) {
    if (mine === ticket) loadError.value = capturaMessage(error)
  }
}

function lookAgain() {
  timedOut.value = false
  pollStart = Date.now()
  poll()
}

/** Creating the draft or an item, saving the payment details and discarding wait for their answer, after the line taps already queued have landed; `ready` says whether to go on once they have. */
async function act(method, args = {}, key = method, ready = () => true) {
  busy.value = key
  problem.value = ''
  const mine = ticket
  const name = props.name
  try {
    await afterTaps()
    if (mine !== ticket || !ready()) return null
    const data = await capturaApi(method, { name, ...args })
    if (mine === ticket) apply(data)
    return data
  } catch (error) {
    if (mine === ticket) problem.value = capturaMessage(error)
    return null
  } finally {
    busy.value = ''
  }
}

// No answer came back (no connection, a server fault): the write may have been kept.
function answerLost(error) {
  const status = httpStatus(error)
  return !status || status === 429 || status >= 500
}

/** A line tap: `change` shows it on the review now and returns how to take it back; the write queues behind the others; `kept(review)` says whether a review has it, for a lost answer; `movesTotals` when the books' totals may change with it. */
function tap(key, method, args, change, kept, movesTotals = false) {
  const mine = ticket
  const name = props.name
  const where = supplierTitle.value
  const id = ++tapSeq
  newest.set(key, id)
  unsure.delete(key)
  delete refused[key]
  problem.value = ''
  saving.value = true
  if (movesTotals) totalsSaving.value = true
  const undo = change()
  return taps.run(async () => {
    try {
      const data = await capturaApi(method, { name, ...args })
      if (mine === ticket) runAnswer = data
    } catch (error) {
      if (!answerLost(error)) refuse(key, id, undo, error, mine, where)
      else if (mine === ticket) {
        runLost = true
        if (newest.get(key) === id)
          unsure.set(key, { reason: lostReason(error), kept })
      }
    }
  })
}

// Said on what a lost answer changed when the review read after it lacks it.
function lostReason(error) {
  return error?.offline
    ? __('No connection. Nothing was changed.')
    : capturaMessage(error)
}

function refuse(key, id, undo, error, mine, where) {
  // a later tap on the same thing replaced this one: the books' answer to it speaks
  if (newest.get(key) !== id) {
    undo()
    return
  }
  const reason = capturaMessage(error)
  if (gone || mine !== ticket) {
    toast.error(
      where
        ? __(
            'A change to the capture of {0} was not saved: {1}',
            [where, reason],
            'Captura',
          )
        : __('A change to a capture was not saved: {0}', [reason], 'Captura'),
    )
    return
  }
  refusals++
  runRefused = true
  undo()
  refused[key] = reason
}

// The run of taps ended: its newest answer is the review; a lost answer reads
// it; a run the books refused whole ends on the review they sent last.
function settleRun() {
  const restore = runRefused
  runRefused = false
  if (!runLost && !runAnswer) {
    if (restore && served) apply(served)
    return settling
  }
  const lost = runLost
  const answer = runAnswer
  runLost = false
  runAnswer = null
  settling = lost ? readAfterRun() : Promise.resolve(apply(answer))
  return settling
}

/** A lost answer the review lacks is told on what it changed, and stops a draft waiting behind it; one it has says nothing. */
function decide(data) {
  for (const [key, { reason, kept }] of unsure) {
    if (kept(data)) continue
    refusals++
    refused[key] = reason
  }
  unsure.clear()
}

async function readAfterRun() {
  const mine = ticket
  const from = taps.readFrom()
  try {
    const data = await capturaApi('review', { name: props.name })
    if (mine !== ticket) return
    // a newer tap is on screen: the read after its run decides
    if (!taps.isFresh(from)) runLost = true
    else {
      apply(data)
      decide(data)
    }
  } catch (error) {
    if (mine !== ticket) return
    runLost = true
    asked.value = null
    problem.value = capturaMessage(error)
  }
}

/** The line taps queued so far have landed and their review is on screen. */
async function afterTaps() {
  await taps.enqueue(() => {})
  await settleRun()
}

function lineAt(data, idx) {
  return (data?.lines || []).find((l) => l.idx === idx)
}

/** Patches one line of the review; the undo puts it back unless a later tap changed it again. */
function patchLine(idx, fields) {
  const lines = review.value?.lines || []
  const at = lines.findIndex((l) => l.idx === idx)
  if (at < 0) return () => {}
  const before = toRaw(lines[at])
  const wasChanging = changing[idx]
  const patched = { ...before, ...fields }
  lines[at] = patched
  return () => {
    const now = review.value?.lines || []
    const i = now.findIndex((l) => toRaw(l) === patched)
    if (i < 0) return
    now[i] = before
    if (wasChanging === undefined) delete changing[idx]
    else changing[idx] = wasChanging
  }
}

function setSupplier(option) {
  if (!option?.value) return
  tap(
    'supplier',
    'set_supplier',
    { supplier: option.value },
    () => {
      const before = toRaw(review.value.supplier)
      const patched = { ...before, name: option.value, title: option.label }
      review.value.supplier = patched
      return () => {
        if (toRaw(review.value?.supplier) === patched)
          review.value.supplier = before
      }
    },
    (r) => r.supplier?.name === option.value,
  )
}

function dropLine(line, dropped) {
  const idx = line.idx
  const state = line.candidates?.length ? 'ask' : 'new'
  tap(
    `line:${idx}`,
    'drop_line',
    { idx, dropped: dropped ? 1 : 0 },
    () => {
      const undo = patchLine(
        idx,
        dropped
          ? { state: 'dropped', item_code: null, item_name: null }
          : { state },
      )
      if (dropped) delete changing[idx]
      return undo
    },
    (r) => (lineAt(r, idx)?.state === 'dropped') === dropped,
    true,
  )
}

function setWarehouse(value) {
  if (!value || !review.value?.warehouse) return
  tap(
    'warehouse',
    'set_warehouse',
    { warehouse: value },
    () => {
      const before = toRaw(review.value.warehouse)
      const patched = { ...before, value, reason: null }
      review.value.warehouse = patched
      return () => {
        if (toRaw(review.value?.warehouse) === patched)
          review.value.warehouse = before
      }
    },
    (r) => r.warehouse?.value === value,
  )
}

// Money: the answer shows as asked (its button spinning, the others off) until the books keep it.
function answerPayment(choice, account = null) {
  const args = account ? { choice, account } : { choice }
  tap(
    'payment',
    'answer_payment',
    args,
    () => {
      asked.value = { choice, account }
      return () => {
        asked.value = null
      }
    },
    (r) => !(r.questions || []).some((q) => q.type === 'payment_confirmation'),
    true,
  )
}

// A mapped line being changed has no staged proposal: ask what a new item
// would be, so «Create item» is there when no existing item fits.
async function startChange(line) {
  const idx = line.idx
  changing[idx] = true
  delete previews[idx]
  delete drafts[idx]
  if (!review.value?.can?.create_item) return
  const mine = ticket
  try {
    const spec = await capturaApi('item_preview', { name: props.name, idx })
    if (mine !== ticket || !changing[idx]) return
    previews[idx] = spec
    drafts[idx] = draftFrom(spec)
  } catch (error) {
    if (mine === ticket) problem.value = capturaMessage(error)
  }
}

// «Es este producto»: the line reads as assigned now; what it cost and sells
// for come with the answer, into a slot kept for them so the lines below stay put.
function mapLine(line, itemCode, itemName) {
  if (!itemCode) return
  const idx = line.idx
  tap(
    `line:${idx}`,
    'map_line',
    { idx, item_code: itemCode },
    () => {
      const undo = patchLine(idx, {
        item_code: itemCode,
        item_name: itemName || itemCode,
        state: 'mapped',
        paid: null,
        selling: null,
        prices_coming: true,
      })
      changing[idx] = false
      return undo
    },
    (r) => lineAt(r, idx)?.item_code === itemCode,
  )
}

async function createItem(line) {
  const name = newName(line)
  if (!name) return
  const spec = previews[line.idx] || {}
  const draft = drafts[line.idx] || {}
  const args = { idx: line.idx, item_name: name }
  // Only a changed group or unit is sent: the server keeps its own default.
  if (draft.item_group && draft.item_group !== spec.item_group)
    args.item_group = draft.item_group
  if (draft.stock_uom && draft.stock_uom !== spec.stock_uom)
    args.stock_uom = draft.stock_uom
  if (line.state === 'mapped') args.replace = 1
  delete refused[`line:${line.idx}`]
  const data = await act('create_item', args, `create_item:${line.idx}`)
  if (data) changing[line.idx] = false
}

function paymentArgs() {
  return {
    bank_account: payForm.bank_account || null,
    amount: payForm.amount === '' ? null : payForm.amount,
    posting_date: payForm.posting_date || null,
    reference: payForm.reference ?? '',
  }
}
function savePayment() {
  return act('set_payment', paymentArgs())
}

async function createDraft() {
  // The draft is built from what the worker sees: no line tap before it was
  // refused, lost and not kept, or is still unknown.
  const seen = refusals
  const landed = () => refusals === seen && !runLost
  // Typed payment details go first, so the draft is built from them.
  if (review.value?.payment && payDirty.value) {
    const saved = await act('set_payment', paymentArgs(), 'set_payment', landed)
    if (!saved || !saved.can?.create_draft) return heldBack(landed)
  }
  const data = await act(
    'create_draft',
    {},
    'create_draft',
    () => landed() && canCreate.value,
  )
  // Not created: the review now carries what is still missing (e.g. a
  // warehouse question); it is already on screen.
  if (data?.created) openDraft(data.created)
  else heldBack(landed)
}

// A draft held back by a tap before it: its reason sits on what it changed, maybe off screen.
async function heldBack(landed) {
  if (landed()) return
  await nextTick()
  const reason = pageEl.value?.querySelector('[role="alert"]')
  if (reason) scrollWithin(reason, { block: 'center' })
}

// The draft opens in the shell, never Desk: the engine names its page, a
// payment as its cobro or pago, a póliza on Documentos' record.
function openDraft(created) {
  const target = draftTarget(created, {
    returnTo: route.query.return_to,
    returnLabel: route.query.return_label,
    capture: props.name,
  })
  if (!target) {
    problem.value = __('This draft cannot be opened from here.')
    return
  }
  return router.push(target.to)
}

async function discard() {
  const data = await act('discard')
  confirmDiscard.value = false
  if (!data) return
  toast.success(__('Capture discarded'))
  if (back.value) goBack()
}

function goBack() {
  const to = back.value?.to
  if (to) {
    // Shell pages without reloading; other apps as a page load.
    if (to.startsWith('/crm/')) return router.push(to.slice(4))
    return window.location.assign(to)
  }
  const type = review.value?.doc_type
  router.push({
    name: type === 'Purchase Order' || !type ? 'Compras' : 'Gastos',
  })
}

watch(
  () => props.name,
  () => {
    review.value = null
    problem.value = ''
    confirmDiscard.value = false
    paySeen = ''
    for (const key of Object.keys(changing)) delete changing[key]
    for (const key of Object.keys(previews)) delete previews[key]
    for (const key of Object.keys(drafts)) delete drafts[key]
    for (const key of Object.keys(refused)) delete refused[key]
    taps.reset()
    unsure.clear()
    newest.clear()
    runAnswer = null
    runLost = false
    runRefused = false
    served = null
    asked.value = null
    saving.value = false
    totalsSaving.value = false
    load()
  },
  { immediate: true },
)
// Taps still queued go out; a refusal then says so in a toast.
onBeforeUnmount(() => {
  gone = true
  ticket++
  taps.reset()
  window.clearTimeout(timer)
})
</script>
