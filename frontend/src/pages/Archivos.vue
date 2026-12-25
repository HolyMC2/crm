<template>
  <div v-if="!boot" class="space-y-3 p-6" aria-busy="true">
    <div class="h-6 w-40 animate-pulse rounded-4 bg-surface-gray-2" />
    <div class="h-14 animate-pulse rounded-4 bg-surface-gray-2" />
    <div class="h-14 animate-pulse rounded-4 bg-surface-gray-2" />
  </div>
  <section
    v-else-if="!boot.enabled"
    class="mx-auto w-full max-w-xl space-y-4 p-6"
    role="alert"
  >
    <h1 class="text-xl font-semibold text-ink-gray-9">
      {{ __('We could not open Archivos') }}
    </h1>
    <p v-if="!bootTrouble" class="text-base text-ink-gray-7">
      {{
        boot.reason ||
        __(
          'We could not check your permissions. Try again or ask your manager for access.',
        )
      }}
    </p>
    <ArchivoGuard
      :state="
        bootTrouble || {
          code: 'permission',
          message: __(
            'Archivos needs read access to at least one company and its documents.',
          ),
          actions: [
            { label: __('Retry permissions'), kind: 'retry' },
            { label: __('Ask for access'), kind: 'copy' },
            { label: __('Back'), kind: 'back' },
          ],
        }
      "
      :copy-text="
        __(
          'I need access to Archivos in Muelle (documents of my company) to receive and classify receipts.',
        )
      "
      @action="onPageGuard"
    />
  </section>
  <ModuleLayout
    v-else
    title="Archivos"
    :entries="[]"
    :active-key="view"
    @select="(value) => go({ view: value })"
  >
    <template #sidebar>
      <ArchivosNav
        :view="view"
        :current-key="browseState.key"
        :counts="counts"
        :summary="summary"
        :folders="folders"
        @select="go"
        @new-folder="openNewFolder"
        @folder-action="onFolderAction"
        @move-to="onMoveTo"
      />
      <div
        v-if="boot.can_configure"
        class="mt-6 border-t border-outline-gray-2 px-3 pt-4 text-sm"
      >
        <router-link
          :to="{
            name: 'ArchivosConectores',
            query: company ? { company } : {},
          }"
          class="flex min-h-11 items-center gap-2 text-ink-gray-6 hover:text-ink-gray-8"
          :title="
            __(
              'Connect your Paperless archive and your invoice mailbox, check that they work and run the initial import.',
            )
          "
          ><LucideSettings class="h-4 w-4 shrink-0" />{{
            __('Archive settings')
          }}</router-link
        >
      </div>
    </template>
    <div
      class="relative flex min-h-0 flex-1 flex-col"
      @dragenter="onPageDrag"
      @dragover="onPageDrag"
    >
      <!-- A file dragged anywhere on the page is received, not opened by the browser -->
      <div
        v-if="pageDragging"
        class="absolute inset-0 z-20 flex items-center justify-center bg-surface-base p-6"
        @dragover.prevent
        @dragleave.self="pageDragging = false"
        @drop.prevent="onPageDrop"
      >
        <div
          class="pointer-events-none flex flex-col items-center gap-2 rounded-7 border-2 border-dashed border-outline-gray-5 px-10 py-12 text-center"
        >
          <LucideCloudUpload class="h-8 w-8 text-ink-gray-7" />
          <p class="text-lg font-semibold text-ink-gray-9">
            {{
              targetCtx?.supported
                ? __('Drop to receive for {0}', [
                    targetCtx.title || target?.name,
                  ])
                : openFolderTitle
                  ? __('Drop to file it in {0}', [openFolderTitle])
                  : __('Drop to receive it in {0}', [company])
            }}
          </p>
          <p class="text-sm text-ink-gray-6">
            {{ __('You choose who can see it before sending.') }}
          </p>
        </div>
      </div>
      <a
        v-if="returnTo"
        :href="returnTo"
        class="flex min-h-11 shrink-0 items-center gap-2 border-b border-outline-gray-2 px-4 text-sm text-ink-gray-7 hover:bg-surface-gray-1"
        ><LucideArrowLeft class="h-4 w-4" />{{
          __('Back to {0}', [returnLabel || __('the previous record')])
        }}</a
      >
      <!-- Phone: the list and the company side by side, one row above the queue -->
      <div
        class="shrink-0 gap-2 border-b border-outline-gray-2 px-3 py-2 sm:hidden"
        :class="[
          documentName || fileId ? 'hidden' : 'grid',
          boot.companies.length > 1
            ? 'grid-cols-[minmax(0,3fr)_minmax(0,2fr)] large-text:grid-cols-1'
            : '',
        ]"
      >
        <ArchivosNav
          mobile
          :view="view"
          :current-key="browseState.key"
          :counts="counts"
          :summary="summary"
          :folders="folders"
          @select="go"
        />
        <FormControl
          v-if="boot.companies.length > 1"
          class="[&_select]:h-11"
          type="select"
          :aria-label="__('Company')"
          :model-value="company"
          :options="boot.companies.map((c) => ({ value: c, label: c }))"
          @update:model-value="selectCompany"
        />
      </div>
      <div
        v-if="boot.companies.length > 1"
        class="hidden shrink-0 border-b border-outline-gray-2 px-3 py-2 sm:block"
      >
        <FormControl
          class="h-11 sm:h-auto"
          type="select"
          :aria-label="__('Company')"
          :model-value="company"
          :options="boot.companies.map((c) => ({ value: c, label: c }))"
          @update:model-value="selectCompany"
        />
      </div>

      <!-- Explorar: the file manager -->
      <div v-if="browsing" class="flex min-h-0 flex-1">
        <div
          class="flex min-h-0 w-full flex-col border-outline-gray-2 lg:w-[560px] lg:shrink-0 lg:border-r"
          :class="fileId ? 'hidden lg:flex' : 'flex'"
        >
          <ExpandTransition>
            <ArchivoUpload
              v-if="uploadOpen"
              class="m-3"
              :company="company"
              :folder="openFolder"
              :limit-mb="boot.upload_limit_mb || 10"
              :initial-file="droppedFile"
              @received="onReceived"
              @cancel="closeUpload"
            />
          </ExpandTransition>
          <ArchivosBrowser
            ref="browser"
            :view="view"
            :current-key="browseState.key"
            :q="browseState.q"
            :kind="browseState.kind"
            :channel="browseState.channel"
            :month="browseState.month"
            :sort="browseState.sort"
            :data="browseData"
            :loading="browseLoading"
            :problem-state="browseProblem"
            :active-id="fileId"
            :locale="locale"
            @navigate="go"
            @patch="onFilter"
            @open="(item) => patch({ file: item.id })"
            @more="loadBrowse({ more: true })"
            @retry="loadBrowse()"
            @move="(items) => askMove(docNames(items))"
            @trash="(items) => trashFiles(docNames(items))"
            @restore="(items) => restoreFiles(docNames(items))"
            @download="download"
            @upload="openUpload"
            @new-folder="openNewFolder"
            @folder-action="onFolderAction"
            @move-to="onMoveTo"
            @rename="askRename"
          />
        </div>
        <section
          class="min-h-0 min-w-0 flex-1 flex-col"
          :class="fileId ? 'flex' : 'hidden lg:flex'"
        >
          <ArchivoPreview
            v-if="fileId"
            :id="fileId"
            :key="`${fileId}:${previewVersion}`"
            :company="company"
            :view="view"
            :current-key="browseState.key"
            :limit-mb="boot.upload_limit_mb || 10"
            :locale="locale"
            :auto-rename="renameWanted === fileId"
            @close="patch({ file: undefined })"
            @changed="afterWrite"
            @patched="onFilePatched"
            @trash="(item) => trashFiles(docNames([item]))"
            @restore="(item) => restoreFiles(docNames([item]))"
            @move="(item) => askMove(docNames([item]))"
            @classify="openInBandeja"
            @open-id="(id) => patch({ file: id })"
            @redirect="(id) => patch({ file: id })"
            @view="viewPicture"
          />
          <div
            v-else
            class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <LucideFolder class="h-10 w-10 text-ink-gray-4" />
            <p class="text-base text-ink-gray-7">
              {{ __('Pick a file to see it here.') }}
            </p>
          </div>
        </section>
      </div>

      <!-- Bandeja: the intake queue -->
      <div v-else class="flex min-h-0 flex-1">
        <Fab
          v-if="primaryDock && !documentName"
          :label="uploadOpen ? __('Close') : __('Receive')"
          :icon="uploadOpen ? 'lucide-x' : 'lucide-upload'"
          :extended="false"
          :aria-expanded="uploadOpen ? 'true' : 'false'"
          @click="toggleUpload"
        />
        <section
          class="flex min-h-0 w-full flex-col border-outline-gray-2 lg:w-[420px] lg:shrink-0 lg:border-r"
          :class="documentName ? 'hidden lg:flex' : 'flex'"
          :aria-label="viewLabel(view)"
        >
          <div class="shrink-0 space-y-3 p-4 max-sm:pt-0">
            <!-- On a phone the list picker names the view and «Receive» docks
                 in the command bar -->
            <div class="hidden items-start gap-3 sm:flex">
              <div class="min-w-0 flex-1">
                <h1 class="text-xl font-semibold text-ink-gray-9">
                  {{ viewLabel(view) }}
                </h1>
                <p class="text-sm text-ink-gray-6">
                  {{ viewHint(view) }}
                </p>
              </div>
              <Button
                variant="solid"
                class="min-h-11 shrink-0 sm:min-h-0"
                :icon-left="uploadOpen ? LucideX : LucideUpload"
                :label="uploadOpen ? __('Close') : __('Receive')"
                :aria-expanded="uploadOpen ? 'true' : 'false'"
                @click="toggleUpload"
              />
            </div>
            <div
              v-if="target"
              class="space-y-2 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3"
            >
              <div class="flex items-center gap-2">
                <p class="min-w-0 flex-1 text-sm text-ink-gray-8">
                  <template v-if="targetCtx"
                    >{{ __('For {0}', [doctypeLabel(target.doctype)]) }}
                    <strong>{{
                      targetCtx.title || target.name
                    }}</strong></template
                  >
                  <template v-else>{{ __('Checking the record…') }}</template>
                </p>
                <Button
                  variant="ghost"
                  class="min-h-11 sm:min-h-0"
                  :label="__('Remove record')"
                  @click="clearTarget"
                />
              </div>
              <ArchivoGuard
                v-if="targetProblem"
                :state="targetProblem"
                @action="onTargetGuard"
              />
              <ArchivosRegistroPanel
                v-else-if="targetCtx"
                :doctype="target.doctype"
                :name="target.name"
                :return-to="returnTo"
                :return-label="returnLabel"
              />
            </div>
            <ExpandTransition>
              <ArchivoUpload
                v-if="uploadOpen"
                :company="company"
                :target="targetCtx?.supported ? targetCtx : null"
                :limit-mb="boot.upload_limit_mb || 10"
                :initial-file="droppedFile"
                @received="onReceived"
                @cancel="closeUpload"
              />
            </ExpandTransition>
            <FormControl
              v-if="!fiscalView"
              v-model="q"
              data-list-search
              class="[&_input]:min-h-11 sm:[&_input]:min-h-0"
              type="text"
              :placeholder="__('Search title, issuer, tag or text')"
              :aria-label="__('Search files')"
              enterkeyhint="search"
            />
          </div>

          <!-- Huecos fiscales: its own queue; a document opens on the right -->
          <HuecosFiscales
            v-if="fiscalView"
            class="min-h-0 flex-1"
            :company="company"
            :kind="gapsKind"
            :return-to="gapsReturn"
            :heading="false"
            :uuid="String(route.query.uuid || '')"
            @kind-change="(kind) => patch({ kind, uuid: undefined })"
            @clear-uuid="patch({ uuid: undefined })"
            @open-document="open"
          />
          <div v-else class="min-h-0 flex-1 overflow-y-auto">
            <div
              v-if="listLoading && !rows.length"
              class="space-y-2 px-4"
              aria-hidden="true"
            >
              <div
                v-for="n in 6"
                :key="n"
                class="h-14 animate-pulse rounded-4 bg-surface-gray-2"
              />
            </div>
            <div v-else-if="listProblem" class="px-4">
              <ArchivoGuard :state="listProblem" @action="loadList()" />
            </div>
            <div v-else-if="!rows.length" class="px-6 py-10 text-center">
              <Icon
                :icon="emptyState.icon"
                class="mx-auto h-10 w-10 text-ink-gray-4"
              />
              <p class="mt-3 text-base-medium text-ink-gray-8">
                {{ emptyState.title }}
              </p>
              <p class="mt-1 text-sm text-ink-gray-6">{{ emptyState.body }}</p>
              <div class="mt-4 flex flex-wrap justify-center gap-2">
                <Button
                  v-if="q"
                  class="min-h-11 sm:min-h-0"
                  :label="__('Clear search')"
                  @click="q = ''"
                />
                <Button
                  v-else-if="view === 'por_clasificar'"
                  variant="solid"
                  class="min-h-11 sm:min-h-0"
                  :label="__('Receive file')"
                  @click="openUpload"
                />
                <a
                  v-if="returnTo && lastDone"
                  :href="
                    withDone(returnTo, lastDone.doctype, lastDone.reference) ||
                    returnTo
                  "
                  class="inline-flex min-h-11 items-center rounded-4 border border-outline-gray-2 px-4 text-base text-ink-gray-8 sm:min-h-8"
                  >{{
                    __('Back to {0}', [
                      returnLabel || __('the previous record'),
                    ])
                  }}</a
                >
              </div>
              <!-- Phones have no second pane: explain the app under the empty queue -->
              <ArchivosOverview
                v-if="view === 'por_clasificar' && !q"
                class="mt-6 border-t border-outline-gray-2 !p-0 !pt-6 text-left lg:hidden"
                :company="company"
                :counts="counts"
                :limit-mb="boot.upload_limit_mb || 10"
                @view="(value) => go({ view: value })"
                @file="receiveFile"
              />
            </div>
            <ul
              v-else
              class="divide-y divide-outline-gray-1"
              :aria-label="viewLabel(view)"
            >
              <li
                v-for="row in rows"
                :key="row.name"
                :data-fresh="live.fresh.value.has(row.name) ? '' : undefined"
              >
                <button
                  type="button"
                  data-key-row
                  class="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-outline-gray-4"
                  :class="row.name === documentName ? 'bg-surface-gray-2' : ''"
                  :aria-current="row.name === documentName ? 'true' : undefined"
                  :data-row-current="row.name === documentName || undefined"
                  @click="open(row.name)"
                >
                  <span
                    class="flex h-9 w-9 shrink-0 items-center justify-center rounded-6 bg-surface-gray-2"
                    :title="kindLabel(row.document_kind)"
                  >
                    <Icon
                      :icon="kindIcon(row.document_kind)"
                      class="h-4 w-4 text-ink-gray-6"
                    />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-1.5">
                      <span
                        class="truncate text-base-medium text-ink-gray-9"
                        :title="row.title"
                        >{{ displayTitle(row) }}</span
                      >
                      <LucideLock
                        v-if="row.visibility === 'Private'"
                        class="h-3 w-3 shrink-0 text-ink-gray-5"
                        :aria-label="__('Only you can see it')"
                      />
                    </span>
                    <span class="block truncate text-sm text-ink-gray-6">{{
                      [
                        row.counterparty || kindLabel(row.document_kind),
                        row.document_date
                          ? formatDay(row.document_date, locale)
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    }}</span>
                  </span>
                  <span class="flex shrink-0 flex-col items-end gap-1">
                    <Badge
                      v-if="row.assigned_to_me"
                      theme="blue"
                      :label="__('Yours to review')"
                    />
                    <Badge
                      v-else-if="view !== 'por_clasificar'"
                      :theme="statusTheme(row.status)"
                      :label="statusLabel(row.status)"
                    />
                    <span
                      class="text-xs text-ink-gray-5"
                      :title="formatDay(row.modified, locale)"
                      >{{ ageLabel(row.modified, locale) }}</span
                    >
                  </span>
                </button>
              </li>
            </ul>
            <div v-if="hasMore" class="p-4">
              <Button
                class="min-h-11 w-full sm:min-h-0"
                :label="__('Load more')"
                :loading="listLoading"
                @click="loadList({ more: true })"
              />
            </div>
          </div>
        </section>

        <!-- Record -->
        <section
          class="min-h-0 min-w-0 flex-1 flex-col"
          :class="documentName ? 'flex' : 'hidden lg:flex'"
        >
          <!-- «Crear compra»: the purchase being created, painted from the CFDI -->
          <CompraCreando
            v-if="documentName && creating"
            :key="creating"
            :uuid="creating"
            @back="router.back()"
            @missing="patch({ compra: undefined })"
          />
          <ArchivoDetail
            v-if="documentName"
            v-show="!creating"
            :key="documentName"
            :name="documentName"
            :boot="boot"
            :target="targetCtx"
            @close="closeDocument"
            @done="onDone"
            @updated="onUpdated"
            @clear-target="clearTarget"
          />
          <div v-else class="min-h-0 flex-1 overflow-y-auto">
            <ArchivosOverview
              :company="company"
              :counts="counts"
              :limit-mb="boot.upload_limit_mb || 10"
              @view="(value) => go({ view: value })"
              @file="receiveFile"
            />
          </div>
        </section>
      </div>
    </div>

    <MoveDialog
      v-model:open="moveState.open"
      :folders="folders"
      :current="moveState.current"
      :blocked="moveState.blocked"
      :title="moveState.title"
      @choose="onMoveChosen"
    />
    <FolderDialog
      v-model:open="folderState.open"
      :mode="folderState.mode"
      :folder="folderState.folder"
      :error-text="folderState.error"
      @submit="onFolderSubmit"
    />

    <!-- A picture full screen; a swipe walks the pictures of the list. -->
    <MediaViewer
      v-if="viewer.wanted"
      v-model:open="viewer.open"
      v-model:index="viewer.index"
      :items="viewer.items"
      :title="viewer.items[viewer.index]?.name || ''"
    />
  </ModuleLayout>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  provide,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDebounceFn } from '@vueuse/core'
