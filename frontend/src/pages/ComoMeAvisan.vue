<template>
  <!-- «Cómo me avisan» (doco entrega): this phone first (Muelle installed,
       notifications on, a test), then where a notice goes when it waits
       unread, the person's own pick when the owner lets people choose, and the
       latest notices with how each one reached them. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col"
    data-como-me-avisan
  >
    <AppBar
      v-if="isPhone"
      back
      :back-label="__('My profile', null, 'Avisos del equipo')"
      :title="__('How I get notified', null, 'Avisos del equipo')"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-2xl space-y-5 px-4 pb-28 pt-3 sm:px-6">
        <h1 v-if="!isPhone" class="text-2xl font-semibold text-ink-gray-9">
          {{ __('How I get notified', null, 'Avisos del equipo') }}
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
            :label="__('Retry', null, 'Avisos del equipo')"
            @click="load"
          />
        </p>
        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <EmptyState
          v-else-if="page && !page.disponible"
          state="empty"
          :title="
            __(
              'This business does not have team notices yet.',
              null,
              'Avisos del equipo',
            )
          "
        />
        <template v-else-if="page">
          <!-- This phone -->
          <ListGroup data-como-telefono>
            <div
              v-if="installed"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
              data-como-instalada
            >
              <span
                class="lucide-circle-check size-5 flex-none text-ink-green-7"
                aria-hidden="true"
              />
              <span class="text-base text-ink-gray-9">{{
                __(
                  'Muelle is installed on this phone',
                  null,
                  'Avisos del equipo',
                )
              }}</span>
            </div>
            <div
              v-else-if="installAvailable"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <span
                class="lucide-download size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Install Muelle on this phone', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Install', null, 'Avisos del equipo')"
                data-como-instalar
                @click="installApp"
              />
            </div>
            <ol
              v-else-if="apple"
              class="space-y-2 px-4 py-3 text-base text-ink-gray-9"
              data-como-iphone
            >
              <li class="flex items-center gap-3">
                <span
                  class="lucide-share size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{ __('1. In Safari, tap Share', null, 'Avisos del equipo') }}
              </li>
              <li class="flex items-center gap-3">
                <span
                  class="lucide-plus size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{ __('2. Add to Home Screen', null, 'Avisos del equipo') }}
              </li>
              <li class="flex items-center gap-3">
                <span
                  class="lucide-smartphone size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{
                  __(
                    '3. Open Muelle from its icon and come back here',
                    null,
                    'Avisos del equipo',
                  )
                }}
              </li>
              <li class="flex items-center gap-3" data-como-sin-compartir>
                <span
                  class="lucide-info size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{
                  __(
                    'On an iPhone, other apps cannot share to Muelle: add photos and files from inside it',
                    null,
                    'Recibido',
                  )
                }}
              </li>
            </ol>
            <div
              v-else
              class="flex min-h-14 items-center gap-3 px-4 py-2"
              data-como-menu
            >
              <span
                class="lucide-download size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __(
                  'Install Muelle from the browser menu: Install app or Add to Home screen',
                  null,
                  'Avisos del equipo',
                )
              }}</span>
            </div>

            <div v-if="page.hay?.Push !== false" class="px-4 py-2">
              <Switch
                :model-value="pushState === 'on'"
                :label="
                  __('Notifications on this phone', null, 'Avisos del equipo')
                "
                :disabled="pushBusy || !canPush || !page.canales.Push"
                data-como-push
                @update:model-value="togglePush"
              />
              <p
                v-if="pushProblem"
                class="pb-1 text-sm text-ink-gray-7"
                data-como-push-problema
              >
                {{ pushProblem }}
              </p>
            </div>

            <PruebaAviso
              v-if="test"
              :test="test"
              :can-lock="isPhone && pushState === 'on'"
              :offer="customersOffer(page)"
              @locked="tryNow(true)"
              @offer="takeOffer"
            />
          </ListGroup>

          <!-- When I don't see it -->
          <ListGroup data-como-canal>
            <div class="px-4 py-3">
              <p class="text-base text-ink-gray-9" data-como-linea>
                {{ channelLine }}
              </p>
              <ChipRow
                v-if="page.cada_quien_elige"
                :label="__('My channel', null, 'Avisos del equipo')"
                :options="
                  channelOptions({
                    base: __(
                      'The one the owner set',
                      null,
                      'Avisos del equipo',
                    ),
                    linked: page.ligado,
                    has: page.hay,
                  })
                "
                :selected="[page.canal_propio || '']"
                testid="como-mi-canal"
                @pick="(keys) => saveMine(keys[0])"
              />
              <p
                v-if="unlinked"
                class="flex flex-wrap items-center gap-x-2 pt-1 text-sm text-ink-gray-7"
                data-como-sin-ligar
              >
                {{
                  __(
                    '{0} is not linked to your user.',
                    [unlinked],
                    'Avisos del equipo',
                  )
                }}
                <button
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="askMuelle"
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
            </div>
          </ListGroup>

          <!-- A customer's message my phone did not show me: whether I get it by
               my channel, and in words what happens either way -->
          <ListGroup v-if="page.clientes?.encendido" data-como-clientes>
            <div class="px-4 py-2">
              <Switch
                :model-value="page.clientes.activo"
                :label="
                  __('Unseen customers’ messages', null, 'Avisos del equipo')
                "
                :disabled="customersBusy"
                data-como-clientes-activo
                @update:model-value="saveCustomers"
              />
              <p class="pb-1 text-sm text-ink-gray-7" data-como-clientes-linea>
                {{ customersSentence(page) }}
              </p>
            </div>
          </ListGroup>

          <!-- My WhatsApp: the team's notices there when I am not in Muelle -->
          <ListGroup
            v-if="page.canales.WhatsApp && page.whatsapp"
            data-como-whatsapp
          >
            <div
              v-if="page.whatsapp.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
              data-como-wa-pendiente
            >
              <span
                class="lucide-message-circle size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-40 flex-1 text-base text-ink-gray-9">{{
                linkQuestion(page.whatsapp.pendiente)
              }}</span>
              <div class="ml-auto flex flex-none gap-2">
                <Button
                  class="min-h-11"
                  variant="ghost"
                  :label="__('Not mine', null, 'Avisos del equipo')"
                  :loading="waBusy"
                  data-como-wa-no-ligar
                  @click="answerPending(false)"
                />
                <Button
                  class="min-h-11"
                  :label="__('Link', null, 'Avisos del equipo')"
                  :loading="waBusy"
                  data-como-wa-ligar
                  @click="answerPending(true)"
                />
              </div>
            </div>
            <div
              v-if="page.whatsapp.acepta"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-wa-acepta
            >
              <span
                class="lucide-circle-check size-5 flex-none text-ink-green-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Notices on my WhatsApp', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                variant="ghost"
                :label="__('Stop receiving them', null, 'Avisos del equipo')"
                :loading="waBusy"
                data-como-wa-dejar
                @click="stopWhatsApp"
              />
            </div>
            <div
              v-else-if="!page.whatsapp.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-wa-alta
            >
              <span
                class="lucide-message-circle size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Notices on my WhatsApp', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Receive them', null, 'Avisos del equipo')"
                :disabled="!page.whatsapp.numero"
                :loading="waBusy"
                data-como-wa-recibir
                @click="startWhatsApp"
              />
              <p
                v-if="!page.whatsapp.numero"
                class="w-full pb-1 text-sm text-ink-gray-7"
              >
                {{
                  __(
                    'This business has no WhatsApp number connected yet.',
                    null,
                    'Avisos del equipo',
                  )
                }}
              </p>
            </div>
          </ListGroup>

          <!-- My Telegram: the business's bot, my own chat with it. The link
               opens it with a one-time code; the account that opened it is
               linked only after my yes here. -->
          <ListGroup v-if="page.telegram" data-como-telegram>
            <div
              v-if="page.telegram.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
              data-como-tg-pendiente
            >
              <span
                class="lucide-send size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-40 flex-1 text-base text-ink-gray-9">{{
                telegramQuestion(page.telegram.pendiente)
              }}</span>
              <div class="ml-auto flex flex-none gap-2">
                <Button
                  class="min-h-11"
                  variant="ghost"
                  :label="__('Not mine', null, 'Avisos del equipo')"
                  :loading="tgBusy"
                  data-como-tg-no-ligar
                  @click="answerTelegram(false)"
                />
                <Button
                  class="min-h-11"
                  :label="__('Link', null, 'Avisos del equipo')"
                  :loading="tgBusy"
                  data-como-tg-ligar
                  @click="answerTelegram(true)"
                />
              </div>
            </div>
            <div
              v-if="page.telegram.ligado"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-tg-ligado
            >
              <span
                class="lucide-circle-check size-5 flex-none text-ink-green-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base text-ink-gray-9">{{
                  __('Notices on my Telegram', null, 'Avisos del equipo')
                }}</span>
                <span class="block text-sm text-ink-gray-6">{{
                  page.telegram.cuenta
                }}</span>
              </span>
              <Button
                class="min-h-11"
                variant="ghost"
                :label="
                  tgRemoving
                    ? __('Unlink', null, 'Avisos del equipo')
                    : __('Stop receiving them', null, 'Avisos del equipo')
                "
                :theme="tgRemoving ? 'red' : 'gray'"
                :loading="tgBusy"
                data-como-tg-quitar
                @click="unlinkTelegram"
              />
            </div>
            <div
              v-else-if="!page.telegram.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-tg-alta
            >
              <span
                class="lucide-send size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Notices on my Telegram', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Receive them', null, 'Avisos del equipo')"
                :disabled="!page.telegram.conectado"
                :loading="tgBusy"
                data-como-tg-recibir
                @click="startTelegram"
              />
              <p
                v-if="!page.telegram.conectado"
                class="w-full pb-1 text-sm text-ink-gray-7"
              >
                {{
                  __(
                    'Telegram is not connected to this business.',
                    null,
                    'Avisos del equipo',
                  )
                }}
              </p>
            </div>
          </ListGroup>

          <!-- My email: where the notices arrive, and whether a reply goes
               back into the room -->
          <ListGroup v-if="page.correo" data-como-correo>
            <div class="flex min-h-14 items-center gap-3 px-4 py-2">
              <span
                class="lucide-mail size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base text-ink-gray-9">{{
                  __('Notices by email', null, 'Avisos del equipo')
                }}</span>
                <span
                  class="block break-words text-sm text-ink-gray-6"
                  data-como-correo-linea
                  >{{ myMail(page.correo).line }}</span
                >
              </span>
              <StatusChip
                v-if="myMail(page.correo).answers"
                :label="__('You can reply', null, 'Avisos del equipo')"
                tone="success"
                data-como-correo-responde
              />
            </div>
          </ListGroup>

          <!-- The ntfy app: Muelle's server, my own topic. A phone opens it in
               the app (Android) or copies server and topic (iPhone); a
               computer shows a QR of this page for the phone. -->
          <ListGroup v-if="page.ntfy" data-como-ntfy>
            <div
              v-if="!ntfyMine"
              class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
              data-como-ntfy-alta
            >
              <span
                class="lucide-bell-ring size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                page.ntfy.activo
                  ? __('Notices in my ntfy app', null, 'Avisos del equipo')
                  : __('Notices in the ntfy app', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="
                  page.ntfy.activo
                    ? __('Show my link', null, 'Avisos del equipo')
                    : __('Set up', null, 'Avisos del equipo')
                "
                :disabled="!page.ntfy.listo"
                :loading="ntfyBusy"
                data-como-ntfy-activar
                @click="openNtfy('ntfy_activar')"
              />
              <p
                v-if="!page.ntfy.listo || page.ntfy.por_cambiar"
                class="w-full pb-1 text-sm text-ink-gray-7"
                data-como-ntfy-razon
              >
                {{
                  page.ntfy.listo
                    ? __(
                        'Your link changed: set it up again on your phone.',
                        null,
                        'Avisos del equipo',
                      )
                    : page.ntfy.razon
                }}
              </p>
            </div>
            <template v-else>
              <ol class="space-y-3 px-4 py-3" data-como-ntfy-pasos>
                <li class="flex flex-wrap items-center gap-2">
                  <span class="num w-5 flex-none text-ink-gray-7">1</span>
                  <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                    __('Install ntfy', null, 'Avisos del equipo')
                  }}</span>
                  <Button
                    v-for="store in ntfyStoreList"
                    :key="store"
                    class="min-h-11"
                    variant="outline"
                    :label="store === 'iphone' ? 'App Store' : 'Google Play'"
                    :href="page.ntfy.apps[store]"
                    target="_blank"
                    :data-como-ntfy-tienda="store"
                  />
                </li>
                <li
                  v-if="ntfyHow === 'abrir'"
                  class="flex flex-wrap items-center gap-2"
                >
                  <span class="num w-5 flex-none text-ink-gray-7">2</span>
                  <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                    __('Subscribe in the app', null, 'Avisos del equipo')
                  }}</span>
                  <Button
                    class="min-h-11"
                    :label="__('Open in ntfy', null, 'Avisos del equipo')"
                    :href="ntfyMine.enlace"
                    data-como-ntfy-abrir
                  />
                </li>
                <li v-else-if="ntfyHow === 'copiar'" class="space-y-2">
                  <div class="flex items-center gap-2">
                    <span class="num w-5 flex-none text-ink-gray-7">2</span>
                    <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                      __(
                        'In ntfy: tap +, turn on Use another server',
                        null,
                        'Avisos del equipo',
                      )
                    }}</span>
                  </div>
                  <div class="flex flex-wrap gap-2 pl-7">
                    <Button
                      class="min-h-11"
                      icon-left="lucide-copy"
                      :label="__('Copy server', null, 'Avisos del equipo')"
                      data-como-ntfy-servidor
                      @click="copy(ntfyMine.servidor)"
                    />
                    <Button
                      class="min-h-11"
                      icon-left="lucide-copy"
                      :label="__('Copy topic', null, 'Avisos del equipo')"
                      data-como-ntfy-tema
                      @click="copy(ntfyMine.tema)"
                    />
                  </div>
                </li>
                <li v-else class="flex flex-wrap items-center gap-3">
                  <span class="num w-5 flex-none text-ink-gray-7">2</span>
                  <img
                    v-if="ntfyMine.qr"
                    :src="ntfyMine.qr"
                    :alt="
                      __(
                        'Code to scan with your phone',
                        null,
                        'Avisos del equipo',
                      )
                    "
                    class="size-40 rounded-5 bg-white p-2"
                    data-como-ntfy-qr
                  />
                  <span class="min-w-40 flex-1 text-base text-ink-gray-9">{{
                    __(
                      'Scan it with your phone and finish there',
                      null,
                      'Avisos del equipo',
                    )
                  }}</span>
                </li>
                <li class="flex items-center gap-2">
                  <span class="num w-5 flex-none text-ink-gray-7">3</span>
                  <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                    __('Send me a test', null, 'Avisos del equipo')
                  }}</span>
                </li>
              </ol>
              <div
                class="flex flex-wrap items-center justify-end gap-2 px-4 pb-3"
              >
                <Button
                  class="min-h-11"
                  variant="ghost"
                  :label="__('Change link', null, 'Avisos del equipo')"
                  :loading="ntfyBusy"
                  data-como-ntfy-cambiar
                  @click="openNtfy('ntfy_cambiar')"
                />
                <Button
                  class="min-h-11"
                  variant="ghost"
                  :label="
                    ntfyRemoving
                      ? __('Remove', null, 'Avisos del equipo')
                      : __('Stop receiving them', null, 'Avisos del equipo')
                  "
                  :theme="ntfyRemoving ? 'red' : 'gray'"
                  :loading="ntfyBusy"
                  data-como-ntfy-quitar
                  @click="removeNtfy"
                />
              </div>
            </template>
          </ListGroup>

          <!-- What reached me lately -->
          <ListGroup
            v-if="page.recientes.length"
            tag="ul"
            :aria-label="__('Latest notices', null, 'Avisos del equipo')"
            data-como-recientes
          >
            <li
              v-for="(row, i) in page.recientes"
              :key="i"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-base text-ink-gray-9">{{
                  row.evento
                }}</span>
                <span class="block text-sm text-ink-gray-6">{{
                  stateLabel(row)
                }}</span>
              </span>
              <span class="num flex-none text-sm text-ink-gray-6">{{
                when(row.cuando)
              }}</span>
            </li>
          </ListGroup>
        </template>
      </div>
    </div>
    <BottomSheet
      v-if="waLink"
      v-model:open="waSheet"
      :title="
        waLink.canal === 'Telegram'
          ? __('Notices on my Telegram', null, 'Avisos del equipo')
          : __('Notices on my WhatsApp', null, 'Avisos del equipo')
      "
      @closed="waLink = null"
    >
      <div class="space-y-3 px-4 pb-4 text-center" :data-como-qr="waLink.canal">
        <img
          v-if="waLink.qr"
          :src="waLink.qr"
          :alt="__('Code to scan with your phone', null, 'Avisos del equipo')"
          class="mx-auto size-56 rounded-5 bg-white p-2"
        />
        <p class="text-base text-ink-gray-9">
          {{
            waLink.canal === 'Telegram'
              ? __(
                  'Scan it with your phone and tap Start in Telegram. It works for {0} minutes.',
                  [waLink.minutos],
                  'Avisos del equipo',
                )
              : __(
                  'Scan it with your phone and send the message as it comes. It works for {0} minutes.',
                  [waLink.minutos],
                  'Avisos del equipo',
                )
          }}
        </p>
      </div>
      <template #actions>
        <Button
          variant="solid"
          class="min-h-11 w-full"
          :label="
            waLink.canal === 'Telegram'
              ? __('Open Telegram here', null, 'Avisos del equipo')
              : __('Open WhatsApp here', null, 'Avisos del equipo')
          "
          :href="waLink.url"
        />
      </template>
    </BottomSheet>
    <Fab
      v-if="page?.disponible && (pushState === 'on' || page?.ntfy?.activo)"
      :label="
        busy
          ? __('Sending…', null, 'Avisos del equipo')
          : __('Send me a test', null, 'Avisos del equipo')
      "
      icon="lucide-bell-ring"
      dock="extended"
      data-como-probar
      @click="tryNow(false)"
    />
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Fab,
  ListGroup,
  StatusChip,
  Switch,
} from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import PruebaAviso from '@/components/avisos/PruebaAviso.vue'
import { openAssistant } from '@/components/assistant/useAssistant'
import { isMobile as isPhone } from '@/composables/breakpoint'
import {
  disablePush,
  enablePush,
  pushBusy,
  pushState,
  refreshPushState,
} from '@/composables/push'
import { usePruebaAviso } from '@/composables/pruebaAviso'
import {
  installApp,
  installAvailable,
  watchInstallPrompt,
} from '@/composables/shellInstall'
import { errorText } from '@/utils/errorText'
import {
  channelLabel,
  channelOptions,
  customersOffer,
  customersSentence,
  isAppleMobile,
  isStandalone,
  linkQuestion,
  myMail,
  ntfyStores,
  ntfyWay,
  originLabel,
  quietLabel,
  stateLabel,
  telegramQuestion,
  waitLabel,
} from '@/utils/avisosEquipo'

