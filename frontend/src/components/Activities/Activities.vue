<template>
  <ActivityHeader
    v-model="tabIndex"
    v-model:showWhatsappTemplates="showWhatsappTemplates"
    v-model:showFilesUploader="showFilesUploader"
    v-model:emailBox="emailBox"
    :tabs="tabs"
    :title="title"
    :conv-is-messenger="convIsMessenger"
    :active-channel-tab="activeChannelTab"
    :doc="doc"
    :whatsappBox="whatsappBox"
    :modalRef="modalRef"
    :chips="chips"
  />
  <FadedScrollableDiv
    ref="listRef"
    class="flex flex-col h-full overflow-y-auto"
    :class="title == 'WhatsApp' && 'chat-look chat-paper'"
    :data-channel="activeChannelTab"
  >
    <div
      v-if="firstLoading"
      class="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-ink-gray-6"
      role="status"
    >
      <LoadingIndicator class="size-6" />
      <span>{{ __('Loading...') }}</span>
    </div>
    <div v-else-if="title == 'Events'" class="h-full activity">
      <EventArea :doctype="doctype" :docname="docname" />
    </div>
    <div
      v-else-if="
        activities?.length ||
        (title == 'WhatsApp' && (whatsappEnabled || availableChannels.length))
      "
      class="activities"
      :class="chips && 'mx-auto w-full max-w-5xl pt-1'"
    >
      <!-- channel tabs: WhatsApp | Messenger | … — only when 2+ channels have msgs -->
      <div
        v-if="title == 'WhatsApp' && availableChannels.length > 1"
        class="flex justify-center gap-1.5 px-3 pt-2"
      >
        <button
          v-for="ch in availableChannels"
          :key="ch.id"
          type="button"
          class="chat-pill press inline-flex items-center gap-1.5 whitespace-nowrap"
          :class="
            activeChannelTab === ch.id &&
            '!bg-[var(--muelle-secondary-container)] font-semibold !text-[var(--muelle-on-secondary-container)]'
          "
          :aria-pressed="String(activeChannelTab === ch.id)"
          @click="selectChannelTab(ch.id)"
        >
          <span
            class="size-1.5 rounded-full"
            :style="`background:${ch.color}`"
          />
          {{ ch.label }}
          <span class="num font-normal">{{ ch.count }}</span>
        </button>
      </div>

      <!-- Messenger (PSID) conversation -->
      <div v-if="title == 'WhatsApp' && activeChannelTab === 'messenger'">
        <MessengerArea :messages="messengerThreadItems" :window="false" />
      </div>
      <div v-else-if="title == 'WhatsApp'">
        <!-- Multi-Contact tab strip: one tab per Contact attached to the Deal/Lead.
             Hidden when there's only one contact (header alone is enough). -->
        <div
          v-if="(whatsappContacts.data || []).length > 1"
          class="mb-1 flex gap-1.5 overflow-x-auto px-3 pt-2 sm:px-10"
        >
          <button
            v-for="(c, i) in whatsappContacts.data"
            :key="c.phone"
            type="button"
            class="chat-pill press whitespace-nowrap"
            :class="
              activeWhatsappContactIdx === i &&
              '!bg-[var(--muelle-secondary-container)] font-semibold !text-[var(--muelle-on-secondary-container)]'
            "
            :aria-pressed="String(activeWhatsappContactIdx === i)"
            @click="activeWhatsappContactIdx = i"
          >
            <!-- green dot = open 24h session (customer wrote <24h ago from this
                 number): free-form replies deliver here; other tabs need a template -->
            <span
              v-if="c.session_open"
              class="mr-1 inline-block size-1.5 rounded-full bg-green-500 align-middle"
            />
            {{ c.name }}
            <span
              class="ml-1 text-[0.625rem] opacity-60"
              :class="{ 'font-mono': !c.number_hidden }"
              >{{
                c.number_hidden ? __('Hidden number') : c.phone_display
              }}</span
            >
          </button>
        </div>
        <!-- WhatsApp presence (whatsapp_state from get_deal_whatsapp_contacts):
             'no'  = operator unchecked "Es WhatsApp" on the deal/lead and there's
                     no exchange → definitive red notice.
             'unknown' = never contacted and no operator flag (pre-migration) → amber
                     nudge. 'yes' = no banner. Guarded so it never flashes while the
             contact list is still loading. -->
        <div
          v-if="waBannerState === 'no'"
          class="mx-3 my-2 flex items-start gap-2 rounded-5 bg-surface-red-2 px-3 py-2 sm:mx-10"
        >
          <LucideSlash class="mt-0.5 size-4 shrink-0 text-ink-red-7" />
          <div class="text-xs leading-snug text-ink-gray-7">
            <span class="font-semibold text-ink-red-7">{{
              __('Este número no tiene WhatsApp.')
            }}</span>
            {{ __('Marcado como sin WhatsApp al crear el trato.') }}
          </div>
        </div>
        <div
          v-else-if="waBannerState === 'unknown'"
          class="mx-3 my-2 flex items-start gap-2 rounded-5 bg-surface-amber-2 px-3 py-2 sm:mx-10"
        >
          <LucideTriangleAlert
            class="mt-0.5 size-4 shrink-0 text-ink-amber-9"
          />
          <div class="text-xs leading-snug text-ink-gray-7">
            <span class="font-semibold text-ink-gray-8">{{
              __('Sin WhatsApp para este número.')
            }}</span>
            {{
              __(
                'No hay conversación de WhatsApp con este número todavía — inicia con una plantilla.',
              )
            }}
          </div>
        </div>
        <!-- Supervised sends awaiting approval for THIS conversation (scoped by
             deal/lead + the active contact's phone). One-tap Enviar/Cancelar here so
             a reviewer never has to leave the chat for the Aprobaciones queue. -->
        <ConversationReviewStrip
          v-if="addonAvailable && ['CRM Deal', 'CRM Lead'].includes(doctype)"
          class="mx-3 mb-2 sm:mx-10"
          :reference-doctype="doctype"
          :reference-name="docname"
          :phone="activeWhatsappContact?.phone"
          @changed="whatsappMessages.reload()"
        />
        <!-- pending auto-acuse for THIS conversation → review with full context -->
        <ConversationAutoAckStrip
          v-if="addonAvailable && ['CRM Deal', 'CRM Lead'].includes(doctype)"
        />
        <!-- unified customer thread toggle: appears when the phone has >1 deal/RO -->
        <div
          v-if="addonAvailable && contactDealCount > 1"
          class="flex justify-center px-3 pt-2"
        >
          <button
            type="button"
            class="chat-pill press inline-flex items-center gap-1.5"
            :class="unifiedThread && 'font-semibold !text-[var(--chat-accent)]'"
            :aria-pressed="String(unifiedThread)"
            @click="toggleUnified"
          >
            <span class="lucide-link size-3.5 flex-none" aria-hidden="true" />
            {{
              unifiedThread
                ? __('Viendo toda la conversación · {0} tratos', [
                    contactDealCount,
                  ])
                : __('Ver toda la conversación del cliente · {0} tratos', [
                    contactDealCount,
                  ])
            }}
          </button>
        </div>
        <!-- catalog intent: the customer asked about a price/item → one-tap catalog search -->
        <div
          v-if="addonAvailable && catalogSuggest.data?.suggest"
          class="flex justify-center px-3 pt-2"
        >
          <button
            type="button"
            class="chat-pill press inline-flex items-center gap-1.5"
            @click="onWaCatalog(catalogSuggest.data.query)"
          >
            <span
              class="lucide-package size-3.5 flex-none"
              aria-hidden="true"
            />
            {{
              __("Buscar '{0}' en catálogo · {1}", [
                catalogSuggest.data.query,
                catalogSuggest.data.count,
              ])
            }}
          </button>
        </div>
        <WhatsAppArea
          v-model="whatsappMessages"
          v-model:reply="replyMessage"
          class="px-3 pb-1.5 sm:px-10"
          :messages="threadItems"
          :contact="activeWhatsappContact"
          :pinned-notes="pinnedNotes"
          :more-notes="moreNotes"
          @open-note="(n) => modalRef.showNote(n)"
          @unpin-note="unpinNote"
          @open-notes="() => changeTabTo('notes')"
          @retry="onRetry"
          @edit="onEdit"
          @discard="onDiscard"
        />
      </div>
      <div
        v-else-if="title == 'Notes'"
        class="grid grid-cols-1 gap-4 px-3 pb-3 sm:px-10 sm:pb-5 lg:grid-cols-2 xl:grid-cols-3"
      >
        <div
          v-for="note in activities"
          :key="note.name"
          @click="modalRef.showNote(note)"
        >
          <NoteArea v-model="all_activities" :note="note" />
        </div>
      </div>
      <div v-else-if="title == 'Comments'" class="pb-5">
        <div v-for="(comment, i) in activities" :key="comment.name">
          <div
            class="activity grid grid-cols-[30px_minmax(auto,_1fr)] gap-2 px-3 sm:gap-4 sm:px-10"
          >
            <div
              class="z-0 relative flex justify-center before:absolute before:left-[50%] before:-z-[1] before:top-0 before:border-l before:border-outline-elevation-2"
              :class="
                i != activities.length - 1 ? 'before:h-full' : 'before:h-4'
              "
            >
              <div
                class="flex h-8 w-7 items-center justify-center bg-surface-base"
              >
                <CommentIcon class="text-ink-gray-8" />
              </div>
            </div>
            <CommentArea
              class="mb-4"
              :activity="comment"
              @reload="all_activities.reload()"
            />
          </div>
        </div>
      </div>
      <div v-else-if="title == 'Tasks'" class="px-3 pb-3 sm:px-10 sm:pb-5">
        <TaskArea :modalRef="modalRef" :tasks="activities" :doctype="doctype" />
      </div>
      <div v-else-if="title == 'Calls'" class="activity">
        <div v-for="(call, i) in activities" :key="call.name">
          <div
            class="activity grid grid-cols-[30px_minmax(auto,_1fr)] gap-4 px-3 sm:px-10"
          >
            <div
              class="z-0 relative flex justify-center before:absolute before:left-[50%] before:-z-[1] before:top-0 before:border-l before:border-outline-elevation-2"
              :class="
                i != activities.length - 1 ? 'before:h-full' : 'before:h-4'
              "
            >
              <div
                class="flex h-8 w-7 items-center justify-center bg-surface-base text-ink-gray-8"
              >
                <MissedCallIcon
                  v-if="call.status == 'No Answer'"
                  class="text-ink-red-8"
                />
                <DeclinedCallIcon v-else-if="call.status == 'Busy'" />
                <component
                  :is="
                    call.type == 'Incoming' ? InboundCallIcon : OutboundCallIcon
                  "
                  v-else
                />
              </div>
            </div>
            <CallArea class="mb-4" :activity="call" />
          </div>
        </div>
      </div>
      <div
        v-else-if="title == 'Attachments'"
        class="px-3 pb-3 sm:px-10 sm:pb-5"
      >
        <AttachmentArea
          :attachments="activities"
          @reload="all_activities.reload() && scroll()"
        />
      </div>
      <template v-else>
        <template v-for="(activity, i) in activities" :key="activity.name">
          <!-- the day once, over what happened in it -->
          <p
            v-if="opensDay(i)"
            class="px-3 pb-2 pt-3 text-sm font-semibold text-ink-gray-7 sm:px-10"
            data-testid="activity-day"
          >
            {{ dayLabel(dayOf(activity)) }}
          </p>
          <div
            class="activity px-3 sm:px-10"
            :class="
              ['Activity', 'Emails'].includes(title)
                ? 'grid grid-cols-[32px_minmax(auto,_1fr)] gap-3 sm:gap-4'
                : ''
            "
          >
            <div
              v-if="['Activity', 'Emails'].includes(title)"
              class="z-0 relative flex justify-center before:absolute before:left-[50%] before:-z-[1] before:top-0 before:border-l before:border-outline-elevation-2"
              :class="[
                i != activities.length - 1 && !opensDay(i + 1)
                  ? 'before:h-full'
                  : 'before:h-4',
              ]"
            >
              <div
                class="flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-2 [&_svg]:size-4"
                :class="activity.activity_type === 'communication' && 'mt-2.5'"
              >
                <UserAvatar
                  v-if="activity.activity_type == 'communication'"
                  :user="activity.data.sender"
                  size="md"
                />
                <MissedCallIcon
                  v-else-if="
                    ['incoming_call', 'outgoing_call'].includes(
                      activity.activity_type,
                    ) && activity.status == 'No Answer'
                  "
                  class="text-ink-red-8"
                />
                <DeclinedCallIcon
                  v-else-if="
                    ['incoming_call', 'outgoing_call'].includes(
                      activity.activity_type,
                    ) && activity.status == 'Busy'
                  "
                />
                <component
                  :is="activity.icon"
                  v-else
                  :class="
                    ['added', 'removed', 'changed'].includes(
                      activity.activity_type,
                    )
                      ? 'text-ink-gray-4'
                      : 'text-ink-gray-8'
                  "
                />
              </div>
            </div>
            <div
              v-if="activity.activity_type == 'communication'"
              class="pb-5 mt-px"
            >
              <EmailArea :activity="activity" :emailBox="emailBox" />
            </div>
            <div
              v-else-if="activity.activity_type == 'comment'"
              :id="activity.name"
              class="mb-4"
            >
              <CommentArea
                :activity="activity"
                @reload="all_activities.reload()"
              />
            </div>
            <div
              v-else-if="activity.activity_type == 'attachment_log'"
              :id="activity.name"
              class="mb-4 flex flex-col gap-2 py-1.5"
            >
              <div class="flex items-center justify-stretch gap-2 text-base">
                <div
                  class="inline-flex items-center flex-wrap gap-1.5 text-ink-gray-8 font-medium"
                >
                  <span class="font-medium">{{ activity.owner_name }}</span>
                  <span class="text-ink-gray-5">{{
                    __(activity.data.type)
                  }}</span>
                  <a
                    v-if="activity.data.file_url"
                    :href="activity.data.file_url"
                    target="_blank"
                  >
                    <span>{{ activity.data.file_name }}</span>
                  </a>
                  <span v-else>{{ activity.data.file_name }}</span>
                  <span
                    v-if="activity.data.is_private"
                    class="lucide-lock size-3"
                    aria-hidden="true"
                  />
                </div>
                <div class="ml-auto whitespace-nowrap">
                  <TimelineTimestamp :date="activity.creation" clock />
                </div>
              </div>
            </div>
            <div
              v-else-if="
                activity.activity_type == 'incoming_call' ||
                activity.activity_type == 'outgoing_call'
              "
              class="mb-4"
            >
              <CallArea :activity="activity" />
            </div>
            <div v-else class="mb-4 flex flex-col gap-2 py-1.5">
              <div class="flex items-center justify-stretch gap-2 text-base">
                <div
                  v-if="activity.other_versions"
                  class="inline-flex flex-wrap gap-1.5 text-ink-gray-8 font-medium"
                >
                  <span>{{
                    activity.show_others ? __('Hide') : __('Show')
                  }}</span>
                  <span> +{{ activity.other_versions.length + 1 }} </span>
                  <span>{{ __('changes from') }}</span>
                  <span>{{ activity.owner_name }}</span>
                  <Button
                    class="!size-4"
                    variant="ghost"
                    :icon="SelectIcon"
                    @click="activity.show_others = !activity.show_others"
                  />
                </div>
                <div
                  v-else
                  class="inline-flex items-center flex-wrap gap-1 text-ink-gray-5"
                >
                  <span class="font-medium text-ink-gray-8">
                    {{ activity.owner_name }}
                  </span>
                  <span v-if="activity.type">{{ __(activity.type) }}</span>
                  <span
                    v-if="activity.data?.field_label"
                    class="max-w-xs truncate font-medium text-ink-gray-8"
                  >
                    {{ __(activity.data.field_label) }}
                  </span>
                  <span v-if="activity.value">{{ __(activity.value) }}</span>
                  <span
                    v-if="
                      !activity.data?.values_withheld &&
                      activity.data?.old_value
                    "
                    class="max-w-xs font-medium text-ink-gray-8"
                  >
                    <div
                      v-if="activity.options == 'User'"
                      class="flex items-center gap-1"
                    >
                      <UserAvatar :user="activity.data.old_value" size="xs" />
                      {{ getUser(activity.data.old_value).full_name }}
                    </div>
                    <div v-else class="truncate">
                      {{ activity.data.old_value }}
                    </div>
                  </span>
                  <span v-if="activity.to">{{ __('to') }}</span>
                  <span
                    v-if="
                      !activity.data?.values_withheld && activity.data?.value
                    "
                    class="max-w-xs font-medium text-ink-gray-8"
                  >
                    <div
                      v-if="activity.options == 'User'"
                      class="flex items-center gap-1"
                    >
                      <UserAvatar :user="activity.data.value" size="xs" />
                      {{ getUser(activity.data.value).full_name }}
                    </div>
                    <div v-else class="truncate">
                      {{ activity.data.value }}
                    </div>
                  </span>
                  <span v-if="activity.data?.values_withheld" class="text-sm">
                    ({{ __('Valores históricos ocultos') }})
                  </span>
                </div>

                <div class="ml-auto whitespace-nowrap">
                  <TimelineTimestamp :date="activity.creation" clock />
                </div>
              </div>
              <div
                v-if="activity.other_versions && activity.show_others"
                class="flex flex-col gap-0.5"
              >
                <div
                  v-for="a in sortByCreation([
                    activity,
                    ...activity.other_versions,
                  ])"
                  :key="a.creation"
                  class="flex items-start justify-stretch gap-2 py-1.5 text-base"
                >
                  <div class="inline-flex flex-wrap gap-1 text-ink-gray-5">
                    <span
                      v-if="a.data?.field_label"
                      class="max-w-xs truncate text-ink-gray-5"
                    >
                      {{ __(a.data.field_label) }}
                    </span>
                    <span
                      class="lucide-arrow-right mx-1 h-4 w-4 text-ink-gray-5"
                      aria-hidden="true"
                    />
                    <span v-if="a.type">
                      {{ startCase(__(a.type)) }}
                    </span>
                    <span
                      v-if="!a.data?.values_withheld && a.data?.old_value"
                      class="max-w-xs font-medium text-ink-gray-8"
                    >
                      <div
                        v-if="a.options == 'User'"
                        class="flex items-center gap-1"
                      >
                        <UserAvatar :user="a.data.old_value" size="xs" />
                        {{ getUser(a.data.old_value).full_name }}
                      </div>
                      <div v-else class="truncate">
                        {{ a.data.old_value }}
                      </div>
                    </span>
                    <span v-if="a.to">{{ __('to') }}</span>
                    <span
                      v-if="!a.data?.values_withheld && a.data?.value"
                      class="max-w-xs font-medium text-ink-gray-8"
                    >
                      <div
                        v-if="a.options == 'User'"
                        class="flex items-center gap-1"
                      >
                        <UserAvatar :user="a.data.value" size="xs" />
                        {{ getUser(a.data.value).full_name }}
                      </div>
                      <div v-else class="truncate">
                        {{ a.data.value }}
                      </div>
                    </span>
                    <span v-if="a.data?.values_withheld" class="text-sm">
                      ({{ __('Valores históricos ocultos') }})
                    </span>
                  </div>

                  <div class="ml-auto whitespace-nowrap">
                    <TimelineTimestamp :date="a.creation" clock />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </template>
      </template>
    </div>
    <div v-else-if="title == 'Data'" class="h-full flex flex-col px-3 sm:px-10">
      <DataFields
        :doctype="doctype"
        :docname="docname"
        @beforeSave="(data) => emit('beforeSave', data)"
        @afterSave="(data) => emit('afterSave', data)"
      />
    </div>
    <EmptyState
      v-else
      :title="emptyText"
      :description="emptyTextDescription"
      :icon="emptyTextIcon"
      :top="top"
    />
  </FadedScrollableDiv>
  <div
    :class="title == 'WhatsApp' && 'chat-look chat-paper chat-paper-foot'"
    :data-channel="activeChannelTab"
  >
    <CommunicationArea
      v-if="['Emails', 'Comments', 'Activity'].includes(title)"
      ref="emailBox"
      v-model="doc"
      v-model:reload="reload_email"
      :doctype="doctype"
      @scroll="scroll"
    />
    <WhatsappTemplateReview
      v-if="title == 'WhatsApp' && reviewTemplate"
      :doctype="doctype"
      :docname="docname"
      :template="reviewTemplate"
      :sending="templateSending"
      @send="confirmSendTemplate"
      @cancel="reviewTemplate = null"
    />
    <MessengerBox
      v-if="
        addonAvailable &&
        title == 'WhatsApp' &&
        activeChannelTab === 'messenger'
      "
      :doctype="doctype"
      :docname="docname"
      :window24h="messengerWindow"
      @sending="onMsgrSending"
      @sent="onMsgrSent"
      @failed="onMsgrFailed"
      @catalog="onMsgrCatalog"
    />
    <!-- who handles this customer's native conversation, right above the composer -->
    <ConversationControlStrip
      v-if="
        addonAvailable &&
        whatsappEnabled &&
        title == 'WhatsApp' &&
        activeChannelTab === 'whatsapp' &&
        ['CRM Deal', 'CRM Lead'].includes(doctype)
      "
      class="mx-3 mt-1 sm:mx-10"
      :reference-doctype="doctype"
      :reference-name="docname"
      :phone="activeWhatsappContact?.phone || doc?.mobile_no || ''"
      :whatsapp-account="activeWhatsappContact?.whatsapp_account || ''"
      @changed="whatsappMessages.reload()"
    />
    <AskNumber
      v-if="
        whatsappEnabled &&
        title == 'WhatsApp' &&
        activeChannelTab === 'whatsapp' &&
        activeWhatsappContact?.number_hidden &&
        activeWhatsappContact.session_open
      "
      class="mx-3 mt-1 self-start sm:mx-10"
      :customer="activeWhatsappContact.phone"
      @asked="whatsappMessages.reload()"
    />
    <WhatsAppBox
      v-if="
        whatsappEnabled &&
        title == 'WhatsApp' &&
        activeChannelTab === 'whatsapp'
      "
      ref="whatsappBox"
      v-model="doc"
      v-model:reply="replyMessage"
      v-model:whatsapp="whatsappMessages"
      :doctype="doctype"
      :docname="docname"
      :to-override="activeWhatsappContact?.phone || ''"
      :to-name="activeWhatsappContact?.name || ''"
      :whatsapp-account="activeWhatsappContact?.whatsapp_account || ''"
      @scroll="scroll"
      @pick-template="(t) => openTemplateReview(t)"
      @open-templates="showWhatsappTemplates = true"
      @activity="onComposerActivity"
      @catalog="onWaCatalog"
    />
    <WhatsAppManualBox
      v-if="whatsappManual && title == 'WhatsApp'"
      :doctype="doctype"
      :docname="docname"
      @logged="() => all_activities.reload()"
    />
    <CatalogPicker v-if="addonAvailable && catalogOpen" @sent="onCatalogSent" />
  </div>
  <WhatsappTemplateSelectorModal
    v-if="whatsappEnabled"
    v-model="showWhatsappTemplates"
    :doctype="doctype"
    @send="(t) => openTemplateReview(t)"
  />
  <AllModals
    ref="modalRef"
    v-model="all_activities"
    :doctype="doctype"
    :doc="doc"
  />
  <FilesUploader
    v-model="showFilesUploader"
    :doctype="doctype"
    :docname="docname"
    @after="
      () => {
        all_activities.reload()
        changeTabTo('attachments')
      }
    "
  />