import { Badge, Button, FormControl, toast } from 'frappe-ui'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import { useListKeys } from '@/composables/pageKeys'
import { useLiveList } from '@/composables/liveList'
import ArchivoDetail from '@/components/archivos/ArchivoDetail.vue'
import ArchivoGuard from '@/components/archivos/ArchivoGuard.vue'
import ArchivoPreview from '@/components/archivos/ArchivoPreview.vue'
import Fab from '@/components/ui/Fab.vue'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { primaryDock } from '@/components/ui/primaryDock'
import ArchivoUpload from '@/components/archivos/ArchivoUpload.vue'
import ArchivosBrowser from '@/components/archivos/ArchivosBrowser.vue'
import ArchivosNav from '@/components/archivos/ArchivosNav.vue'
import ArchivosOverview from '@/components/archivos/ArchivosOverview.vue'
import ArchivosRegistroPanel from '@/components/archivos/ArchivosRegistroPanel.vue'
import FolderDialog from '@/components/archivos/FolderDialog.vue'
import HuecosFiscales from '@/components/archivos/HuecosFiscales.vue'
import MoveDialog from '@/components/archivos/MoveDialog.vue'
import CompraCreando from '@/components/archivos/CompraCreando.vue'
import {
  ARCHIVO_WRITES,
  CARD,
  followsRefusal,
  readAhead,
  useArchivoWrites,
} from '@/components/archivos/archivoWrites'
import { useTapWrites } from '@/composables/useTapWrites'
import { whenIdle } from '@/utils/idleWarm'
import {
  BROWSE,
  MANAGE,
  ageLabel,
  archivosApi,
  archivosBoot as boot,
  canManageItem,
  displayTitle,
  folderPictures,
  doctypeLabel,
  folderLine,
  formatDay,
  EXPLORAR_KEYS,
  isBrowseView,
  kindIcon,
  kindLabel,
  loadArchivosBoot,
  nextAfter,
  normalizeView,
  parseBrowseState,
  parseTarget,
  problem,
  safeReturn,
  statusLabel,
  statusTheme,
  viewHint,
  viewLabel,
  withDone,
} from '@/composables/useArchivos'
import { tenantLocale } from '@/utils/tenantFormat'
import Icon from '@/components/Icon.vue'
import LucideSettings from '~icons/lucide/settings'
import LucideCloudUpload from '~icons/lucide/cloud-upload'
import LucideArrowLeft from '~icons/lucide/arrow-left'
import LucideFolder from '~icons/lucide/folder'
import LucideX from '~icons/lucide/x'
import LucideUpload from '~icons/lucide/upload'
import LucideLock from '~icons/lucide/lock'