const API = 'doco.docoutils.entrega.api.'
const page = ref(null)
const problem = ref('')
const busy = ref(false)
const { test, send: sendTest } = usePruebaAviso()
const installed = ref(isStandalone())
const apple = isAppleMobile()
const waBusy = ref(false)
const customersBusy = ref(false)
const ntfyMine = ref(null)
const ntfyBusy = ref(false)
const ntfyRemoving = ref(false)
const waLink = ref(null)
const waSheet = ref(false)
const tgBusy = ref(false)
const tgRemoving = ref(false)
// After «Receive them» the page waits for the phone: the number its message
// came from (WhatsApp) or the account that opened the link (Telegram) asks
// for a yes here before it is linked.
const WAIT_EVERY_MS = 5000
let waWaitUntil = 0
let waTimer = null
let waWaitFor = 'whatsapp_pendiente'

const ntfyHow = computed(() => ntfyWay({ phone: isPhone.value, apple }))
const ntfyStoreList = computed(() =>
  ntfyStores({ phone: isPhone.value, apple }),
)

const canPush = computed(
  () => !['unsupported', 'unconfigured', 'denied'].includes(pushState.value),
)
const pushProblem = computed(() => {
  if (page.value?.hay?.Push === false) return ''
  if (page.value?.canales && !page.value.canales.Push)
    return __(
      'The business has phone notifications off.',
      null,
      'Avisos del equipo',
    )
  if (pushState.value === 'denied')
    return __(
      'This browser blocked notifications: allow them in the site settings, then come back.',
      null,
      'Avisos del equipo',
    )
  if (pushState.value === 'unsupported')
    return apple && !installed.value
      ? __(
          'On an iPhone, install Muelle first (above) and open it from its icon.',
          null,
          'Avisos del equipo',
        )
      : __('This browser cannot show notifications.', null, 'Avisos del equipo')
  if (pushState.value === 'unconfigured')
    return __(
      'Notifications are not ready on this business yet.',
      null,
      'Avisos del equipo',
    )
  return ''
})