</template>
<script setup>
import '@/components/chat/chat.css'
import { dayLabel } from '@/salas/when'
import ActivityHeader from '@/components/Activities/ActivityHeader.vue'
import EmailArea from '@/components/Activities/EmailArea.vue'
import CommentArea from '@/components/Activities/CommentArea.vue'
import CallArea from '@/components/Activities/CallArea.vue'
import NoteArea from '@/components/Activities/NoteArea.vue'
import TaskArea from '@/components/Activities/TaskArea.vue'
import AttachmentArea from '@/components/Activities/AttachmentArea.vue'
import DataFields from '@/components/Activities/DataFields.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import ActivityIcon from '@/components/Icons/ActivityIcon.vue'
import EmailIcon from '@/components/Icons/EmailIcon.vue'
import DetailsIcon from '@/components/Icons/DetailsIcon.vue'
import CalendarIcon from '@/components/Icons/CalendarIcon.vue'
import PhoneIcon from '@/components/Icons/PhoneIcon.vue'
import NoteIcon from '@/components/Icons/NoteIcon.vue'
import TaskIcon from '@/components/Icons/TaskIcon.vue'
import AttachmentIcon from '@/components/Icons/AttachmentIcon.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import EventArea from '@/components/Activities/EventArea.vue'
import WhatsAppArea from '@/components/Activities/WhatsAppArea.vue'
import WhatsAppBox from '@/components/Activities/WhatsAppBox.vue'
import WhatsAppManualBox from '@/components/Activities/WhatsAppManualBox.vue'
import MessengerArea from '@/components/Activities/MessengerArea.vue'
import MessengerBox from '@/components/Activities/MessengerBox.vue'
import CatalogPicker from '@/components/doco/inbox/CatalogPicker.vue'
import { catalogOpen, openCatalog } from '@/composables/inbox'
import {
  conversationKey,
  discardSend,
  onThreadRead,
  pendingSends,
  retrySend,
  threadReadFailed,
  threadSeen,
  waitingSends,
} from '@/composables/threadSends'
import { discardOutbox, retryOutbox } from '@/composables/outbox'
import LoadingIndicator from '@/components/Icons/LoadingIndicator.vue'
import EmptyState from '@/components/ListViews/EmptyState.vue'
import LeadsIcon from '@/components/Icons/LeadsIcon.vue'
import DealsIcon from '@/components/Icons/DealsIcon.vue'
import DotIcon from '@/components/Icons/DotIcon.vue'
import CommentIcon from '@/components/Icons/CommentIcon.vue'
import SelectIcon from '@/components/Icons/SelectIcon.vue'
import MissedCallIcon from '@/components/Icons/MissedCallIcon.vue'
import DeclinedCallIcon from '@/components/Icons/DeclinedCallIcon.vue'
import InboundCallIcon from '@/components/Icons/InboundCallIcon.vue'
import OutboundCallIcon from '@/components/Icons/OutboundCallIcon.vue'
import FadedScrollableDiv from '@/components/FadedScrollableDiv.vue'
import CommunicationArea from '@/components/CommunicationArea.vue'
import WhatsappTemplateSelectorModal from '@/components/Modals/WhatsappTemplateSelectorModal.vue'
import WhatsappTemplateReview from '@/components/Activities/WhatsappTemplateReview.vue'
import ConversationReviewStrip from '@/components/doco/ConversationReviewStrip.vue'
import ConversationControlStrip from '@/components/doco/inbox/ConversationControlStrip.vue'
import ConversationAutoAckStrip from '@/components/doco/inbox/ConversationAutoAckStrip.vue'
import AllModals from '@/components/Activities/AllModals.vue'
import FilesUploader from '@/components/FilesUploader/FilesUploader.vue'
import TimelineTimestamp from '@/components/Activities/TimelineTimestamp.vue'
import { startCase } from '@/utils'
import { globalStore } from '@/stores/global'
import { isMobile } from '@/composables/breakpoint'
import { usersStore } from '@/stores/users'
import { useTimelinePreferences } from '@/composables/useTimelinePreferences'
import {
  whatsappEnabled,
  whatsappManual,
  whatsappModeKnown,
} from '@/composables/whatsapp'
import { addonAvailable } from '@/utils/crmCapabilities'
import { THREAD_RELOAD } from '@/utils/atencion'
import { useDocument } from '@/data/document'
import { useTelemetry } from '@framework/ui'
import { Button, Tooltip, call, createResource, toast } from 'frappe-ui'
import { useElementVisibility, useStorage } from '@vueuse/core'
import { scrollWithin } from '@/utils/scrollWithin'
import { answerNumber } from '@/utils/answerNumber'
import { noSignal } from '@/utils/signal'
import { errorText } from '@/utils/errorText'
import { afterThread, threadLoaded } from '@/utils/threadGate'
import { isUserId } from '@/utils/whatsappPeer'
import AskNumber from '@/components/WhatsApp/AskNumber.vue'
import {
  ref,
  computed,
  h,
  markRaw,
  watch,
  nextTick,
  onMounted,
  onBeforeUnmount,
  provide,
} from 'vue'
import { CHAT_DEAL } from '@/components/chat/linkProgress'
import { useRoute } from 'vue-router'
import LucideSlash from '~icons/lucide/slash'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'

