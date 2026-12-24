<!--
  SocialComposer — the create/edit post dialog (W6 B0 extract from SocialCalendar.vue;
  W6 B3 upgrades). Owns the form, per-channel captions, first-comment, live FB preview,
  publish-outcome surfacing and the save/schedule/publish/approve/reject/cancel/regenerate
  actions. Three composer/ sub-components carry the heavier pieces: MediaEditor (photo
  tiles + reorder + upload + alt text), VariantsPanel (manager AI caption variants) and
  SuggestTimeButton (best-time picker). The page opens it imperatively via the exposed
  openNew(day) / openEdit(post); it emits `reload` when a mutation should refresh the
  calendar, and `decided` with the post's fields when «Aprobar» or «Rechazar» paints
  it in place. Read-layer data (shops, channels) comes in as props.
-->
<template>
  <!-- frappe-ui carries overlay/Esc/focus/scroll-lock; the markup inside is ours.
       Phone gets a BottomSheet (drag handle, swipe-down dismiss), desk a Dialog. -->
  <component
    :is="isMobile ? BottomSheet : Dialog"
    v-model:open="showComposer"
    v-bind="isMobile ? {} : { bare: true, size: 'xl' }"
  >
    <div
      :class="
        isMobile
          ? 'flex h-full min-h-0 flex-col bg-surface-base'
          : 'overflow-hidden rounded-7 bg-surface-base'
      "
    >
      <div
        class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
      >
        <span class="text-[0.875rem] font-bold text-ink-gray-9">{{
          form.name ? __('Editar publicación') : __('Nueva publicación')
        }}</span>
        <span
          v-if="form.status"
          class="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold"
          :class="chip(form.status)"
          >{{ STATUS_LABEL[form.status] || form.status }}</span
        >
        <button
          class="ml-auto px-1 text-ink-gray-5 hover:text-ink-gray-8"
          :aria-label="__('Cerrar')"
          @click="showComposer = false"
        >
          ✕
        </button>
      </div>

      <!-- why «Aprobar» or «Rechazar» did not go through: at the top, where the reopened sheet starts -->
      <p
        v-if="refusal"
        role="alert"
        class="px-4 pt-3 text-sm text-ink-red-7"
        data-composer-motivo
      >
        {{ refusal }}
      </p>

      <!-- publish outcome: live FB/IG post link(s) · scheduled-in-Meta badge · failure reason -->
      <div
        v-if="liveLinks.length || scheduledMeta.length || failedChannels.length"
        class="flex flex-col gap-1.5 border-b border-outline-gray-1 bg-surface-gray-1 px-4 py-2.5"
      >
        <a
          v-for="c in liveLinks"
          :key="'live-' + c.channel"
          :href="c.permalink"
          target="_blank"
          rel="noopener"
          class="flex items-center gap-2 rounded-5 bg-surface-green-2 px-2.5 py-1.5 text-[0.75rem] font-semibold text-ink-green-8 hover:brightness-95"
        >
          <span>{{ channelEmoji(c.channel) }}</span>
          <span>{{ __('Publicado') }} · {{ c.channel }}</span>
          <span class="ml-auto underline">{{ chLabel(c.channel) }} ↗</span>
        </a>
        <div
          v-for="c in scheduledMeta"
          :key="'sch-' + c.channel"
          class="flex items-center gap-2 rounded-5 bg-surface-blue-2 px-2.5 py-1.5 text-[0.75rem] font-semibold text-ink-blue-9"
        >
          <span>{{ channelEmoji(c.channel) }}</span>
          <span>{{ __('Programado en Meta') }} · {{ c.channel }}</span>
          <span class="ml-auto text-[0.6875rem] font-normal text-ink-gray-6">{{
            __('el enlace aparece al publicarse')
          }}</span>
        </div>
        <div
          v-for="c in failedChannels"
          :key="'fail-' + c.channel"
          class="rounded-5 bg-surface-red-1 px-2.5 py-1.5 text-[0.71875rem] text-ink-red-8"
        >
          <span class="font-semibold"
            >{{ c.channel }} · {{ __('Falló') }}:</span
          >
          {{ c.error }}
        </div>
      </div>

      <!-- sheet: body flexes inside the 70vh region so header/footer stay reachable -->
      <div
        class="overflow-y-auto p-4"
        :class="isMobile ? 'min-h-0 flex-1' : 'max-h-[68vh]'"
      >
        <!-- the one next step of a saved post (post diario: fotos → texto → aprobar / a mano) -->
        <p
          v-if="step && step.key !== 'hecho'"
          class="mb-3 flex items-start gap-2 rounded-6 px-3 py-2 text-[0.78125rem]"
          :class="
            step.key === 'texto'
              ? 'bg-surface-red-1 text-ink-red-7'
              : 'bg-surface-amber-1 text-ink-amber-9 dark:bg-amber-300/10 dark:text-amber-200'
          "
          role="status"
          data-testid="next-step"
        >
          <span class="font-semibold">{{ __('Siguiente:') }}</span>
          <span>{{ step.text }}</span>
        </p>
        <p
          v-if="isPending && !form.manual_publish"
          class="-mt-2 mb-3 text-[0.6875rem] text-ink-gray-5"
        >
          {{
            __(
              'Si nadie la aprueba antes de la hora programada, se cancela sola.',
            )
          }}
        </p>
        <ReviewPanel
          v-if="form.name"
          :post-name="form.name"
          :shop="form.shop"
          :review="form.review"
          :editable="canCancel"
          @changed="refreshPost"
        />
        <!-- what goes out, big enough to judge: the picture and the reel, before the form -->
        <div
          v-if="form.name && heroMedia.length"
          class="mb-4 flex gap-2 overflow-x-auto"
          data-testid="post-hero"
        >
          <template v-for="m in heroMedia" :key="m.media_file">
            <video
              v-if="m.media_type === 'Video'"
              :src="m.media_file"
              class="max-h-72 flex-none rounded-7 bg-surface-gray-2"
              controls
              playsinline
              preload="metadata"
            />
            <img
              v-else
              :src="m.media_file"
              :alt="m.alt_text || ''"
              class="max-h-72 flex-none rounded-7 bg-surface-gray-2 object-contain"
            />
          </template>
        </div>

        <label
          class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
          >{{ __('Título') }}</label
        >
        <input
          v-model="form.title"
          type="text"
          :disabled="!canCancel"
          class="fld mb-3 w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.8125rem] disabled:opacity-60"
          :placeholder="__('Interno')"
        />

        <label
          class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
          >{{ __('Sucursal') }}</label
        >
        <select
          v-if="isManager"
          v-model="form.shop"
          :disabled="!!form.name"
          class="fld mb-3 w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.8125rem] disabled:opacity-60"
        >
          <option v-for="s in shopOptions" :key="s.name" :value="s.name">
            {{ s.shop_name }}
          </option>
        </select>
        <div
          v-else
          class="mb-3 rounded-5 bg-surface-gray-1 px-2 py-1.5 text-[0.78125rem] text-ink-gray-7"
        >
          {{ shopLabel(form.shop) || '—' }}
        </div>

        <label
          class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
          >{{ __('Canales') }}</label
        >
        <div class="mb-1.5 flex flex-wrap gap-1.5">
          <button
            v-for="c in channels"
            :key="c"
            type="button"
            :disabled="!canCancel"
            class="rounded-5 border px-2.5 py-1 text-[0.75rem] font-medium disabled:opacity-60"
            :class="
              form.channels.includes(c)
                ? 'border-green-500 dark:border-green-400 bg-surface-green-2 text-ink-green-8'
                : 'border-outline-gray-2 text-ink-gray-6'
            "
            @click="toggleChannel(c)"
          >
            {{ c }}
          </button>
        </div>
        <!-- IG publishing rides Meta's App Review; those channels Skip harmlessly until it clears -->
        <p
          v-if="hasIg"
          class="mb-3 flex items-start gap-1.5 rounded-5 bg-surface-amber-1 px-2 py-1.5 text-[0.65625rem] text-ink-amber-9 dark:bg-amber-300/10 dark:text-amber-200"
        >
          <span class="flex-none">ℹ️</span>
          <span>{{
            __(
              'Instagram se activa tras la aprobación de Meta; por ahora esos canales se omiten sin afectar la publicación.',
            )
          }}</span>
        </p>

        <TallerPhotosPanel
          v-if="showTallerPhotos"
          :post-name="form.name"
          :has-photos="Boolean(form.taller_photos)"
          @changed="refreshPost"
        />

        <label
          class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
          >{{ __('Texto por canal') }}</label
        >
        <div
          v-if="!form.channels.length"
          class="mb-3 text-[0.6875rem] text-ink-gray-4"
        >
          {{ __('Selecciona un canal arriba.') }}
        </div>
        <div v-for="c in form.channels" :key="c" class="mb-2">
          <span class="text-[0.625rem] font-mono text-ink-gray-5">{{ c }}</span>
          <textarea
            v-model="form.captions[c]"
            :rows="form.name ? 5 : 3"
            :disabled="!canCancel"
            class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.8125rem] disabled:opacity-60"
            :placeholder="__('Caption…')"
          />
          <p
            v-if="c === 'IG Story'"
            class="mt-0.5 text-[0.625rem] text-ink-gray-4"
          >
            {{
              __('IG Story: sin caption ni enlace (el enlace va en la bio).')
            }}
          </p>
          <p
            v-else-if="c === 'IG Reel'"
            class="mt-0.5 text-[0.625rem] text-ink-gray-4"
          >
            {{ __('IG Reel: requiere video.') }}
          </p>
        </div>

        <!-- Variantes IA (managers) — AI caption options at a chosen tone + length -->
        <VariantsPanel
          v-if="isManager"
          :post-name="form.name"
          class="mb-3"
          @applied="applyVariant"
        />

        <div
          v-if="form.selected_products?.length"
          class="mb-3 rounded-5 bg-surface-gray-1 p-2 text-[0.6875rem] text-ink-gray-7"
        >
          <div class="mb-1 font-semibold">
            {{ __('Productos seleccionados') }}
          </div>
          <div v-for="product in form.selected_products" :key="product.item">
            {{ product.item_name }}
          </div>
        </div>

        <!-- S8 media — photo tiles (add/remove/reorder) + per-photo alt text -->
        <MediaEditor v-model:media="form.media" :can-cancel="canCancel" />
        <MusicPanel
          v-if="form.name && canCancel && hasPicture"
          :post-name="form.name"
          :shop="form.shop"
          :track-name="form.music_track_name || ''"
          :reel="hasReel(form.media)"
          :manual="Boolean(form.manual_publish)"
          @changed="refreshPost"
          @manual="setManual"
        />
        <ManualPublishPanel
          v-if="form.name && form.manual_publish && canCancel"
          :post-name="form.name"
          :media="form.media"
          :caption="mainCaption"
          @changed="refreshPost"
          @manual="setManual"
        />
        <p
          v-if="form.source === 'AI Auto' && !form.media.length"
          class="mb-3 rounded-5 bg-surface-amber-1 px-2 py-1.5 text-[0.6875rem] text-ink-amber-9"
        >
          {{
            __(
              'Este borrador no tiene fotos verificables del catálogo. Agrega una imagen del producto y confirma modelo y color antes de aprobar.',
            )
          }}
        </p>

        <!-- owner feedback → AI rewrites the caption (same items/voice/facts) -->
        <div
          v-if="
            form.name && canCancel && !form.taller_photos && !form.daily_key
          "
          class="mb-3 rounded-5 border border-outline-gray-2 bg-surface-gray-1 p-2"
        >
          <label
            class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
            >{{ __('Feedback para la IA') }}</label
          >
          <div class="flex items-start gap-2">
            <textarea
              v-model="aiFeedback"
              rows="2"
              class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem]"
              :placeholder="
                __(
                  'Ej: más corto, enfocado en baterías para iPhone, sin emojis…',
                )
              "
            />
            <button
              class="shrink-0 rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
              :disabled="busy || !aiFeedback.trim()"
              @click="regeneratePost"
            >
              {{ busy ? __('…') : __('↻ Regenerar') }}
            </button>
          </div>
          <p class="mt-1 text-[0.65625rem] text-ink-gray-4">
            {{
              __(
                'Reescribe el texto con tus indicaciones y re-adjunta fotos de los artículos si ya tienen.',
              )
            }}
          </p>
        </div>

        <div class="mb-3 grid grid-cols-2 gap-3">
          <div>
            <div class="mb-1 flex items-center justify-between gap-2">
              <label class="text-[0.6875rem] font-semibold text-ink-gray-6">{{
                __('Programar')
              }}</label>
              <SuggestTimeButton :shop="form.shop" @pick="pickSuggestedTime" />
            </div>
            <input
              v-model="form.scheduled_time"
              type="datetime-local"
              :disabled="!canCancel"
              class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem] disabled:opacity-60"
            />
          </div>
          <div>
            <label
              class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
              >{{ __('CTA') }}</label
            >
            <select
              v-model="form.cta_type"
              :disabled="!canCancel"
              class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem] disabled:opacity-60"
            >
              <option value="WhatsApp">WhatsApp</option>
              <option value="Webshop">Webshop</option>
              <option value="None">{{ __('Ninguno') }}</option>
            </select>
          </div>
        </div>
        <input
          v-if="form.cta_type !== 'None'"
          v-model="form.cta_link"
          type="text"
          :disabled="!canCancel"
          class="fld mb-2 w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem] disabled:opacity-60"
          :placeholder="__('Enlace CTA (wa.me / storefront)')"
        />
        <p class="mb-3 text-[0.6875rem] text-ink-gray-4">
          {{
            __(
              'FB con fotos: el enlace se publica como primer comentario (no hay botón en posts con foto). FB sin foto: tarjeta de enlace. IG = aviso; enlace por bio.',
            )
          }}
        </p>

        <!-- primer comentario: hashtags/enlaces sin ensuciar el texto principal; se publica tras publicar -->
        <label
          class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
          >{{ __('Primer comentario') }}</label
        >
        <textarea
          v-model="form.first_comment"
          rows="2"
          data-testid="first-comment-input"
          :disabled="!canCancel"
          class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem] disabled:opacity-60"
          :placeholder="
            __(
              'Hashtags y enlaces van aquí — se publica como primer comentario, sin ensuciar el texto principal.',
            )
          "
        />
        <p class="text-[0.65625rem] text-ink-gray-4">
          {{ __('Se publica automáticamente después de publicar (FB e IG).') }}
        </p>

        <!-- live preview — how the post will look on Facebook -->
        <div
          v-if="!fromTikTok"
          class="mt-4 border-t border-outline-gray-1 pt-3"
          data-testid="fb-preview"
        >
          <div class="mb-2 text-[0.6875rem] font-semibold text-ink-gray-6">
            {{ __('Vista previa (Facebook)') }}
          </div>
          <FbPostCard
            :page-name="previewPost.pageName"
            :message="previewPost.message"
            :images="previewPost.images"
            :time-label="previewPost.timeLabel"
            :cta="previewPost.cta"
            :permalink="previewPost.permalink"
            show-actions
          />
          <p
            v-if="!previewPost.message && !previewPost.images.length"
            class="mt-1.5 text-[0.6875rem] text-ink-gray-4"
          >
            {{ __('Escribe el texto del canal FB para ver la vista previa.') }}
          </p>
        </div>
      </div>
      <div
        v-if="form.name && !canCancel"
        class="border-t border-outline-gray-1 px-4 pt-2 text-[0.6875rem] text-ink-gray-5"
      >
        {{
          fromTikTok
            ? __('Publicación traída de TikTok — solo lectura.')
            : __(
                'Publicación en vivo o cancelada — solo lectura. Despublica desde la cola si hace falta.',
              )
        }}
      </div>
      <!-- evergreen / reuse — the only UI path into the rotation pool for an existing post; both calls are manager+branch-gated server-side -->
      <div
        v-if="showEvergreen"
        class="flex flex-wrap items-center gap-2 border-t border-outline-gray-1 px-4 py-2.5"
      >
        <span class="text-[0.6875rem] font-semibold text-ink-gray-6"
          >♻ {{ __('Evergreen') }}</span
        >
        <button
          type="button"
          class="rounded-5 border px-2.5 py-1 text-[0.71875rem] font-medium disabled:opacity-50"
          :class="
            form.evergreen
              ? 'border-green-500 dark:border-green-400 bg-surface-green-2 text-ink-green-8'
              : 'border-outline-gray-2 text-ink-gray-6'
          "
          :disabled="busy"
          @click="toggleEvergreen"
        >
          {{
            form.evergreen
              ? __('En biblioteca — quitar')
              : __('Añadir a biblioteca')
          }}
        </button>
        <button
          v-if="isLive"
          type="button"
          data-testid="reuse-now"
          class="rounded-5 border border-outline-gray-2 px-2.5 py-1 text-[0.71875rem] font-semibold text-ink-gray-7 disabled:opacity-50"
          :disabled="busy"
          @click="reuseNow"
        >
          {{ busy ? __('…') : '↺ ' + __('Reutilizar como borrador') }}
        </button>
        <span class="basis-full text-[0.65625rem] text-ink-gray-4">{{
          __(
            'Reutilizar crea un borrador nuevo (texto regenerado, fotos reutilizadas) que apruebas y reprogramas — nunca repite el post tal cual.',
          )
        }}</span>
      </div>
      <div
        class="flex flex-wrap items-center justify-end gap-2 border-t border-outline-gray-1 px-4 py-3"
      >
        <button
          v-if="form.name && canCancel"
          class="mr-auto rounded-6 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-red-8 hover:bg-surface-red-1"
          :disabled="busy"
          @click="cancelPost"
        >
          {{ __('Cancelar publicación') }}
        </button>
        <button
          v-if="isPending && canApprove && !form.manual_publish"
          class="press min-h-10 rounded-6 bg-surface-gray-10 px-3 text-[0.78125rem] font-semibold text-ink-base"
          :disabled="busy"
          data-composer-aprobar
          @click="approvePost"
        >
          {{ __('Aprobar') }}
        </button>
        <button
          v-if="isPending && canApprove"
          class="press min-h-10 rounded-6 border border-outline-gray-2 px-3 text-[0.78125rem] font-semibold text-ink-red-7"
          :disabled="busy"
          data-composer-rechazar
          @click="rejectPost"
        >
          {{ __('Rechazar') }}
        </button>
        <!-- a locked post gets no dead disabled trio — just a way out -->
        <button
          v-if="!canCancel"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7"
          @click="showComposer = false"
        >
          {{ __('Cerrar') }}
        </button>
        <template v-else-if="reviewerOnly">
          <!-- a reviewer of a post that needs a manager: save and leave it for approval -->
          <button
            class="press min-h-10 rounded-6 border border-outline-gray-2 px-3 text-[0.78125rem] font-semibold text-ink-gray-7 disabled:opacity-50"
            :disabled="busy"
            @click="save(keepStatus)"
          >
            {{ __('Guardar') }}
          </button>
          <button
            v-if="!form.manual_publish"
            class="press min-h-10 rounded-6 bg-surface-gray-10 px-3 text-[0.78125rem] font-semibold text-ink-base disabled:opacity-50"
            :disabled="busy || !hasPicture"
            data-testid="send-for-approval"
            @click="save('Pending Approval')"
          >
            {{ __('Guardar y enviar a aprobar') }}
          </button>
        </template>
        <template v-else>
          <button
            class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
            :disabled="busy"
            @click="save(keepStatus)"
          >
            {{
              keepStatus === 'Pending Approval'
                ? __('Guardar')
                : __('Guardar borrador')
            }}
          </button>
          <button
            v-if="!form.manual_publish"
            class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
            :disabled="busy"
            @click="save('Scheduled')"
          >
            {{ __('Programar') }}
          </button>
          <button
            v-if="!form.manual_publish && canApprove"
            class="rounded-6 px-3 py-1.5 text-[0.75rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
            :disabled="busy"
            @click="publishNow"
          >
            {{ busy ? __('…') : __('Publicar ahora') }}
          </button>
        </template>
      </div>
    </div>
  </component>