const route = useRoute(),
  router = useRouter()
const locale = computed(() => tenantLocale())

// URL is state: view, key, search, filters, company, open file or document.
const view = computed(() => normalizeView(route.query.view))
const browsing = computed(() => isBrowseView(view.value))
const browseState = computed(() => parseBrowseState(route.query))
const fileId = computed(() => (browsing.value ? browseState.value.file : ''))
const documentName = computed(() => String(route.query.document || ''))
// The CFDI whose purchase is being created («Creando la compra…»), by its UUID.
const creating = computed(() => String(route.query.compra || ''))
const target = computed(() => parseTarget(String(route.query.target || '')))
const returnTo = computed(() => safeReturn(String(route.query.return_to || '')))
const returnLabel = computed(() =>
  String(route.query.return_label || '').slice(0, 40),
)
// «Huecos fiscales»: the kind is in the URL; its steps come back to it.
const fiscalView = computed(() => view.value === 'huecos_fiscales')
const gapsKind = computed(() => String(route.query.kind || ''))
const gapsReturn = computed(() => {
  const params = new URLSearchParams({ view: 'huecos_fiscales' })
  if (gapsKind.value) params.set('kind', gapsKind.value)
  if (route.query.company) params.set('company', String(route.query.company))
  return `/crm/archivos?${params.toString()}`
})
// Keyboard standard: search, j/k rows, Enter opens beside the list, c receives
// a file, Esc closes the open file or document (Explorar adds its own keys).
useListKeys({
  page: 'archivos',
  search: true,
  rows: true,
  open: true,
  // Explorar's rows carry a checkbox (data-row-check): x, Shift+X, Ctrl+A select.
  select: true,
  // Space, Delete and F2 are Explorar's own; Alt+H lists them only there.
  extra: () => (browsing.value ? EXPLORAR_KEYS : []),
  create: () => {
    uploadOpen.value = true
  },
  close: () => {
    if (fileId.value) return void patch({ file: undefined })
    if (!documentName.value) return false
    closeDocument()
  },
})
const company = computed(
  () =>
    String(route.query.company || '') ||
    targetCtx.value?.company ||
    boot.value?.company ||
    '',
)
const q = ref(String(route.query.q || ''))