const { $socket } = globalStore()
const { getUser } = usersStore()
const { capture } = useTelemetry()
const { isNewestFirst } = useTimelinePreferences()

const props = defineProps({
  /** The tabs as chips over the list (ActivityHeader `chips`). */
  chips: { type: Boolean, default: false },
  doctype: { type: String, default: 'CRM Lead' },
  docname: { type: String, default: '' },
  tabs: { type: Array, default: () => [] },
})

const emit = defineEmits(['beforeSave', 'afterSave'])
provide(
  CHAT_DEAL,
  computed(() => (props.doctype === 'CRM Deal' ? props.docname : '')),
)

const route = useRoute()

const reload = defineModel('reload', { type: Boolean, default: false })
const tabIndex = defineModel('tabIndex', { type: Number, default: 0 })

const { document: _document } = useDocument(props.doctype, props.docname)

const doc = computed(() => _document.doc || {})

const reload_email = ref(false)
const modalRef = ref(null)
const showFilesUploader = ref(false)

// The day an activity belongs to, as the server wrote it.
const dayOf = (a) => String(a?.creation || '').slice(0, 10)
const opensDay = (i) =>
  !!dayOf(activities.value[i]) &&
  dayOf(activities.value[i]) !== dayOf(activities.value[i - 1])
const title = computed(() => props.tabs?.[tabIndex.value]?.name || 'Activity')