</template>

<script setup>
import { ref, computed } from 'vue'
import { BottomSheet, Dialog, call as frappeCall, toast } from 'frappe-ui'
import { inputDialog } from '@/utils/dialogs'
import { isMobile } from '@/composables/breakpoint'
import FbPostCard from '@/components/doco/social/FbPostCard.vue'
import VariantsPanel from '@/components/doco/social/composer/VariantsPanel.vue'
import SuggestTimeButton from '@/components/doco/social/composer/SuggestTimeButton.vue'
import MediaEditor from '@/components/doco/social/composer/MediaEditor.vue'
import ReviewPanel from '@/components/doco/social/composer/ReviewPanel.vue'
import TallerPhotosPanel from '@/components/doco/social/composer/TallerPhotosPanel.vue'
import MusicPanel from '@/components/doco/social/composer/MusicPanel.vue'
import ManualPublishPanel from '@/components/doco/social/composer/ManualPublishPanel.vue'
import { hasReel, nextStep } from '@/composables/socialDaily'
import {
  chip,
  chLabel,
  channelEmoji,
  toDtLocal,
  blankForm,
  mapComposerMedia,
  buildPayload,
  STATUS_LABEL,
} from '@/composables/socialCalendar'
import { tenantLocale } from '@/utils/tenantFormat'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import { afterUndo, answerLost, callKept, tapToast } from '@/utils/undoWindow'