const rows = ref([]),
  counts = ref({}),
  page = ref(1),
  hasMore = ref(false),
  listLoading = ref(false),
  listProblem = ref(null),
  uploadOpen = ref(false),
  targetCtx = ref(null),
  targetProblem = ref(null),
  lastDone = ref(null),
  pageDragging = ref(false),
  droppedFile = ref(null)

// A picture full screen. The viewer lives here, not in the preview pane: the
// pane is rebuilt for each file, and the viewer walks the folder's pictures.
const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)
const viewer = reactive({ wanted: false, open: false, items: [], index: 0 })
function viewPicture(opened) {
  const found = folderPictures(
    browseData.value?.items,
    { ...opened, id: fileId.value },
    locale.value,
  )
  if (!found) return
  Object.assign(viewer, { ...found, wanted: true, open: true })
}
// Closing lands on the picture the worker ended on.
watch(
  () => viewer.open,
  (open) => {
    const seen = viewer.items[viewer.index]
    if (!open && seen && seen.id !== fileId.value) patch({ file: seen.id })
  },
)

// Browse state: the folder tree, the counts and one page of files.
const folders = ref([]),
  summary = ref(null),
  browseData = ref(null),
  browseLoading = ref(false),
  browseProblem = ref(null),
  browsePage = ref(1),
  browser = ref(null)

// A folder made at the tap takes its real name when create_folder answers; a
// tap on it (open it, move files into it) before then waits for that name.
const madeFolders = new Map()
function whenFolder(key, run) {
  const made = madeFolders.get(key)
  if (!made) return run(key)
  made.then((real) => real && run(real))
}
const openFolder = computed(() =>
  view.value === 'carpeta' ? browseState.value.key : '',
)
const openFolderTitle = computed(
  () => folders.value.find((f) => f.name === openFolder.value)?.title || '',
)

// Receiving: the header button, the empty queue, the overview and a file
// dropped anywhere on the page all open the same intake panel.
function openUpload() {
  uploadOpen.value = true
}
function closeUpload() {
  uploadOpen.value = false
  droppedFile.value = null
}
function toggleUpload() {
  if (uploadOpen.value) closeUpload()
  else openUpload()
}
function receiveFile(file) {
  droppedFile.value = file
  // On a phone only one pane shows: bring back the list, where intake lives.
  const wide = window.matchMedia?.('(min-width: 1024px)').matches
  if (!wide && (documentName.value || fileId.value))
    patch({ document: undefined, file: undefined, compra: undefined })
  openUpload()
}
function hasFiles(event) {
  return [...(event.dataTransfer?.types || [])].includes('Files')
}
function onPageDrag(event) {
  if (!hasFiles(event)) return
  event.preventDefault()
  pageDragging.value = true
}
function onPageDrop(event) {
  pageDragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) receiveFile(file)
}
const emptyState = computed(() => {
  if (q.value)
    return {
      icon: 'search',
      title: __('No file matches «{0}»', [q.value]),
      body: __('Try the issuer, a tag or part of the text.'),
    }
  if (view.value === 'ayuda')
    return {
      icon: 'check-circle',
      title: __('Nothing needs attention'),
      body: __(
        'Files that could not be read or processed show up here with what to do.',
      ),
    }
  return {
    icon: 'inbox',
    title: lastDone.value ? __('All classified') : __('Nothing to classify'),
    body: __(
      'When you receive an invoice, receipt or contract it shows up here until you link it to its operation.',
    ),
  }
})