const changeTabTo = (tabName) => {
  const tabNames = props.tabs?.map((tab) => tab.name?.toLowerCase())
  const index = tabNames?.indexOf(tabName)
  if (index == -1) return
  tabIndex.value = index
}

const all_activities = createResource({
  url: 'crm.api.activities.get_activities',
  params: { name: props.docname, doctype: props.doctype },
  cache: ['activity', props.doctype, props.docname],
  auto: true,
  transform: ([versions, calls, notes, tasks, attachments]) => {
    return { versions, calls, notes, tasks, attachments }
  },
  onSuccess: () => nextTick(() => scroll()),
  onError: (error) => {
    toast.error(error.messages?.[0] || __('Failed to load activities'))
  },
})

// exposed as a model so an external trigger (e.g. an inbox macro) can open the
// WhatsApp template review; defaults to local false when no parent binds it.
const showWhatsappTemplates = defineModel('showWhatsappTemplates', {
  type: Boolean,
  default: false,
})

// Multi-Contact-per-Deal scoping: pull every Contact attached to the Deal/Lead
// with their normalized mobile_no. Each Contact becomes one chat tab.
const whatsappContacts = createResource({
  url: 'crm.api.whatsapp.get_deal_whatsapp_contacts',
  cache: ['whatsapp_deal_contacts', props.doctype, props.docname],
  params: { doctype: props.doctype, name: props.docname },
  auto: false,
  onSuccess(data) {
    // Runs only on load, so a manual tab click is never overridden.
    const best = answerNumber(data)
    if (best > 0) activeWhatsappContactIdx.value = best
  },
})

const activeWhatsappContactIdx = ref(0)

const activeWhatsappContact = computed(() => {
  const list = whatsappContacts.data || []
  return list[activeWhatsappContactIdx.value] || list[0] || null
})

// WhatsApp-presence banner: 'no' (operator marked not-WhatsApp) | 'unknown' (never
// contacted, no flag) | null (on WhatsApp → no banner). Uses the backend
// whatsapp_state, falling back to the legacy has_whatsapp boolean if absent.
const waBannerState = computed(() => {
  const c = activeWhatsappContact.value
  if (!c) return null
  if (c.whatsapp_state)
    return c.whatsapp_state === 'yes' ? null : c.whatsapp_state
  return c.has_whatsapp === false ? 'unknown' : null
})

// Filter messages to the active Contact's phone (compare normalized digits).
const filteredWhatsappMessages = computed(() => {
  const all = whatsappMessages.data || []
  const c = activeWhatsappContact.value
  if (!c || (whatsappContacts.data || []).length <= 1) return all
  if (c.number_hidden) return all.filter((m) => m.wa_user_id === c.phone)
  const target = String(c.phone || '').replace(/\D/g, '')
  if (!target) return all
  return all.filter((m) => {
    if (m.wa_user_id && !m.from && !m.to) return false
    const from = String(m.from || '').replace(/\D/g, '')
    const to = String(m.to || '').replace(/\D/g, '')
    return (
      from.endsWith(target) ||
      target.endsWith(from) ||
      to.endsWith(target) ||
      target.endsWith(to)
    )
  })
})

// The composer's own notes and comments (WhatsAppBox) while they save and after a
// refusal: kept apart from the activities, so a read never drops one and its words.
// Only the thread and the pinned notes show them, never the Notas tab.
const composerRows = ref([])
const composerKind = (r) => (r.activity_type === 'comment' ? 'comment' : 'note')
function composerExtra(kind, read) {
  if (!composerRows.value.length) return []
  const names = new Set(read.map((r) => r.name))
  return composerRows.value.filter(
    (r) => composerKind(r) === kind && !names.has(r.name),
  )
}

// Internal comments (same as the Comments tab) rendered inline in the thread.
// Memoized per source row so unchanged comments keep their identity across updates.
const _commentRowCache = new WeakMap()
const threadComments = computed(() => {
  const versions = all_activities.data?.versions || []
  return [...versions, ...composerExtra('comment', versions)]
    .filter((a) => a.activity_type === 'comment')
    .map((c) => {
      const ownerName = getUser(c.owner)?.full_name || c.owner
      const cached = _commentRowCache.get(c)
      if (
        cached &&
        cached.owner_name === ownerName &&
        cached.content === c.content &&
        cached.creation === c.creation &&
        cached._pending === c._pending &&
        cached._failed === c._failed &&
        cached._reason === c._reason
      ) {
        return cached
      }
      const mapped = {
        _kind: 'comment',
        name: c.name,
        owner: c.owner,
        owner_name: ownerName,
        content: c.content,
        creation: c.creation,
        // one the composer is saving, or could not save (onComposerActivity)
        _pending: c._pending,
        _failed: c._failed,
        _reason: c._reason,
      }
      _commentRowCache.set(c, mapped)
      return mapped
    })
})

// Unified CUSTOMER thread: a customer with 2 repair orders has 2 deals, but inbound
// auto-links to the newest only → the conversation is split. When the phone appears on
// >1 deal, offer a toggle that merges all their WhatsApp into one thread (backend tags
// each bubble with its source deal). Deal-scoped by default.
const contactRefs = createResource({
  url: 'doco_marketing.api.inbox.get_contact_refs',
  auto: false,
})
const unifiedMessages = createResource({
  url: 'doco_marketing.api.inbox.get_contact_thread',
  auto: false,
})
// Catalog intent: if the customer's last inbound looks like a price/item question, offer
// a one-tap "buscar en catálogo" chip pre-filled with the extracted terms (never auto-sends).
const catalogSuggest = createResource({
  url: 'doco_marketing.api.catalog.suggest',
  auto: false,
})
const unifiedThread = ref(false)
const contactDealCount = computed(() => contactRefs.data?.count || 1)
const baseWaMessages = computed(() =>
  unifiedThread.value
    ? unifiedMessages.data || []
    : filteredWhatsappMessages.value || [],
)
function toggleUnified() {
  if (!addonAvailable.value) return
  unifiedThread.value = !unifiedThread.value
  if (unifiedThread.value && props.docname)
    unifiedMessages.submit({
      reference_doctype: props.doctype,
      reference_name: props.docname,
    })
  nextTick(() => scroll())
}
watch(
  () => [props.docname, addonAvailable.value],
  () => {
    unifiedThread.value = false
    const name = props.docname
    if (
      addonAvailable.value &&
      name &&
      ['CRM Deal', 'CRM Lead'].includes(props.doctype)
    )
      // after the conversation's messages (utils/threadGate)
      afterThread(() => {
        if (name !== props.docname) return
        contactRefs.submit({
          reference_doctype: props.doctype,
          reference_name: name,
        })
        catalogSuggest.submit({
          reference_doctype: props.doctype,
          reference_name: name,
        })
      })
  },
  { immediate: true },
)

// WhatsApp messages + inline comments interleaved by time, then the bubbles being
// sent pinned last — a just-sent message is always newest, so append after the
// sort instead of relying on a client timestamp that may not match the server tz.
// The rows keep their identity: a new bubble renders alone (WhatsAppBubble).
// baseWaMessages is already sorted once in whatsappMessages.transform (and kept
// sorted on single-message appends), so skip re-sorting when there are no comments.
const _rowTsCache = new WeakMap()
function _rowTsMs(row) {
  let ts = _rowTsCache.get(row)
  if (ts === undefined) {
    ts = _tsMs(row?.creation)
    if (row && typeof row === 'object') _rowTsCache.set(row, ts)
  }
  return ts
}
const sortedThread = computed(() => {
  const wa = baseWaMessages.value
  const comments = threadComments.value
  if (!comments.length && !unifiedThread.value) return wa
  return [...wa, ...comments].sort((a, b) => _rowTsMs(a) - _rowTsMs(b))
})
const threadItems = computed(() =>
  pendingWa.value.length
    ? [...sortedThread.value, ...pendingWa.value]
    : sortedThread.value,
)