// Where a notice goes when it waits unread: the channel that carries it in this
// business, which is another one when the person's is off or not there.
const nextChannel = computed(() => page.value?.siguiente || page.value?.canal)

const channelLine = computed(() => {
  const p = page.value
  if (!p) return ''
  if (nextChannel.value === 'None')
    return __(
      'When you do not see a notice, it waits for you in Muelle.',
      null,
      'Avisos del equipo',
    )
  return __(
    'Unread after {0}: {1} ({2}). Quiet hours: {3}.',
    [
      waitLabel(p.espera_minutos),
      channelLabel(nextChannel.value),
      originLabel(nextChannel.value === p.canal ? p.origen : 'negocio'),
      quietLabel(p.silencio),
    ],
    'Avisos del equipo',
  )
})

const unlinked = computed(() => {
  const p = page.value
  const next = nextChannel.value
  if (!p || next === 'None' || next === 'Email') return ''
  // my Telegram links right here, in its own block
  if (next === 'Telegram' && p.telegram) return ''
  return p.ligado?.[next] === false ? channelLabel(next) : ''
})

function when(value) {
  const at = new Date(String(value || '').replace(' ', 'T'))
  if (Number.isNaN(at.getTime())) return ''
  return at.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

async function load() {
  problem.value = ''
  try {
    page.value = await call(API + 'mi_pagina')
  } catch (error) {
    problem.value = errorText(
      error,
      __('This page could not open. Try again.', null, 'Avisos del equipo'),
    )
  }
}

onMounted(async () => {
  watchInstallPrompt()
  await load()
  if (page.value?.hay?.Push !== false) refreshPushState()
  document.addEventListener('visibilitychange', onVisible)
  // the QR on a computer opens this page on the phone with ?ntfy=1: show the steps there
  if (
    new URLSearchParams(window.location.search).get('ntfy') &&
    page.value?.ntfy?.activo
  )
    openNtfy('ntfy_activar')
})

onBeforeUnmount(() => {
  stopWaiting()
  document.removeEventListener('visibilitychange', onVisible)
})

async function togglePush(on) {
  if (on) await enablePush()
  else await disablePush()
  load()
}

async function saveMine(channel) {
  const before = page.value
  try {
    page.value = await call(API + 'guardar_mio', { canal: channel })
  } catch (error) {
    page.value = before
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  }
}

async function saveCustomers(on) {
  if (customersBusy.value) return
  customersBusy.value = true
  try {
    page.value = await call(API + 'guardar_clientes', { activo: on ? 1 : 0 })
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
    await load()
  } finally {
    customersBusy.value = false
  }
}

// Under a test this phone held: their number first, or just the switch.
async function takeOffer(kind) {
  if (kind === 'on') return saveCustomers(true)
  if (page.value?.clientes && !page.value.clientes.activo)
    await saveCustomers(true)
  return startWhatsApp()
}

// The verdict shows under this phone's switch; a toast only when nothing can say
// whether it arrived (the ntfy app) or it did not leave.
async function tryNow(locked) {
  if (busy.value) return
  busy.value = true
  try {
    const answer = await sendTest({ locked })
    if (!answer.ok)
      toast.error(
        answer.razon ||
          __('It could not be sent. Try again.', null, 'Avisos del equipo'),
      )
    else if (!answer.recibo)
      toast.success(
        __('Sent: it arrives in a few seconds.', null, 'Avisos del equipo'),
      )
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It could not be sent. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    busy.value = false
  }
}

// On the phone the link opens WhatsApp with the message written; on a
// computer the same link shows as a QR for the phone to scan.
async function startWhatsApp() {
  if (waBusy.value) return
  waBusy.value = true
  try {
    const link = await call(API + 'whatsapp_enlace', {
      via: isPhone.value ? 'Enlace' : 'QR',
    })
    waitForPhone(link.minutos, 'whatsapp_pendiente')
    if (isPhone.value) {
      window.location.href = link.url
    } else {
      waLink.value = { ...link, canal: 'WhatsApp' }
      waSheet.value = true
    }
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('The link could not be made. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    waBusy.value = false
  }
}

function waitForPhone(minutes, method) {
  stopWaiting()
  waWaitFor = method
  waWaitUntil = Date.now() + (Number(minutes) || 30) * 60000
  waTimer = setInterval(checkPhone, WAIT_EVERY_MS)
}

function stopWaiting() {
  if (waTimer) clearInterval(waTimer)
  waTimer = null
}

async function checkPhone() {
  if (Date.now() > waWaitUntil) return stopWaiting()
  if (document.visibilityState !== 'visible') return
  try {
    const pending = await call(API + waWaitFor)
    if (!pending) return
    stopWaiting()
    waSheet.value = false
    await load()
  } catch {
    stopWaiting()
  }
}

async function answerPending(yes) {
  const pending = page.value?.whatsapp?.pendiente
  if (waBusy.value || !pending) return
  waBusy.value = true
  try {
    page.value = await call(
      API + (yes ? 'whatsapp_ligar' : 'whatsapp_no_ligar'),
      {
        pid: pending.id,
      },
    )
    if (yes) toast.success(__('Number linked.', null, 'Avisos del equipo'))
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
    await load()
  } finally {
    waBusy.value = false
  }
}

function onVisible() {
  if (document.visibilityState === 'visible' && waTimer) checkPhone()
}

async function stopWhatsApp() {
  if (waBusy.value) return
  waBusy.value = true
  try {
    page.value = await call(API + 'whatsapp_dejar')
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    waBusy.value = false
  }
}

// Telegram: on the phone the link opens the bot; on a computer it shows as a
// QR. The account that opens it waits for my «Link» here.
async function startTelegram() {
  if (tgBusy.value) return
  tgBusy.value = true
  try {
    const link = await call(API + 'telegram_enlace', {
      via: isPhone.value ? 'Enlace' : 'QR',
    })
    waitForPhone(link.minutos, 'telegram_pendiente')
    if (isPhone.value) {
      window.location.href = link.url
    } else {
      waLink.value = { ...link, canal: 'Telegram' }
      waSheet.value = true
    }
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('The link could not be made. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    tgBusy.value = false
  }
}

async function answerTelegram(yes) {
  const pending = page.value?.telegram?.pendiente
  if (tgBusy.value || !pending) return
  tgBusy.value = true
  try {
    page.value = await call(
      API + (yes ? 'telegram_ligar' : 'telegram_no_ligar'),
      { pid: pending.id },
    )
    if (yes) toast.success(__('Telegram linked.', null, 'Avisos del equipo'))
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
    await load()
  } finally {
    tgBusy.value = false
  }
}

// Two taps in place: «Stop receiving them», then «Unlink».
async function unlinkTelegram() {
  if (!tgRemoving.value) {
    tgRemoving.value = true
    return
  }
  tgBusy.value = true
  try {
    page.value = await call(API + 'telegram_quitar')
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    tgBusy.value = false
    tgRemoving.value = false
  }
}

// «Set up», «Show my link» and «Change link»: the topic comes only from
// these calls, in my own session, and stays on this page.
async function openNtfy(method) {
  if (ntfyBusy.value) return
  ntfyBusy.value = true
  try {
    const mine = await call(API + method)
    ntfyMine.value = mine?.activo ? mine : null
    await load()
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It could not be set up. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    ntfyBusy.value = false
  }
}

// Two taps in place: «Stop receiving them», then «Remove».
async function removeNtfy() {
  if (!ntfyRemoving.value) {
    ntfyRemoving.value = true
    return
  }
  ntfyBusy.value = true
  try {
    page.value = await call(API + 'ntfy_quitar')
    ntfyMine.value = null
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    ntfyBusy.value = false
    ntfyRemoving.value = false
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(__('Copied', null, 'Avisos del equipo'))
  } catch {
    toast.error(__('It could not be copied.', null, 'Avisos del equipo'))
  }
}

function askMuelle() {
  openAssistant({
    text: __(
      'I want to link my {0} to get the team notices',
      [unlinked.value],
      'Avisos del equipo',
    ),
  })
}
</script>