// Por clasificar answers at the tap: a document's writes queue in order, each
// with the version the one before it left; one quiet read follows a run.
let pageAlive = true
onBeforeUnmount(() => (pageAlive = false))
// Explorar answers at the tap too: a file leaves, moves or takes its new name at
// once, trash and move offer «Deshacer», and one quiet read follows a run. The
// counts are patched here; the tree is read again only when a folder changed.
const fileWrites = useTapWrites({
  settle: () => loadBrowse({ quiet: true }),
  settleMs: 800,
})
const documentWrites = useArchivoWrites({
  settle: () => loadList({ quiet: true }),
  // A rename waits for a move of the same file tapped before it.
  before: () => fileWrites.enqueue(() => {}),
  // Away from the Bandeja (another page, or an Explorar view, which has no
  // document pane) a toast names the document and says why; «Abrir» brings it.
  reopen: (name, refusal) => {
    if (pageAlive && route.name === 'Archivos' && !browsing.value) {
      if (documentName.value !== name)
        patch({ document: name, compra: undefined })
      return
    }
    const reason = problem(refusal.error).message
    const company = refusal.company || ''
    toast.error(refusal.title || reason, {
      ...(refusal.title ? { description: reason } : {}),
      duration: 8000,
      action: {
        label: __('Open', null, 'Open a record'),
        onClick: () =>
          router.push({
            name: 'Archivos',
            query: { ...(company ? { company } : {}), document: name },
          }),
      },
    })
  },
})
provide(ARCHIVO_WRITES, documentWrites)
const writes = documentWrites.writes

const STICKY = ['company', 'target', 'return_to', 'return_label']
function cleaned(query) {
  const next = { ...query }
  for (const key of Object.keys(next))
    if (next[key] === undefined || next[key] === '') delete next[key]
  return next
}
function patch(query) {
  return router.replace({ query: cleaned({ ...route.query, ...query }) })
}
/** Change list: a new view or key starts clean, keeping only what follows us. */
function go({ view: value, key = '' }) {
  if (value === 'carpeta' && madeFolders.has(key))
    return whenFolder(key, (real) => go({ view: value, key: real }))
  const next = {}
  for (const name of STICKY)
    if (route.query[name]) next[name] = route.query[name]
  if (value && value !== 'por_clasificar') next.view = value
  if (key) next.key = key
  q.value = ''
  router.push({ query: next })
}
function onFilter(patchValues) {
  patch({ ...patchValues, file: undefined })
}
// Another document (or none) leaves «Creando la compra…» of the one before: its
// answer then comes as a toast.
function selectCompany(value) {
  patch({
    company: value,
    document: undefined,
    file: undefined,
    compra: undefined,
  })
}
function open(name) {
  router.push({
    query: cleaned({ ...route.query, document: name, compra: undefined }),
  })
}
function closeDocument() {
  patch({ document: undefined, compra: undefined })
}
function clearTarget() {
  targetCtx.value = null
  targetProblem.value = null
  patch({ target: undefined })
}
/** A browse document continues in the Bandeja, where classifying lives. */
function openInBandeja(name) {
  router.push({
    query: {
      ...route.query,
      view: undefined,
      key: undefined,
      file: undefined,
      document: name,
    },
  })
}

// The boot's company and start() name the same page within one tick: start asks
// only for a page nobody requested yet (ifNew); every other caller reloads.
let requestSeq = 0
let listKey = ''
async function loadList({ more = false, ifNew = false, quiet = false } = {}) {
  if (!company.value || browsing.value || fiscalView.value) return
  // The quiet read after a run of taps re-reads the first page only.
  if (quiet && page.value > 1) return
  const params = {
    view: view.value,
    company: company.value,
    query: q.value,
    page: more ? page.value + 1 : 1,
  }
  const key = JSON.stringify(params)
  if (ifNew && key === listKey) return
  listKey = key
  const seq = ++requestSeq
  const from = writes.readFrom()
  if (!quiet) {
    listLoading.value = true
    listProblem.value = null
  }
  try {
    const data = await archivosApi('queue', params)
    if (seq !== requestSeq) return
    // A row a write is still taking off stays off; its counts stay as shown.
    const documents = data.documents.filter(
      (row) => !writes.isHidden(row.name, from),
    )
    rows.value = more ? [...rows.value, ...documents] : documents
    page.value = data.page
    hasMore.value = data.has_more
    if (writes.isFresh(from)) {
      counts.value = data.counts
      writes.release(from)
    } else if (!Object.keys(counts.value).length) counts.value = data.counts
  } catch (error) {
    listKey = ''
    if (seq === requestSeq && !quiet) listProblem.value = problem(error)
  } finally {
    if (seq === requestSeq) listLoading.value = false
  }
}
const debouncedSearch = useDebounceFn(() => {
  patch({ q: q.value || undefined })
  loadList()
}, 250)
watch(q, debouncedSearch)

let browseSeq = 0
let browseKey = ''
async function loadBrowse({ more = false, ifNew = false, quiet = false } = {}) {
  if (!company.value || !browsing.value) return
  if (quiet && browsePage.value > 1) return
  const state = browseState.value
  const params = {
    company: company.value,
    view: state.view,
    key: state.key || undefined,
    query: state.q,
    kind: state.kind || undefined,
    channel: state.channel || undefined,
    month: state.month || undefined,
    page: more ? browsePage.value + 1 : 1,
    page_size: 50,
    sort: state.sort,
  }
  const key = JSON.stringify(params)
  if (ifNew && key === browseKey) return
  browseKey = key
  const seq = ++browseSeq
  const from = fileWrites.readFrom()
  if (!quiet) {
    browseLoading.value = true
    browseProblem.value = null
  }
  try {
    const data = await archivosApi(`${BROWSE}.files`, params)
    if (seq !== browseSeq) return
    data.items = (data.items || []).filter(
      (item) => !fileWrites.isHidden(item.name, from),
    )
    if (fileWrites.isFresh(from)) fileWrites.release(from)
    if (more && browseData.value)
      data.items = [...(browseData.value.items || []), ...(data.items || [])]
    browseData.value = data
    browsePage.value = data.page || 1
  } catch (error) {
    browseKey = ''
    if (seq === browseSeq && !quiet) browseProblem.value = problem(error)
  } finally {
    if (seq === browseSeq) browseLoading.value = false
  }
}
// The boot's company, the record origin and start() name the same company within
// one tick: the tree and the summary load once per company; a write forces them.
const asked = { folders: '', summary: '' }
async function loadFolders({ force = false } = {}) {
  if (!company.value) return
  if (!force && asked.folders === company.value) return
  asked.folders = company.value
  try {
    const data = await archivosApi(`${BROWSE}.folders`, {
      company: company.value,
    })
    folders.value = data?.folders || []
  } catch {
    // The tree is a convenience: a refusal must not take down the page.
    folders.value = []
    asked.folders = ''
  }
}
async function loadSummary({ force = false } = {}) {
  if (!company.value) return
  if (!force && asked.summary === company.value) return
  asked.summary = company.value
  try {
    summary.value = await archivosApi(`${BROWSE}.summary`, {
      company: company.value,
    })
  } catch {
    summary.value = null
    asked.summary = ''
  }
}