// Notes pinned to the top of the conversation. Pinned by default; dismissing
// one stores its name per-record in localStorage (no backend / no migrate).
const unpinnedNotes = useStorage(
  `wa-unpinned-notes-${props.doctype}-${props.docname}`,
  [],
)
// Phone: one pinned line keeps the thread on screen; «+N» opens the rest.
const pinnedLimit = computed(() => (isMobile.value ? 1 : 3))

const visibleNotes = computed(() => {
  const notes = all_activities.data?.notes || []
  // the composer's own first: on a tie of clocks it is the newest
  return sortByModified([...composerExtra('note', notes), ...notes]).filter(
    (n) => !unpinnedNotes.value.includes(n.name),
  )
})

const pinnedNotes = computed(() =>
  visibleNotes.value.slice(0, pinnedLimit.value),
)
const moreNotes = computed(() =>
  Math.max(0, visibleNotes.value.length - pinnedLimit.value),
)

function unpinNote(note) {
  if (!unpinnedNotes.value.includes(note.name)) {
    unpinnedNotes.value = [...unpinnedNotes.value, note.name]
  }
}

// No-reset scroll (#21): an INCOMING reload while the user has scrolled up to read
// history must not yank them to the bottom. onWhatsappRealtime sets this when the last
// message wasn't near the viewport before the reload; onSuccess then skips that scroll.
// Own sends + initial load are unaffected (they leave the flag false → scroll runs).
let _waSuppressScroll = false
function _waAtBottom() {
  const e = ownActivities()
  const el = e[e.length - 1]
  if (!el) return true
  return el.getBoundingClientRect().top < window.innerHeight + 160
}

// This conversation's sends (composables/threadSends): the bubbles shown at the tap,
// put right by each read of the thread.
const sendKey = computed(() => conversationKey(props.doctype, props.docname))
// When each read was asked, oldest first: a read that started after a send's answer
// must show its row.
const readsAsked = []
const whatsappMessages = createResource({
  url: 'crm.api.whatsapp.get_whatsapp_messages',
  cache: ['whatsapp_messages', props.doctype, props.docname],
  params: {
    reference_doctype: props.doctype,
    reference_name: props.docname,
  },
  auto: false,
  onFetch: () => readsAsked.push(Date.now()),
  transform: (data) => sameRows(sortByCreation(data), whatsappMessages?.data),
  onSuccess: () => {
    threadSeen(sendKey.value, whatsappMessages.data || [], readsAsked.shift())
    threadLoaded() // the extras around the conversation load now
    nextTick(() => {
      if (_waSuppressScroll) {
        _waSuppressScroll = false
        return
      }
      scroll()
    })
  },
  // A failed reload must not leave the suppress latch stuck true (it would swallow the
  // next own-send scroll).
  onError: () => {
    readsAsked.shift()
    threadReadFailed(sendKey.value)
    threadLoaded()
    _waSuppressScroll = false
  },
})

// A read again keeps the row objects that did not change, so only a new or changed
// message renders again (a realtime echo reads the whole thread).
function sameRows(rows, before) {
  if (!Array.isArray(rows) || !before?.length) return rows
  const kept = new Map(before.map((row) => [row.name, row]))
  return rows.map((row) => {
    const old = kept.get(row.name)
    return old && sameRow(old, row) ? old : row
  })
}
function sameRow(a, b) {
  const keys = Object.keys(b)
  if (keys.length !== Object.keys(a).length) return false
  return keys.every(
    (k) =>
      a[k] === b[k] ||
      (a[k] && typeof a[k] === 'object'
        ? JSON.stringify(a[k]) === JSON.stringify(b[k])
        : false),
  )
}

// The spinner covers the first read only; a reload keeps what is on screen.
// The WhatsApp tab waits for its messages (and a Messenger-only thread for its
// own), not for the activity log, whose comments and notes join when they come.
const firstLoading = computed(() => {
  if (title.value !== 'WhatsApp')
    return !!all_activities.loading && !all_activities.data
  if (whatsappMessages.loading && !whatsappMessages.data) return true
  return (
    !(whatsappMessages.data || []).length &&
    !!messengerThread.loading &&
    !messengerThread.data
  )
})

watch(
  () => [
    whatsappEnabled.value,
    whatsappModeKnown.value,
    title.value === 'WhatsApp',
  ],
  ([enabled, known, onWhatsapp]) => {
    if (!onWhatsapp) return
    if (enabled) {
      whatsappMessages.fetch()
      whatsappContacts.fetch()
    } else if (known) threadLoaded() // no WhatsApp messages to wait for
  },
  { immediate: true },
)

// ── Messenger (PSID) conversation — unified inbox thread (Phase D follow-on) ──
// A conversation surfaces as Messenger when it has Messenger Message rows AND no
// WhatsApp ones (a PSID and a phone never coincide). Reuses the same get_communications
// the omnichannel inbox already serves, filtered to channel='messenger'.
const messengerThread = createResource({
  url: 'doco_marketing.api.inbox.get_communications',
  params: {
    reference_doctype: props.doctype,
    reference_name: props.docname,
    channel: 'messenger',
  },
  auto: false,
})
const messengerMessages = computed(() =>
  addonAvailable.value ? messengerThread.data?.messages || [] : [],
)
const convIsMessenger = computed(
  () =>
    messengerMessages.value.length > 0 &&
    (whatsappMessages.data || []).length === 0,
)
// Live Messenger 24h policy window: free RESPONSE until 24h after the last INBOUND
// message, else outbound needs a HUMAN_AGENT tag. Mirrors DealHeader's waWindow so
// the composer note reflects reality instead of always warning. null = unknown.
const messengerWindow = computed(() => {
  const mm = messengerMessages.value
  let ts = null
  for (let i = mm.length - 1; i >= 0; i--) {
    if (mm[i].direction !== 'out') {
      ts = mm[i].timestamp || mm[i].creation
      break
    }
  }
  if (!ts) return null
  const left =
    24 -
    (Date.now() - new Date(String(ts).replace(' ', 'T')).getTime()) / 3600000
  return left > 0
    ? { open: true, hoursLeft: Math.max(1, Math.floor(left)) }
    : { open: false }
})

// Messenger's pending out-bubbles live HERE in the parent (never in MessengerBox — it
// only emits a lifecycle keyed by a client token). Reconciled against the real thread by
// serverId (the created message name); a content+timestamp consume-once FALLBACK
// covers the echo-before-resolve race (the after_commit realtime reload can render the
// committed row before the create promise resolves, when serverId isn't known yet).
// Render-time HIDE (no key swap → no remount/flicker). A never-matched bubble ages out
// so a hung send can't leave a ghost. Failed sends drop the bubble (composer kept text).
// WhatsApp's bubbles live in composables/threadSends.
const optimisticMsgr = ref([])
const OPT_MAX_AGE = 120000

function _optAdd(list, p) {
  list.value = [...list.value, { ...p, ts: Date.now(), serverId: null }]
  // Timer-driven age-out: a hung send (never matched, never re-rendered in a quiet
  // thread) is dropped from the source ref so it can't ghost or grow the array unbounded.
  const token = p.clientToken
  setTimeout(() => _optDrop(list, token), OPT_MAX_AGE)
}
function _optMarkSent(list, clientToken, serverId) {
  list.value = list.value.map((o) =>
    o.clientToken === clientToken ? { ...o, serverId } : o,
  )
}
function _optDrop(list, clientToken) {
  list.value = list.value.filter((o) => o.clientToken !== clientToken)
}
function _tsMs(t) {
  return t ? new Date(String(t).replace(' ', 'T')).getTime() : 0
}
// Survivors = optimistic bubbles with no matching real row yet. Match by serverId
// (deterministic) OR — for the echo-before-resolve race where serverId isn't known yet
// — by an out row with the SAME content whose id is NEW (absent from the snapshot taken
// at send time). The id-snapshot is timezone-proof (no clock compare across browser/site
// tz) and precise: it can only match a row that appeared AFTER the send. consume-once so
// two identical messages can't both collapse onto the same real row.
function _reconcile(optimistic, real, { idOf, contentOf, attachOf, isOut }) {
  const now = Date.now()
  const consumed = new Set()
  const survivors = []
  for (const o of optimistic) {
    if (now - o.ts > OPT_MAX_AGE) continue
    let i = -1
    if (o.serverId)
      i = real.findIndex(
        (r, idx) => !consumed.has(idx) && idOf(r) === o.serverId,
      )
    if (i < 0) {
      i = real.findIndex(
        (r, idx) =>
          !consumed.has(idx) &&
          isOut(r) &&
          !o.knownIds.has(idOf(r)) &&
          (contentOf(r) || '') === (o.content || '') &&
          (attachOf(r) || '') === (o.attach || ''),
      )
    }
    if (i >= 0) consumed.add(i)
    else survivors.push(o)
  }
  return survivors
}