const props = defineProps({
  shop: { type: String, default: '' },
  shopOptions: { type: Array, default: () => [] },
  isManager: { type: Boolean, default: false },
  channels: { type: Array, default: () => [] },
})
const emit = defineEmits(['reload', 'decided'])

const shopLabel = (name) =>
  props.shopOptions.find((s) => s.name === name)?.shop_name || name

const showComposer = ref(false)
const busy = ref(false)
const aiFeedback = ref('')
const form = ref(blankForm())
// live FB preview for the composer (FbPostCard) — bound to the FB caption + CTA + schedule
const previewPost = computed(() => {
  const caps = form.value.captions || {}
  const msg =
    caps['FB Feed'] ||
    caps['FB Reel'] ||
    Object.values(caps).find(Boolean) ||
    ''
  const hasImages = (form.value.media || []).some(
    (m) => (m.media_type || 'Image') === 'Image',
  )
  // photo posts get NO card/button on FB (the link rides the first comment) —
  // don't preview one that won't exist
  const cta =
    form.value.cta_type && form.value.cta_type !== 'None' && !hasImages
      ? {
          label: form.value.cta_link || '',
          button:
            form.value.cta_type === 'WhatsApp' ? 'WhatsApp' : __('Ver más'),
        }
      : null
  let timeLabel = __('Borrador')
  if (form.value.status === 'Published') {
    timeLabel = __('Publicado')
  } else if (form.value.scheduled_time) {
    try {
      timeLabel =
        __('Programado') +
        ' · ' +
        new Date(form.value.scheduled_time).toLocaleString(tenantLocale(), {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
    } catch {
      timeLabel = String(form.value.scheduled_time)
    }
  }
  return {
    pageName: shopLabel(form.value.shop) || __('Tu página'),
    message: msg,
    images: (form.value.media || [])
      .filter((m) => (m.media_type || 'Image') === 'Image')
      .map((m) => m.media_file),
    timeLabel,
    cta,
    // published → the preview card itself becomes a clickable link to the live post
    permalink: primaryPermalink.value,
  }
})
const canCancel = computed(
  () =>
    !['Published', 'Partially Published', 'Cancelado'].includes(
      form.value.status,
    ),
)
const isPending = computed(
  () => !!form.value.name && form.value.status === 'Pending Approval',
)
// A post the TikTok sync brought: it has no Facebook form to preview.
const fromTikTok = computed(() => form.value.source === 'TikTok')
const isLive = computed(() =>
  ['Published', 'Partially Published'].includes(form.value.status),
)
// Post diario: who may approve (the server's answer), the post's next step, its picture.
const canApprove = computed(() =>
  form.value.name ? Boolean(form.value.can_approve) : props.isManager,
)
const hasPicture = computed(() =>
  (form.value.media || []).some((m) => (m.media_type || 'Image') === 'Image'),
)
const step = computed(() =>
  nextStep(form.value, {
    canApprove: canApprove.value,
    issues: form.value.caption_issues || [],
  }),
)
// «Guardar» keeps a post that waits for approval waiting; anything else stays a draft.
const keepStatus = computed(() =>
  form.value.status === 'Pending Approval' ? 'Pending Approval' : 'Draft',
)
// A post the system or the assistant drafted needs a manager's «Aprobar»: someone who
// cannot approve saves it and sends it for approval instead of scheduling it.
const reviewerOnly = computed(
  () =>
    Boolean(form.value.name) &&
    !canApprove.value &&
    (form.value.source === 'AI Auto' || Boolean(form.value.daily_key)),
)
const showTallerPhotos = computed(
  () =>
    Boolean(form.value.name) &&
    canCancel.value &&
    (Boolean(form.value.daily_key) ||
      Boolean(form.value.taller_photos) ||
      !hasPicture.value),
)
const heroMedia = computed(() =>
  (form.value.media || []).filter((m) => m.media_file).slice(0, 3),
)
const mainCaption = computed(() => {
  const caps = form.value.captions || {}
  return (
    caps['FB Feed'] ||
    caps['IG Feed'] ||
    Object.values(caps).find(Boolean) ||
    ''
  )
})
async function refreshPost() {
  if (!form.value.name) return
  await openEdit({ name: form.value.name })
  emit('reload')
}
async function setManual(on) {
  if (!form.value.name) return
  busy.value = true
  try {
    await frappeCall('doco_marketing.api.social.save_post', {
      payload: JSON.stringify(
        buildPayload(
          { ...form.value, manual_publish: on ? 1 : 0 },
          keepStatus.value,
        ),
      ),
    })
    toast.success(
      on
        ? __('Se publicará a mano en la app')
        : __('Saldrá sola a su hora al aprobarla'),
    )
    await refreshPost()
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo cambiar'))
  } finally {
    busy.value = false
  }
}
// Cancelado excluded to mirror set_evergreen's own refusal, not just to hide a dead button
const showEvergreen = computed(
  () =>
    !!form.value.name && props.isManager && form.value.status !== 'Cancelado',
)
// any IG channel selected → show the App-Review notice + IG media-type hints
const hasIg = computed(() =>
  (form.value.channels || []).some((c) => c.startsWith('IG')),
)

// pick_variant already wrote the chosen caption onto every non-published channel row
// server-side; mirror it into the local per-channel captions so the preview matches.
function applyVariant({ caption, channels }) {
  const chs = channels && channels.length ? channels : form.value.channels
  for (const ch of chs) form.value.captions[ch] = caption
  const n = chs.length
  if (n) {
    form.value.status = 'Pending Approval'
    form.value.source = 'AI Auto'
  }
  toast.success(
    __('Variante aplicada') +
      ` (${n} ${n === 1 ? __('canal') : __('canales')})`,
  )
}
function pickSuggestedTime(dtLocal) {
  if (!dtLocal) return
  form.value.scheduled_time = dtLocal
  toast.success(__('Hora sugerida aplicada'))
}

// A live channel carries a permalink → link straight to the FB/IG post. A natively-
// scheduled channel is handed to Meta but not public yet (link would 404) → info
// badge, no link. A failed channel shows WHY instead of silently vanishing.
const liveLinks = computed(() =>
  (form.value.channelStates || []).filter(
    (c) => c.status === 'Published' && c.permalink,
  ),
)
const scheduledMeta = computed(() =>
  (form.value.channelStates || []).filter(
    (c) => c.status === 'Scheduled' && c.native_scheduled,
  ),
)
const failedChannels = computed(() =>
  (form.value.channelStates || []).filter(
    (c) => c.status === 'Failed' && c.error,
  ),
)
// FB post to hang off the preview card (prefer an FB channel, else any live one)
const primaryPermalink = computed(
  () =>
    liveLinks.value.find((c) => c.channel.startsWith('FB'))?.permalink ||
    liveLinks.value[0]?.permalink ||
    '',
)

// «Aprobar» arms the publish and «Rechazar» has no way back on the server: the
// composer closes at the tap, the calendar paints the post as asked, and the
// write waits out the undo window behind the toast's «Deshacer». Its answer is
// the post as the calendar shows it (nothing is read again); a refusal paints it
// back and reopens the composer on what it showed, with the reason.
const writes = useTapWrites()
const refusal = ref('')
function approvePost() {
  decidePost('approve')
}

function rejectPost() {
  inputDialog({
    title: __('Rechazar publicación'),
    message: __('Motivo del rechazo (opcional):'),
    type: 'textarea',
    placeholder: __('Motivo…'),
    confirmLabel: __('Rechazar'),
    theme: 'red',
    onConfirm: (reason) => decidePost('reject', reason),
  })
}

function decidePost(kind, reason = '') {
  const name = form.value.name
  if (!name || writes.pending.has(name)) return
  const kept = form.value
  const before = { name, status: kept.status }
  const approve = kind === 'approve'
  refusal.value = ''
  showComposer.value = false
  emit('decided', { name, status: approve ? 'Scheduled' : 'Cancelado' })
  const asked = approve ? __('Aprobando…') : __('Rechazado')
  let cancel = () => false
  const said = tapToast(asked, {
    asked: approve,
    undo: () => {
      if (!cancel()) return false
      emit('decided', before)
      return true
    },
  })
  cancel = afterUndo(({ keepalive } = {}) => {
    // the window is over: the toast keeps what was asked, without «Deshacer»
    if (approve) said.asked(asked)
    else said.done(asked)
    writes.pending.add(name)
    writes.run(
      async () => {
        try {
          const post = await callKept(
            `doco_marketing.api.social.${kind}`,
            approve ? { name } : { name, reason },
            { keepalive },
          )
          if (post?.name) emit('decided', post)
          if (approve) said.done(__('Aprobado y programado'))
        } catch (error) {
          emit('decided', before)
          refused(
            name,
            kept,
            answerLost(error)
              ? __('No connection')
              : errorText(
                  error,
                  approve
                    ? __('No se pudo aprobar')
                    : __('No se pudo rechazar'),
                ),
            said,
          )
        } finally {
          writes.pending.delete(name)
        }
      },
      { settle: false },
    )
  })
}

// The composer comes back on the post as it showed it, with why; open on
// another post now, it stays there and the toast says it.
function refused(name, kept, why, said) {
  if (showComposer.value && form.value.name !== name) {
    said.problem(why)
    return
  }
  if (!showComposer.value) form.value = kept
  refusal.value = why
  showComposer.value = true
  said.close()
}

function openNew(day) {
  refusal.value = ''
  form.value = blankForm()
  form.value.first_comment = '' // not in blankForm (shared, B1-owned) — seed the key here
  // default the new post's branch to the toolbar selection, else the user's first shop
  form.value.shop = props.shop || props.shopOptions[0]?.name || ''
  if (day) form.value.scheduled_time = `${day.key}T10:00`
  showComposer.value = true
}

async function openEdit(p) {
  aiFeedback.value = ''
  refusal.value = ''
  const doc = await frappeCall('doco_marketing.api.social.get_post', {
    name: p.name,
  })
  const caps = {}
  for (const c of doc.channels || []) caps[c.channel] = c.caption || ''
  form.value = {
    name: doc.name,
    title: doc.title || '',
    shop: doc.shop || '',
    channels: (doc.channels || []).map((c) => c.channel),
    captions: caps,
    media: mapComposerMedia(doc),
    scheduled_time: toDtLocal(doc.scheduled_time),
    cta_type: doc.cta_type || 'WhatsApp',
    cta_link: doc.cta_link || '',
    first_comment: doc.first_comment || '',
    status: doc.status,
    source: doc.source,
    selected_products: doc.selected_products || [],
    evergreen: !!doc.evergreen,
    manual_publish: doc.manual_publish ? 1 : 0,
    daily_key: doc.daily_key || '',
    taller_photos: doc.taller_photos || '',
    music_track_name: doc.music_track_name || '',
    review: doc.review || [],
    can_approve: Boolean(doc.can_approve),
    caption_issues: doc.caption_issues || [],
    // per-channel publish state (permalink/status/error) so the composer can link
    // the live FB post + surface a failure instead of hiding the outcome.
    channelStates: (doc.channels || []).map((c) => ({
      channel: c.channel,
      status: c.status,
      permalink: c.permalink || '',
      meta_post_id: c.meta_post_id || '',
      error: c.error || '',
      native_scheduled: c.native_scheduled,
    })),
  }
  showComposer.value = true
}

function toggleChannel(c) {
  const i = form.value.channels.indexOf(c)
  if (i >= 0) {
    form.value.channels.splice(i, 1)
  } else {
    form.value.channels.push(c)
    if (!(c in form.value.captions)) form.value.captions[c] = ''
  }
}

async function save(status) {
  if (
    status === 'Scheduled' &&
    (!form.value.scheduled_time || !form.value.channels.length)
  ) {
    toast.error(__('Programar requiere fecha/hora y al menos un canal.'))
    return
  }
  busy.value = true
  try {
    const r = await frappeCall('doco_marketing.api.social.save_post', {
      payload: JSON.stringify(buildPayload(form.value, status)),
    })
    form.value.name = r.name
    form.value.status = r.status
    toast.success(__('Guardado'))
    showComposer.value = false
    emit('reload')
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo guardar'))
  } finally {
    busy.value = false
  }
}

async function regeneratePost() {
  if (!form.value.name || !aiFeedback.value.trim()) return
  busy.value = true
  try {
    const r = await frappeCall('doco_marketing.api.social.regenerate', {
      name: form.value.name,
      feedback: aiFeedback.value.trim(),
    })
    for (const c of Object.keys(form.value.captions))
      form.value.captions[c] = r.caption
    // regenerate may swap items server-side and re-attach their photos — refetch
    // media so a later save doesn't clobber the server's rows with a stale list.
    const doc = await frappeCall('doco_marketing.api.social.get_post', {
      name: form.value.name,
    })
    form.value.media = mapComposerMedia(doc)
    form.value.status = doc.status
    form.value.source = doc.source
    form.value.selected_products = doc.selected_products || []
    aiFeedback.value = ''
    toast.success(__('Borrador regenerado'))
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo regenerar'))
  } finally {
    busy.value = false
  }
}

async function publishNow() {
  if (!form.value.channels.length) {
    toast.error(__('Selecciona al menos un canal.'))
    return
  }
  busy.value = true
  try {
    // "Publicar ahora" = immediate: save WITHOUT a future schedule so the publisher
    // posts now instead of native-scheduling the date field for later.
    const r = await frappeCall('doco_marketing.api.social.save_post', {
      payload: JSON.stringify({
        ...buildPayload(form.value, 'Draft'),
        scheduled_time: null,
      }),
    })
    await frappeCall('doco_marketing.services.social.publish.publish_now', {
      name: r.name,
    })
    toast.success(__('Publicación enviada'))
    showComposer.value = false
  } catch (e) {
    toast.error(e?.messages?.[0] || __('Falló la publicación'))
  } finally {
    busy.value = false
    emit('reload') // reload regardless — the post may have persisted even on publish error
  }
}

async function toggleEvergreen() {
  busy.value = true
  try {
    const r = await frappeCall(
      'doco_marketing.api.social_evergreen.set_evergreen',
      {
        name: form.value.name,
        on: form.value.evergreen ? 0 : 1,
      },
    )
    form.value.evergreen = !!r.evergreen
    toast.success(
      r.evergreen
        ? __('Añadida a la biblioteca evergreen')
        : __('Quitada de la biblioteca'),
    )
    emit('reload') // the calendar card's ♻ badge tracks the flag
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo cambiar'))
  } finally {
    busy.value = false
  }
}

async function reuseNow() {
  busy.value = true
  try {
    // recycle_now refuses a non-evergreen source — flag first so reuse is one click
    if (!form.value.evergreen) {
      const r = await frappeCall(
        'doco_marketing.api.social_evergreen.set_evergreen',
        { name: form.value.name, on: 1 },
      )
      form.value.evergreen = !!r.evergreen
    }
    const r = await frappeCall(
      'doco_marketing.api.social_evergreen.recycle_now',
      { name: form.value.name },
    )
    toast.success(__('Borrador creado — apruébalo y reprográmalo'))
    emit('reload')
    await openEdit({ name: r.post }) // land on the fresh draft, ready to reschedule
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo reutilizar'))
  } finally {
    busy.value = false
  }
}

async function cancelPost() {
  busy.value = true
  try {
    await frappeCall('doco_marketing.api.social.cancel', {
      name: form.value.name,
    })
    toast.success(__('Cancelado'))
    showComposer.value = false
    emit('reload')
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo cancelar'))
  } finally {
    busy.value = false
  }
}

defineExpose({ openNew, openEdit })
</script>