// A key, not an array: opening a document changes the route, not the list.
watch(
  () =>
    JSON.stringify([
      view.value,
      browseState.value.key,
      browseState.value.q,
      browseState.value.kind,
      browseState.value.channel,
      browseState.value.month,
      browseState.value.sort,
      company.value,
    ]),
  () => {
    if (browsing.value) loadBrowse()
    else loadList()
  },
)
// The next document of the queue is read while the worker reads this one, so
// «Archivar» or «Vincular» opens it whole.
watch(
  () => {
    if (view.value !== 'por_clasificar' || !documentName.value) return ''
    const next = rows.value.find(
      (row) => row.name === nextAfter(rows.value, documentName.value),
    )
    return next && next.name !== documentName.value
      ? `${next.name}\n${next.media_type || ''}`
      : ''
  },
  (key) => {
    if (!key) return
    const [name, media] = key.split('\n')
    whenIdle(() => {
      readAhead('detail', name)
      if (media === 'application/xml') readAhead(CARD, name)
    })
  },
)
watch(company, () => {
  loadFolders()
  loadSummary()
})

async function loadTarget() {
  targetCtx.value = null
  targetProblem.value = null
  if (!target.value) return
  try {
    targetCtx.value = await archivosApi('target_context', {
      reference_doctype: target.value.doctype,
      reference_name: target.value.name,
    })
    if (!targetCtx.value.supported)
      targetProblem.value = {
        code: 'unsupported_target',
        message: __(
          'This kind of record does not take receipts from Archivos yet. You can still receive the file and link it to a supported record.',
        ),
        actions: [
          { label: __('Receive without a record'), kind: 'clear_target' },
        ],
      }
    else uploadOpen.value = !documentName.value
  } catch (error) {
    targetProblem.value = problem(error)
  }
}
watch(target, loadTarget)
function onTargetGuard(action) {
  if (action.kind === 'clear_target') clearTarget()
  else if (action.kind === 'retry') loadTarget()
}

function onReceived(detail, { pending = false } = {}) {
  if (pending) {
    // Another file was chosen while this one was sending: keep the intake open
    // on the list so it can be sent too.
    toast.success(__('File received. Send the next one when ready.'))
    refresh()
    return
  }
  closeUpload()
  toast.success(__('File received'))
  if (browsing.value) {
    patch({ file: detail.id || 'doc:' + detail.name })
    refresh()
    return
  }
  patch({
    company:
      detail.company && detail.company !== company.value
        ? detail.company
        : route.query.company,
    view: undefined,
    document: detail.name,
    compra: undefined,
  })
  loadList()
}
function onUpdated(detail) {
  const index = rows.value.findIndex((r) => r.name === detail.name)
  if (index >= 0) rows.value[index] = { ...rows.value[index], ...detail }
}
function afterPaint(run) {
  if (typeof requestAnimationFrame !== 'function') return setTimeout(run)
  requestAnimationFrame(() => setTimeout(run))
}
/** «Por clasificar» counts one less (or one more, with -1 → +1) while the write saves. */
function shiftCount(by) {
  counts.value = {
    ...counts.value,
    por_clasificar: Math.max(0, (counts.value.por_clasificar || 0) + by),
    archivo: Math.max(0, (counts.value.archivo || 0) - by),
  }
}
/** A row a refused write or an «Undo» brings back, where it was. */
function putBack(row, index) {
  writes.show(row.name)
  if (rows.value.some((r) => r.name === row.name)) return
  const next = [...rows.value]
  next.splice(Math.min(index, next.length), 0, row)
  rows.value = next
  shiftCount(+1)
}
function takeOff(name) {
  writes.hide(name)
  rows.value = rows.value.filter((r) => r.name !== name)
  shiftCount(-1)
}
/** At the tap: the row leaves, the next document opens and the toast offers «Deshacer»; a refusal puts the row back. */
function onDone(event) {
  lastDone.value = event
  // Record-origin work ends where it started, telling the caller what was done.
  if (
    returnTo.value &&
    event.outcome === 'linked' &&
    target.value &&
    event.doctype === target.value.doctype &&
    event.reference === target.value.name
  ) {
    const going = toast.success(
      __('Linked. Returning to {0}', [returnLabel.value || event.reference]),
    )
    // A page outside the SPA: it opens once the link is saved.
    event.write?.then(
      () =>
        window.location.assign(
          withDone(returnTo.value, event.doctype, event.reference),
        ),
      () => {
        if (going != null) toast.dismiss?.(going)
      },
    )
    return
  }
  const leaving = view.value === 'por_clasificar'
  const index = rows.value.findIndex((r) => r.name === event.name)
  const row = index >= 0 ? rows.value[index] : null
  const next = leaving ? nextAfter(rows.value, event.name) : ''
  if (leaving && row) takeOff(event.name)
  const said = toast.success(
    event.outcome === 'linked' ? __('Linked') : __('Filed without linking'),
    event.outcome === 'archived' && row
      ? {
          duration: 8000,
          action: {
            label: __('Undo'),
            onClick: () => undoArchive(row, index),
          },
        }
      : undefined,
  )
  // The toast and the row paint in this frame; the next document, which takes
  // a long frame to draw, opens in the one after it.
  afterPaint(() => {
    if (documentName.value === event.name)
      patch({ document: next || undefined })
  })
  event.write?.catch(() => {
    if (said != null) toast.dismiss?.(said)
    if (leaving && row) putBack(row, index)
  })
}
/** «Deshacer» of «Archivar»: the row and its document come back at the tap; the write queues behind the first. */
function undoArchive(row, index) {
  const name = row.name
  if (view.value === 'por_clasificar') putBack(row, index)
  patch({ document: name, compra: undefined })
  documentWrites
    .send(
      name,
      'set_status',
      (expected_modified) => ({ status: 'Review', expected_modified, fila: 0 }),
      { shown: row.modified, landed: (detail) => detail.status === 'Review' },
    )
    .then(
      (answer) => onUpdated(answer),
      (error) => {
        // The archive before it was refused: the document never left review.
        if (followsRefusal(error)) return
        if (view.value === 'por_clasificar') takeOff(name)
        toast.error(problem(error).message)
      },
    )
}

function docNames(items = []) {
  return items.filter(canManageItem).map((item) => item.name)
}
function refresh() {
  if (browsing.value) loadBrowse()
  else loadList()
}
// A new version or a promoted file re-reads the open file and the list.
const previewVersion = ref(0)
function afterWrite() {
  previewVersion.value++
  refresh()
}
// F2 opens the file and asks for its new name in one step.
const renameWanted = ref('')
function askRename(item) {
  renameWanted.value = item.id
  patch({ file: item.id })
}
watch(fileId, (id) => {
  if (renameWanted.value && renameWanted.value !== id) renameWanted.value = ''
})
function download(items = []) {
  for (const item of items)
    if (item.file_url) window.open(item.file_url, '_blank', 'noopener')
}