// The WhatsApp bubbles this conversation is sending, and the ones that wait on this
// device, in the order they were sent. On a multi-contact deal each
// contact is its own chat tab (filteredWhatsappMessages): a bubble belongs ONLY to
// the contact it was sent to. One whose row is on screen already stays hidden.
const pendingWa = computed(() => {
  const list = [
    ...waitingSends(sendKey.value),
    ...pendingSends(sendKey.value),
  ].sort((a, b) => a._ts - b._ts)
  if (!list.length) return list
  const multi = (whatsappContacts.data || []).length > 1
  const phone = String(activeWhatsappContact.value?.phone || '')
  const target = phone.replace(/\D/g, '')
  return list.filter((o) => {
    if (o._hidden) return false
    if (!multi || !target) return true
    if (isUserId(phone) || isUserId(o.to)) return o.to === phone
    const t = String(o.to || '').replace(/\D/g, '')
    return !t || t.endsWith(target) || target.endsWith(t)
  })
})
// Its own send shows at once: the thread goes to the new bubble in the next frame,
// and to a bubble that just said it did not go out.
function toOwnSend(state = '') {
  nextTick(() => {
    const e = [...ownActivities()].filter(
      (el) => !state || el.dataset.estado === state,
    )
    const el = e[e.length - 1]
    if (el) scrollWithin(el, { block: 'end', behavior: 'instant' })
  })
}
watch(
  () => pendingWa.value.length,
  (count, before) => count > before && toOwnSend(),
)
watch(
  () => pendingWa.value.filter((b) => b._failed).length,
  (failed, before) => failed > before && toOwnSend('fallo'),
)
// «Editar» on a bubble that did not go out: its words go back to the composer.
function editSend(bubble) {
  if (bubble._outbox) discardOutbox(bubble.name)
  else discardSend(bubble)
  whatsappBox.value?.restore?.(bubble)
}

// The composer's note or comment (WhatsAppBox): on the thread at the tap, then the
// saved row in the activities in its place, or kept with the reason when it was
// refused. With nothing to show (a document sent by another channel) the activities
// are read again.
function onComposerActivity(change) {
  if (!change?.saving) return all_activities.reload()
  const { kind } = change
  const row = pendingAtEnd(kind, change.row)
  putComposerRow(row.name, row)
  // a comment lands at the end of the thread; a note is pinned on top
  if (kind === 'comment') toOwnSend('guardando')
  change.saving.then(
    (saved) => {
      putSavedRow(kind, saved)
      putComposerRow(row.name, null)
    },
    (error) => {
      putComposerRow(row.name, {
        ...row,
        _pending: false,
        _failed: true,
        _reason: error?.reason || '',
        _lost: !!error?.lost,
      })
      if (kind === 'comment') toOwnSend('fallo')
    },
  )
}
function putComposerRow(name, row) {
  const rest = composerRows.value.filter((r) => r.name !== name)
  composerRows.value = row ? [...rest, row] : rest
}
// The saved row joins the activities until the next read brings it.
function putSavedRow(kind, row) {
  const data = all_activities.data || {
    versions: [],
    calls: [],
    notes: [],
    tasks: [],
    attachments: [],
  }
  const key = kind === 'comment' ? 'versions' : 'notes'
  // a read that came in meanwhile may hold it already
  const rest = (data[key] || []).filter((r) => r.name !== row.name)
  all_activities.data = { ...data, [key]: [...rest, row] }
}
// A pending row sorts after what is on screen, whatever clock the browser keeps.
function pendingAtEnd(kind, row) {
  const field = kind === 'comment' ? 'creation' : 'modified'
  const rows = kind === 'comment' ? sortedThread.value : visibleNotes.value
  const last = rows.reduce(
    (at, r) => (_tsMs(r[field]) > _tsMs(at) ? r[field] : at),
    row[field],
  )
  return { ...row, [field]: last }
}
// «Reintentar» and «Editar» reach the composer for its own note or comment, the
// conversation's sends for a message.
function composerRow(item) {
  return composerRows.value.find((r) => r.name === item?.name && r._failed)
}
function onRetry(item) {
  const row = composerRow(item)
  if (row) return whatsappBox.value?.retryNote?.(row)
  if (item._outbox) return retryOutbox(item.name)
  retrySend(item)
}
function onDiscard(item) {
  if (item._outbox) discardOutbox(item.name)
  else discardSend(item)
}
function onEdit(item) {
  const row = composerRow(item)
  if (!row) return editSend(item)
  putComposerRow(row.name, null)
  whatsappBox.value?.editNote?.(row)
}
// The send store reads this thread again when a send's answer needs it.
let stopReading = null
watch(
  sendKey,
  (key) => {
    stopReading?.()
    stopReading = key
      ? onThreadRead(key, () => {
          if (title.value === 'WhatsApp' && whatsappEnabled.value)
            whatsappMessages.reload()
        })
      : null
  },
  { immediate: true },
)
onBeforeUnmount(() => stopReading?.())
// What could not be read with no signal is read when it returns.
watch(noSignal, (none) => {
  if (none) return
  if (!_document.doc) _document.reload?.()
  if (!all_activities.data) all_activities.reload()
  if (title.value !== 'WhatsApp' || !whatsappEnabled.value) return
  if (!whatsappContacts.data) whatsappContacts.reload()
  whatsappMessages.reload()
})

const optimisticMsgrItems = computed(() =>
  _reconcile(optimisticMsgr.value, messengerMessages.value, {
    idOf: (r) => r.id,
    contentOf: (r) => r.content,
    attachOf: (r) => r.attach,
    isOut: (r) => r.direction === 'out',
  }).map((o) => ({
    id: o.clientToken,
    _optimistic: true,
    channel: 'messenger',
    direction: 'out',
    content: o.content,
    content_type: 'text',
    attach: null,
    timestamp: new Date(o.ts).toISOString(),
  })),
)
// Messenger render list = real thread (time-sorted) + pending bubbles pinned last
// (a just-sent message is always the newest — append after sort, no tz-fragile compare).
const messengerThreadItems = computed(() => {
  const base = [...messengerMessages.value].sort(
    (a, b) => _tsMs(a.timestamp) - _tsMs(b.timestamp),
  )
  return [...base, ...optimisticMsgrItems.value]
})

function onMsgrSending(p) {
  const knownIds = new Set(messengerMessages.value.map((r) => r.id))
  _optAdd(optimisticMsgr, { ...p, knownIds })
}
function onMsgrSent(p) {
  if (p?.clientToken) _optMarkSent(optimisticMsgr, p.clientToken, p.serverId)
  if (addonAvailable.value) messengerThread.reload()
}
function onMsgrFailed(p) {
  _optDrop(optimisticMsgr, p.clientToken)
}

// /cat or 📦 from a composer → open the catalog picker scoped to this conversation.
function onWaCatalog(q) {
  if (!addonAvailable.value) return
  openCatalog(
    {
      reference_doctype: props.doctype,
      reference_name: props.docname,
      channel: 'whatsapp',
      to: activeWhatsappContact.value?.phone || doc.value.mobile_no,
      whatsapp_account:
        activeWhatsappContact.value?.whatsapp_account || undefined,
      customer_name: catalogCustomerName(),
    },
    q,
  )
}
// {{nombre}} in a catalog template: the person's first name when the record has one.
function catalogCustomerName() {
  return doc.value?.first_name || doc.value?.lead_name || ''
}
function onMsgrCatalog(q) {
  if (!addonAvailable.value) return
  openCatalog(
    {
      reference_doctype: props.doctype,
      reference_name: props.docname,
      channel: 'messenger',
      to: null,
      customer_name: catalogCustomerName(),
    },
    q,
  )
}
function onCatalogSent() {
  if (whatsappEnabled.value) whatsappMessages.reload()
  if (addonAvailable.value) messengerThread.reload()
}

// A deal/lead can carry BOTH WhatsApp and Messenger threads (and more channels
// later). Expose every channel that has messages as a tab instead of the old
// binary messenger-only swap. `channels` is the single source of truth — append
// to it (SMS, Instagram, …) and the strip + content + composer follow.
const channels = computed(() => {
  const out = []
  const wa = whatsappMessages.data || []
  if (wa.length)
    out.push({
      id: 'whatsapp',
      label: 'WhatsApp',
      color: '#25d366',
      count: wa.length,
      ts: wa[wa.length - 1]?.creation,
    })
  const mm = messengerMessages.value
  if (mm.length)
    out.push({
      id: 'messenger',
      label: 'Messenger',
      color: '#0084ff',
      count: mm.length,
      ts: mm[mm.length - 1]?.timestamp || mm[mm.length - 1]?.creation,
    })
  return out
})
const availableChannels = computed(() => channels.value)
const activeChannelTab = ref('whatsapp')
const userPickedTab = ref(false) // honor an explicit click; otherwise auto-follow latest
function selectChannelTab(id) {
  activeChannelTab.value = id
  userPickedTab.value = true
}
// New conversation → forget the explicit pick so the next one auto-defaults.
watch(
  () => props.docname,
  () => {
    userPickedTab.value = false
  },
)
// Auto-select the channel with the LATEST message — and keep re-evaluating as
// threads load in (WhatsApp + Messenger fetch independently, so the first to land
// must not pin the tab). An explicit user click freezes the choice until the
// conversation changes.
watch(
  channels,
  (chs) => {
    if (!chs.length) {
      activeChannelTab.value = 'whatsapp'
      return
    }
    if (userPickedTab.value && chs.some((c) => c.id === activeChannelTab.value))
      return
    const latest = [...chs].sort(
      (a, b) => new Date(b.ts || 0) - new Date(a.ts || 0),
    )[0]
    activeChannelTab.value = latest?.id || chs[0].id
  },
  { immediate: true },
)
// Load the messenger thread whenever the conversation tab is shown.
watch(
  () => [title.value, props.docname, addonAvailable.value],
  () => {
    const name = props.docname
    if (addonAvailable.value && title.value === 'WhatsApp' && name)
      // after the WhatsApp messages (utils/threadGate)
      afterThread(() => name === props.docname && messengerThread.fetch())
  },
  { immediate: true },
)
function onMessengerRealtime(data) {
  const ref = data?.reference_name || data?.deal
  if (addonAvailable.value && ref === props.docname) messengerThread.reload()
}

// Single-message realtime fetch: replaces a full-thread reload on every insert
// with one scoped row read, preserving object identity of all unchanged bubbles.
const _fetchingWa = new Set()
async function fetchSingleWhatsappMessage(
  name,
  { scrollIfNew = false, isIncoming = false } = {},
) {
  if (!name || _fetchingWa.has(name)) return
  _fetchingWa.add(name)
  const docnameAtCall = props.docname
  const doctypeAtCall = props.doctype
  const wasAtBottom = _waAtBottom()
  try {
    const row = await call('crm.api.whatsapp.get_whatsapp_message', { name })
    if (
      !row ||
      !row.name ||
      props.docname !== docnameAtCall ||
      props.doctype !== doctypeAtCall
    )
      return
    const current = Array.isArray(whatsappMessages.data)
      ? whatsappMessages.data
      : []
    const idx = current.findIndex((r) => r.name === row.name)
    let next
    if (idx >= 0) {
      if (sameRow(current[idx], row)) {
        next = current
      } else {
        next = current.slice()
        next[idx] = row
      }
    } else {
      const last = current[current.length - 1]
      if (!last || _tsMs(row.creation) >= _tsMs(last.creation)) {
        next = [...current, row]
      } else {
        next = sortByCreation([...current, row])
      }
    }
    if (next !== current) whatsappMessages.data = next
    // Pass startedAt=0: this is a single-row patch, not a full-thread snapshot,
    // so concurrent sends still in flight stay visible until their own row lands.
    threadSeen(sendKey.value, whatsappMessages.data || [], 0)
    if (
      addonAvailable.value &&
      unifiedThread.value &&
      Array.isArray(unifiedMessages.data)
    ) {
      const uCur = unifiedMessages.data
      const uIdx = uCur.findIndex((r) => r.name === row.name)
      const uRow = { ...row, _is_active_ref: true }
      if (uIdx >= 0) {
        const uNext = uCur.slice()
        uNext[uIdx] = uRow
        unifiedMessages.data = uNext
      } else {
        unifiedMessages.data = [...uCur, uRow]
      }
    }
    if (scrollIfNew && idx < 0 && (wasAtBottom || !isIncoming)) {
      nextTick(() => scroll())
    }
  } catch (error) {
    // Only fall back to a full reload if the backend lacks get_whatsapp_message.
    const missing =
      error?.httpStatus === 404 ||
      error?.exc_type === 'AttributeError' ||
      /not whitelisted|has no attribute/i.test(errorText(error, ''))
    if (missing) {
      if (!wasAtBottom) _waSuppressScroll = true
      whatsappMessages.reload()
    }
  } finally {
    _fetchingWa.delete(name)
  }
}

function patchWhatsappStatusInPlace(name, status) {
  if (!name || !status) return false
  const current = Array.isArray(whatsappMessages.data)
    ? whatsappMessages.data
    : []
  const idx = current.findIndex((r) => r.name === name)
  if (idx === -1) return false
  if (current[idx].status !== status) {
    const next = current.slice()
    next[idx] = { ...current[idx], status }
    whatsappMessages.data = next
  }
  if (
    addonAvailable.value &&
    unifiedThread.value &&
    Array.isArray(unifiedMessages.data)
  ) {
    const uCur = unifiedMessages.data
    const uIdx = uCur.findIndex((r) => r.name === name)
    if (uIdx >= 0 && uCur[uIdx].status !== status) {
      const uNext = uCur.slice()
      uNext[uIdx] = { ...uCur[uIdx], status }
      unifiedMessages.data = uNext
    }
  }
  return true
}

// Named handler so off() removes ONLY this instance's listener. The previous
// blanket `$socket.off('whatsapp_message')` removed every listener for the event
// — so switching deals (each remount) silently killed realtime for sibling
// subscribers (the inbox queue, other Activities), and inbound messages stopped
// refreshing until a full reload (F5).
function onWhatsappRealtime(data) {
  if (!whatsappEnabled.value || !data) return
  if (
    data.reference_doctype !== props.doctype ||
    data.reference_name !== props.docname
  )
    return
  // Legacy payload without a message id: fall back to the full thread reload.
  if (!data.name) {
    if (!_waAtBottom()) _waSuppressScroll = true
    whatsappMessages.reload()
    if (addonAvailable.value && unifiedThread.value) unifiedMessages.reload()
    if (addonAvailable.value && props.docname) catalogSuggest.reload()
    return
  }
  // Status-only update (sent/delivered/read): patch the bubble in place with zero reads.
  // Failed/unknown states fetch the single row to populate failure_reason; a missing
  // row (dropped insert or out-of-order status) also self-heals with one row fetch.
  if (data.inserted === false) {
    if (
      !['failed', 'unknown'].includes(data.status) &&
      patchWhatsappStatusInPlace(data.name, data.status)
    ) {
      return
    }
    const alreadyThere = (whatsappMessages.data || []).some(
      (r) => r.name === data.name,
    )
    fetchSingleWhatsappMessage(data.name, {
      scrollIfNew: !alreadyThere,
      isIncoming: data.type === 'Incoming',
    })
    return
  }
  // Inserted message: fetch only that one row and append it.
  fetchSingleWhatsappMessage(data.name, {
    scrollIfNew: true,
    isIncoming: data.type === 'Incoming',
  })
  // Catalog suggestions only react to new customer messages, never own sends/ticks.
  if (addonAvailable.value && props.docname && data.type === 'Incoming')
    catalogSuggest.reload()
}

// «Ver el mensaje nuevo» (Resolver refused because the customer wrote meanwhile): load
// the newest messages even when the realtime event was missed, and scroll to them.
function onThreadReload(event) {
  const { doctype, name } = event?.detail || {}
  if (doctype !== props.doctype || name !== props.docname) return
  if (whatsappEnabled.value) whatsappMessages.reload()
  if (addonAvailable.value && unifiedThread.value) unifiedMessages.reload()
  if (addonAvailable.value) messengerThread.reload()
}

onBeforeUnmount(() => {
  $socket.off('whatsapp_message', onWhatsappRealtime)
  $socket.off('whatsapp_status', onWhatsappRealtime)
  $socket.off('messenger_message', onMessengerRealtime)
  $socket.off('doco_marketing:thread_update', onMessengerRealtime)
  $socket.off('docinfo_update', handleDocinfoUpdate)
  $socket.emit('doc_unsubscribe', props.doctype, props.docname)
  window.removeEventListener(THREAD_RELOAD, onThreadReload)
})

onMounted(() => {
  window.addEventListener(THREAD_RELOAD, onThreadReload)
  $socket.on('whatsapp_message', onWhatsappRealtime)
  // delivery-receipt updates (sent→delivered→read) so the ✓/✓✓ refresh live
  $socket.on('whatsapp_status', onWhatsappRealtime)
  // Messenger inbound (webhook → publish_thread_update) + our own sends
  $socket.on('messenger_message', onMessengerRealtime)
  $socket.on('doco_marketing:thread_update', onMessengerRealtime)
  $socket.emit('doc_subscribe', props.doctype, props.docname)
  $socket.on('docinfo_update', handleDocinfoUpdate)

  nextTick(() => {
    const hash = route.hash.slice(1) || null
    let tabNames = props.tabs?.map((tab) => tab.name)
    if (!tabNames?.includes(hash)) {
      scroll(hash)
    }
  })
})

function handleDocinfoUpdate({ doc, key }) {
  if (key !== 'comments') return
  if (doc.reference_doctype !== props.doctype) return
  if (doc.reference_name !== props.docname) return

  all_activities.reload()
  _document.reload()
}

// Step 1: open the review panel in the composer (no send yet) — from a quick chip
// or the template selector modal. Step 2: confirmSendTemplate fires the real,
// still-compliant template with the reviewed/edited variable values (body_param).
const reviewTemplate = ref(null)
const templateSending = ref(false)

function openTemplateReview(template) {
  showWhatsappTemplates.value = false
  reviewTemplate.value = template
}

function confirmSendTemplate({ template, body_param }) {
  templateSending.value = true
  capture('send_whatsapp_template', { doctype: props.doctype })
  createResource({
    url: 'crm.api.whatsapp.send_whatsapp_template',
    params: {
      reference_doctype: props.doctype,
      reference_name: props.docname,
      to: activeWhatsappContact.value?.phone || doc.value.mobile_no,
      whatsapp_account:
        activeWhatsappContact.value?.whatsapp_account || undefined,
      template,
      body_param: body_param ? JSON.stringify(body_param) : undefined,
    },
    auto: true,
    onError: (error) => {
      templateSending.value = false
      toast.error(error.messages?.[0] || __('Failed to send WhatsApp template'))
    },
    onSuccess: (name) => {
      templateSending.value = false
      reviewTemplate.value = null
      if (typeof name === 'string' && name)
        fetchSingleWhatsappMessage(name, { scrollIfNew: true })
      else whatsappMessages.reload()
    },
  })
}