/** The list's own files by name (a selection, or the file open in the pane). */
function listed(names) {
  const items = browseData.value?.items || []
  return names
    .map((name) => items.find((item) => item.name === name))
    .filter(Boolean)
}
/** Moves `by` files between the live count and the trash's, kind by kind. */
function shiftSummary(items, by) {
  if (!summary.value) return
  const kinds = { ...(summary.value.kinds || {}) }
  for (const item of items)
    if (item.kind in kinds)
      kinds[item.kind] = Math.max(0, kinds[item.kind] - by)
  summary.value = {
    ...summary.value,
    kinds,
    total: Math.max(0, (summary.value.total || 0) - by * items.length),
    trash: Math.max(0, (summary.value.trash || 0) + by * items.length),
  }
}
/** Files leave the list on screen → a function that puts them back where they were. */
function leaveList(items) {
  const names = new Set(items.map((item) => item.name))
  const before = browseData.value?.items || []
  const places = before
    .map((item, index) => [item, index])
    .filter(([item]) => names.has(item.name))
  for (const name of names) fileWrites.hide(name)
  if (browseData.value)
    browseData.value = {
      ...browseData.value,
      items: before.filter((item) => !names.has(item.name)),
    }
  return () => {
    for (const name of names) fileWrites.show(name)
    if (!browseData.value) return
    const now = [...(browseData.value.items || [])]
    for (const [item, index] of places)
      if (!now.some((row) => row.name === item.name))
        now.splice(Math.min(index, now.length), 0, item)
    browseData.value = { ...browseData.value, items: now }
  }
}
/** Files take new values on screen → a function that puts the old ones back. */
function patchFiles(items, values) {
  const names = new Set(items.map((item) => item.name))
  const old = new Map(
    (browseData.value?.items || [])
      .filter((item) => names.has(item.name))
      .map((item) => [item.name, item]),
  )
  const swap = (pick) => {
    if (!browseData.value) return
    browseData.value = {
      ...browseData.value,
      items: (browseData.value.items || []).map((item) =>
        names.has(item.name) ? pick(item) : item,
      ),
    }
  }
  swap((item) => ({ ...item, ...values }))
  return () => swap((item) => old.get(item.name) || item)
}
/** A folder's count on screen goes up or down by `by`. */
function shiftFolder(name, by) {
  if (!name) return
  folders.value = folders.value.map((folder) =>
    folder.name === name
      ? { ...folder, count: Math.max(0, (folder.count || 0) + by) }
      : folder,
  )
}
/** One file write in the queue; a refusal runs `putBack` and says why. */
function fileWrite(
  names,
  method,
  args,
  { putBack, said = null, skip = null } = {},
) {
  return fileWrites
    .run(async () => {
      // an undo whose write was refused has nothing left to undo
      if (skip?.()) return null
      const answer = await archivosApi(`${MANAGE}.${method}`, args)
      for (const name of names) {
        fileWrites.leaves(name)
        // a rename queued after it reads the version this write left
        documentWrites.changed(name)
      }
      return answer
    })
    .catch((error) => {
      if (said != null) toast.dismiss?.(said)
      putBack?.()
      toast.error(problem(error).message)
      throw error
    })
}

const moveState = reactive({
  open: false,
  names: [],
  folderName: '',
  current: '',
  blocked: [],
  title: '',
})
function askMove(names) {
  if (!names.length) return
  Object.assign(moveState, {
    open: true,
    names,
    folderName: '',
    current: openFolder.value,
    blocked: [],
    title: __('Move to…'),
  })
}
function askMoveFolder(folder) {
  const inside = descendants(folder.name)
  Object.assign(moveState, {
    open: true,
    names: [],
    folderName: folder.name,
    current: folder.parent_folder || '',
    blocked: [folder.name, ...inside],
    title: __('Move folder'),
  })
}
/** Every folder below `name`, so a folder is never moved inside itself. */
function descendants(name) {
  return folders.value
    .filter((folder) =>
      folderLine(folders.value, folder.name).some((up) => up.name === name),
    )
    .map((folder) => folder.name)
}
function onMoveChosen(folder) {
  moveState.open = false
  const { folderName, names } = moveState
  whenFolder(folder || '', (into) =>
    folderName ? moveFolder(folderName, into) : moveFiles(names, into),
  )
}
function onMoveTo({ folder, names }) {
  whenFolder(folder || '', (into) => moveFiles(names, into))
}
/** «Mover»: the files go at the tap (out of an open folder they leave), with «Deshacer». */
function moveFiles(names, folder, { undo = false } = {}) {
  const items = listed(names)
  // where each file was, for «Deshacer»
  const from = names.map((name) => ({
    name,
    folder: items.find((item) => item.name === name)?.folder || '',
  }))
  const title = folders.value.find((f) => f.name === folder)?.title || null
  const leaves = view.value === 'carpeta' && openFolder.value !== folder
  const putList = leaves
    ? leaveList(items)
    : patchFiles(items, { folder: folder || null, folder_title: title })
  for (const { folder: was } of from) shiftFolder(was, -1)
  shiftFolder(folder, names.length)
  const putBack = () => {
    putList()
    for (const { folder: was } of from) shiftFolder(was, +1)
    shiftFolder(folder, -names.length)
  }
  browser.value?.clearSelection?.()
  const said = toast.success(
    __('Moved'),
    undo
      ? undefined
      : {
          duration: 8000,
          action: { label: __('Undo'), onClick: () => moveBack(from) },
        },
  )
  if (names.some((name) => 'doc:' + name === fileId.value)) previewSoon(names)
  fileWrite(
    names,
    'move_documents',
    { names, folder: folder || undefined },
    { putBack, said },
  ).catch(() => {})
}
/** «Deshacer» of «Mover»: each file goes back to the folder it came from. */
function moveBack(from) {
  const groups = new Map()
  for (const { name, folder } of from)
    groups.set(folder, [...(groups.get(folder) || []), name])
  for (const [folder, names] of groups) moveFiles(names, folder, { undo: true })
}
// The open file's pane reads again once its move or rename is saved.
function previewSoon(names) {
  fileWrites
    .run(async () => {})
    .then(() => {
      if (names.some((name) => 'doc:' + name === fileId.value))
        previewVersion.value++
    })
}
/** A folder moves in the tree at the tap; a refusal puts it back and says why. */
function moveFolder(name, parent) {
  const before = folders.value
  folders.value = before.map((folder) =>
    folder.name === name
      ? { ...folder, parent_folder: parent || null }
      : folder,
  )
  folderTask(
    'move_folder',
    { name, parent_folder: parent || undefined },
    () => {
      folders.value = before
    },
  )
}