const replyMessage = ref({})

function get_activities() {
  if (!all_activities.data?.versions) return []
  if (!all_activities.data?.calls.length)
    return all_activities.data.versions || []
  return [...all_activities.data.versions, ...all_activities.data.calls]
}

const activities = computed(() => {
  let _activities = []
  if (title.value == 'Activity') {
    _activities = get_activities()
  } else if (title.value == 'Emails') {
    if (!all_activities.data?.versions) return []
    _activities = all_activities.data.versions.filter(
      (activity) => activity.activity_type === 'communication',
    )
  } else if (title.value == 'Comments') {
    if (!all_activities.data?.versions) return []
    _activities = all_activities.data.versions.filter(
      (activity) => activity.activity_type === 'comment',
    )
  } else if (title.value == 'Calls') {
    if (!all_activities.data?.calls) return []
    return sortByCreation(all_activities.data.calls, isNewestFirst.value)
  } else if (title.value == 'Tasks') {
    if (!all_activities.data?.tasks) return []
    return sortByModified(all_activities.data.tasks)
  } else if (title.value == 'Notes') {
    if (!all_activities.data?.notes) return []
    return sortByModified(all_activities.data.notes)
  } else if (title.value == 'Attachments') {
    if (!all_activities.data?.attachments) return []
    return sortByModified(all_activities.data.attachments)
  }

  _activities.forEach((activity) => {
    activity.icon = timelineIcon(activity.activity_type, activity.is_lead)

    if (
      activity.activity_type == 'incoming_call' ||
      activity.activity_type == 'outgoing_call' ||
      activity.activity_type == 'communication'
    )
      return

    update_activities_details(activity)

    if (activity.other_versions) {
      activity.show_others = false
      activity.other_versions.forEach((other_version) => {
        update_activities_details(other_version)
      })
    }
  })
  return sortByCreation(_activities, isNewestFirst.value)
})

function sortByCreation(list, newestFirst = false) {
  // Direction comes from the comparator operand order (like sortByModified),
  // not .reverse(). A consistent comparator keeps .sort() idempotent, so
  // sorting the reactive array in place doesn't re-trigger this computed.
  return list.sort((a, b) =>
    newestFirst
      ? new Date(b.creation) - new Date(a.creation)
      : new Date(a.creation) - new Date(b.creation),
  )
}
function sortByModified(list) {
  return list.sort((b, a) => new Date(a.modified) - new Date(b.modified))
}

function update_activities_details(activity) {
  activity.owner_name = getUser(activity.owner).full_name
  activity.type = ''
  activity.value = ''
  activity.to = ''

  if (activity.activity_type == 'creation') {
    activity.type = activity.data
  } else if (activity.activity_type == 'added') {
    activity.type = 'added'
    activity.value = 'as'
  } else if (activity.activity_type == 'removed') {
    activity.type = 'removed'
    activity.value = 'value'
  } else if (activity.activity_type == 'changed') {
    activity.type = 'changed'
    if (!activity.data?.values_withheld) {
      activity.value = 'from'
      activity.to = 'to'
    }
  }
}

const top = computed(() => {
  if (['Activity', 'Emails', 'Comments'].includes(title.value)) {
    return '32.3%'
  }
  return '30%'
})

const emptyText = computed(() => {
  let text = __('No Activities Found')
  if (title.value == 'Emails') {
    text = __('No Emails Found')
  } else if (title.value == 'Comments') {
    text = __('No Comments Found')
  } else if (title.value == 'Data') {
    text = __('No Data Fields Added Yet')
  } else if (title.value == 'Calls') {
    text = __('No Call History')
  } else if (title.value == 'Notes') {
    text = __('No Notes Found')
  } else if (title.value == 'Tasks') {
    text = __('No Tasks Found')
  } else if (title.value == 'Attachments') {
    text = __('No Attachments Found')
  } else if (title.value == 'WhatsApp' && whatsappManual.value) {
    text = __('WhatsApp desde tu dispositivo')
  } else if (title.value == 'WhatsApp') {
    text = __('No WhatsApp Messages Found')
  }
  return text
})

const emptyTextDescription = computed(() => {
  let description = __(
    'There are no activities to display here. Go ahead and make some changes.',
  )
  if (title.value == 'Emails') {
    description = __(
      'No emails found in your inbox. New messages will appear here soon.',
    )
  } else if (title.value == 'Comments') {
    description = __('Be the first to add one.')
  } else if (title.value == 'Data') {
    description = __('No data fields have been added yet.')
  } else if (title.value == 'Calls') {
    description = __(
      'No recent calls to display. Log a call or call someone now!',
    )
  } else if (title.value == 'Notes') {
    description = __(
      'Nothing here for now. Add a note to keep track of things.',
    )
  } else if (title.value == 'Tasks') {
    description = __(
      'Nothing to do at the moment. Start organizing by adding one here.',
    )
  } else if (title.value == 'Attachments') {
    description = __(
      'No files have been attached yet. Upload files to see them here.',
    )
  } else if (title.value == 'WhatsApp' && whatsappManual.value) {
    description = __(
      'Cada vez que abres WhatsApp desde aquí queda registrado en Actividad, sin confirmar el envío.',
    )
  } else if (title.value == 'WhatsApp') {
    description = __('Start a conversation now!')
  }
  return description
})

const emptyTextIcon = computed(() => {
  let icon = ActivityIcon
  if (title.value == 'Emails') {
    icon = EmailIcon
  } else if (title.value == 'Comments') {
    icon = CommentIcon
  } else if (title.value == 'Data') {
    icon = DetailsIcon
  } else if (title.value == 'Calls') {
    icon = PhoneIcon
  } else if (title.value == 'Notes') {
    icon = NoteIcon
  } else if (title.value == 'Tasks') {
    icon = TaskIcon
  } else if (title.value == 'Attachments') {
    icon = AttachmentIcon
  } else if (title.value == 'WhatsApp') {
    icon = WhatsAppIcon
  }
  return h(icon, { class: 'text-ink-gray-4' })
})

function timelineIcon(activity_type, is_lead) {
  let icon
  switch (activity_type) {
    case 'creation':
      icon = is_lead ? LeadsIcon : DealsIcon
      break
    case 'deal':
      icon = DealsIcon
      break
    case 'comment':
      icon = CommentIcon
      break
    case 'event':
      icon = CalendarIcon
      break
    case 'incoming_call':
      icon = InboundCallIcon
      break
    case 'outgoing_call':
      icon = OutboundCallIcon
      break
    case 'attachment_log':
      icon = AttachmentIcon
      break
    default:
      icon = DotIcon
  }

  return markRaw(icon)
}

const emailBox = ref(null)
const whatsappBox = ref(null)

watch([reload, reload_email], ([reload_value, reload_email_value]) => {
  if (reload_value || reload_email_value) {
    all_activities.reload()
    _document.reload()
    reload.value = false
    reload_email.value = false
  }
})

// This list's own entries: the Bandeja keeps a conversation and an Actividad
// (each an Activities) mounted side by side, so a page-wide lookup found the
// other one's last entry.
const listRef = ref(null)
function ownActivities() {
  const root = listRef.value?.$el ?? listRef.value
  return root?.querySelectorAll ? root.querySelectorAll('.activity') : []
}
// The newest entry at once, for a list that mounted hidden (the Bandeja warms
// a deal's conversation behind its Resumen) and has just been shown.
function toLatest() {
  const e = ownActivities()
  const el = isNewestFirst.value ? e[0] : e[e.length - 1]
  if (el)
    scrollWithin(el, {
      block: isNewestFirst.value ? 'start' : 'end',
      behavior: 'instant',
    })
}

// One pending scroll at a time, dropped with the component: a timer that
// outlived it scrolled a list that was gone (and threw where no document was).
let scrollTimer = null
onBeforeUnmount(() => clearTimeout(scrollTimer))
function scroll(hash) {
  if (['tasks', 'notes', 'events'].includes(route.hash?.slice(1))) return
  clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => {
    let el
    if (!hash) {
      const e = ownActivities()
      el = isNewestFirst.value ? e[0] : e[e.length - 1]
    } else {
      el = document.getElementById(hash)
    }
    if (el && !useElementVisibility(el).value) {
      // Only the activity list scrolls: scrollIntoView also moved the shell's
      // page and the document, lifting the whole inbox off the screen. The
      // latest of an oldest-first list shows its end, as a chat does.
      scrollWithin(el, { block: hash || isNewestFirst.value ? 'start' : 'end' })
      el.focus({ preventScroll: true })
    }
  }, 500)
}

// A pane kept mounted (the Bandeja's tabs) refreshes quietly when it shows again.
function refresh() {
  all_activities.reload()
  if (title.value === 'WhatsApp' && whatsappEnabled.value)
    whatsappMessages.reload()
}

// Whether «Enviar plantilla» applies here (the Bandeja's bar shows it instead of
// this component's header): a WhatsApp API thread, not a Messenger one.
const canSendTemplate = computed(
  () =>
    title.value === 'WhatsApp' &&
    whatsappEnabled.value &&
    !whatsappManual.value &&
    activeChannelTab.value !== 'messenger',
)

defineExpose({
  emailBox,
  all_activities,
  changeTabTo,
  refresh,
  canSendTemplate,
  toLatest,
})
</script>