const folderState = reactive({
  open: false,
  mode: 'create',
  folder: null,
  parent: '',
  error: '',
})
function openNewFolder(parent = '') {
  Object.assign(folderState, {
    open: true,
    mode: 'create',
    folder: null,
    parent: typeof parent === 'string' ? parent : '',
    error: '',
  })
}
function onFolderAction({ action, folder }) {
  if (action === 'rename' || action === 'visibility')
    Object.assign(folderState, {
      open: true,
      mode: action,
      folder,
      parent: '',
      error: '',
    })
  else if (action === 'move') askMoveFolder(folder)
  else if (action === 'trash' || action === 'restore') {
    const before = folders.value
    const trashed = action === 'trash' ? new Date().toISOString() : null
    folders.value = before.map((row) =>
      row.name === folder.name ? { ...row, trashed_on: trashed } : row,
    )
    // What the folder held changes the counts in ways only the server knows.
    folderTask(
      `${action}_folder`,
      { name: folder.name },
      () => {
        folders.value = before
      },
      { summary: true, said: toast.success(__('Done')) },
    )
  }
}
/** One folder write in the file queue; the tree is read again after it, and a refusal takes back `said`, runs `putBack` and says why. */
function folderTask(
  method,
  args,
  putBack,
  { summary: counts = false, said = null } = {},
) {
  return fileWrites
    .run(() => archivosApi(`${MANAGE}.${method}`, args))
    .then(
      (answer) => {
        loadFolders({ force: true })
        if (counts) loadSummary({ force: true })
        return answer
      },
      (error) => {
        if (said != null) toast.dismiss?.(said)
        putBack()
        toast.error(problem(error).message)
        return null
      },
    )
}
/** «Crear carpeta», a new name, who sees it: the tree shows it at the tap; a refusal opens the dialog again with the reason. */
function onFolderSubmit({ mode, title, visibility, roles }) {
  const parent = folderState.parent
  const folder = folderState.folder
  folderState.open = false
  const before = folders.value
  const reopen = (error) =>
    Object.assign(folderState, {
      open: true,
      mode,
      folder: { ...(folder || {}), title, visibility, roles },
      parent,
      error: problem(error).message,
    })
  let method, args
  let made = null
  if (mode === 'create') {
    const shown = `nueva:${Date.now()}`
    folders.value = [
      ...before,
      {
        name: shown,
        title,
        parent_folder: parent || null,
        visibility,
        count: 0,
      },
    ]
    let settle
    madeFolders.set(shown, new Promise((resolve) => (settle = resolve)))
    made = (answer) => {
      settle(answer?.name || '')
      if (!answer?.name) return
      folders.value = folders.value.map((row) =>
        row.name === shown ? { ...row, ...answer } : row,
      )
    }
    method = 'create_folder'
    args = {
      company: company.value,
      title,
      parent_folder: parent || undefined,
      visibility,
      roles,
    }
  } else {
    folders.value = before.map((row) =>
      row.name === folder.name
        ? mode === 'rename'
          ? { ...row, title }
          : { ...row, visibility, roles }
        : row,
    )
    method = mode === 'rename' ? 'rename_folder' : 'set_folder_visibility'
    args =
      mode === 'rename'
        ? { name: folder.name, title }
        : { name: folder.name, visibility, roles }
  }
  fileWrites
    .run(() => archivosApi(`${MANAGE}.${method}`, args))
    .then(
      (answer) => {
        made?.(answer)
        loadFolders({ force: true })
      },
      (error) => {
        made?.(null)
        folders.value = before
        reopen(error)
      },
    )
}

/** «Mandar a la papelera»: the files leave at the tap, with «Deshacer» instead of a question. */
function trashFiles(names) {
  const items = listed(names)
  if (!names.length) return
  const putList = leaveList(items)
  shiftSummary(items, 1)
  // «Deshacer» and a refused trash both put the files back, once between them.
  let back = false
  let refused = false
  const putBack = () => {
    if (back) return
    back = true
    putList()
    shiftSummary(items, -1)
  }
  browser.value?.clearSelection?.()
  if (names.some((name) => 'doc:' + name === fileId.value))
    patch({ file: undefined })
  const said = toast.success(__('Sent to the trash'), {
    duration: 8000,
    action: {
      label: __('Undo'),
      onClick: () => {
        putBack()
        fileWrite(
          names,
          'restore_documents',
          { names },
          { skip: () => refused },
        ).catch(() => {
          leaveList(items)
          shiftSummary(items, 1)
        })
      },
    },
  })
  fileWrite(
    names,
    'trash_documents',
    { names },
    {
      putBack: () => {
        refused = true
        putBack()
      },
      said,
    },
  ).catch(() => {})
}
/** «Restaurar»: out of the trash at the tap. */
function restoreFiles(names) {
  if (!names.length) return
  const items = listed(names)
  const inTrash = view.value === 'papelera'
  const putList = inTrash
    ? leaveList(items)
    : patchFiles(items, { trashed_on: null })
  shiftSummary(items, -1)
  const putBack = () => {
    putList()
    shiftSummary(items, 1)
  }
  browser.value?.clearSelection?.()
  if (!inTrash && names.some((name) => 'doc:' + name === fileId.value))
    previewSoon(names)
  const said = toast.success(__('Restored'))
  fileWrite(names, 'restore_documents', { names }, { putBack, said }).catch(
    () => {},
  )
}
/** The pane renamed or shared its file: the list shows it at once. */
function onFilePatched({ name, values }) {
  patchFiles(listed([name]), values)
}

// A recovered permission reopens the record origin and the list, not just the boot.
async function start({ refresh: again = false } = {}) {
  await loadArchivosBoot({ refresh: again })
  if (!boot.value?.enabled) return
  await loadTarget()
  loadFolders({ force: again })
  loadSummary({ force: again })
  if (browsing.value) loadBrowse({ ifNew: !again })
  else loadList({ ifNew: !again })
}
// A boot that failed for the network or the server (not for permissions) says
// so (or asks to sign in again); only a real refusal asks for access.
const bootTrouble = computed(() => {
  const trouble = boot.value?.failed ? boot.value.problem : null
  return trouble && trouble.code !== 'permission' ? trouble : null
})
function onPageGuard(action) {
  if (action.kind === 'retry') start({ refresh: true })
  if (action.kind === 'back') {
    if (returnTo.value) window.location.assign(returnTo.value)
    else router.back()
  }
}

onMounted(() => start())

// A file a teammate uploads, classifies, moves or trashes shows without a
// reload; a new one is marked for a moment. A list paged further by «more» is
// left as it is (the read is per page). The lists keep their rows while they
// read again, so only «Load more» spins.
const live = useLiveList(
  () =>
    boot.value?.enabled && company.value
      ? ['Doco Document', 'Doco Folder']
      : '',
  async () => {
    if (route.name !== 'Archivos') return
    loadFolders({ force: true })
    loadSummary({ force: true })
    if (browsing.value) {
      if (browsePage.value <= 1) await loadBrowse()
      return
    }
    if (page.value > 1) return
    const before = rows.value.map((row) => row.name)
    await loadList()
    live.mark(
      before,
      rows.value.map((row) => row.name),
    )
  },
)
</script>
