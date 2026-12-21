<template>
  <div class="flex h-full flex-col gap-6 p-6 text-ink-gray-8">
    <!-- Header -->
    <div class="flex justify-between px-2 pt-2">
      <div class="flex flex-col gap-1 w-9/12">
        <h2 class="flex gap-2 text-2xl-semibold leading-none h-5">
          {{ __('Users') }}
        </h2>
        <p class="text-p-base text-ink-gray-6">
          {{
            __(
              'Manage CRM users by adding or inviting them, and assign roles to control their access and permissions',
            )
          }}
        </p>
      </div>
      <div class="flex item-center space-x-2 w-3/12 justify-end">
        <Dropdown
          :options="[
            {
              label: __('Add Existing User'),
              onClick: () => (showAddExistingModal = true),
            },
            {
              label: __('Invite New User'),
              onClick: () => (activeSettingsPage = 'Invite User'),
            },
          ]"
          :button="{
            label: __('New'),
            iconLeft: LucidePlus,
            variant: 'solid',
          }"
          align="end"
        />
      </div>
    </div>

    <!-- loading state -->
    <div v-if="users.loading" class="flex mt-28 justify-between w-full h-full">
      <Button
        :loading="users.loading"
        variant="ghost"
        class="w-full"
        size="2xl"
      />
    </div>

    <!-- Empty State -->
    <EmptyState
      v-if="!users.loading && users.data?.crmUsers?.length == 1"
      name="Users"
      :description="__('Add one to get started.')"
      icon="user"
    />

    <!-- Users List -->
    <div
      v-if="!users.loading && users.data?.crmUsers?.length > 1"
      class="flex flex-col overflow-hidden"
    >
      <div
        v-if="users.data?.crmUsers?.length > 10"
        class="flex items-center gap-2 mb-4 px-2 pt-0.5"
      >
        <TextInput
          ref="searchRef"
          v-model="search"
          :placeholder="__('Search User')"
          class="w-full"
          :debounce="300"
        >
          <template #prefix>
            <span
              class="lucide-search h-4 w-4 text-ink-gray-6"
              aria-hidden="true"
            />
          </template>
        </TextInput>
        <Select
          v-model="currentRole"
          class="shrink-0"
          :options="[
            { label: __('All'), value: 'All' },
            { label: __('Admin'), value: 'System Manager' },
            { label: __('Manager'), value: 'Sales Manager' },
            { label: __('Sales User'), value: 'Sales User' },
          ]"
        />
      </div>
      <ul class="divide-y divide-outline-elevation-2 overflow-y-auto px-2">
        <template v-for="user in usersList" :key="user.name">
          <li
            class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2"
          >
            <div class="flex min-w-0 items-center">
              <Avatar
                :image="user.user_image"
                :label="user.full_name"
                size="xl"
              />
              <div class="ml-3 flex min-w-0 flex-col">
                <div class="flex items-center text-p-base text-ink-gray-8">
                  {{ user.full_name }}
                </div>
                <div class="truncate text-p-sm text-ink-gray-5">
                  {{ user.name }}
                </div>
                <div
                  v-if="hiddenCount(user)"
                  class="text-p-sm text-ink-gray-6"
                  data-testid="hidden-modules"
                >
                  {{
                    hiddenCount(user) === 1
                      ? __("Doesn't see 1 module you see")
                      : __("Doesn't see {0} modules you see", [
                          hiddenCount(user),
                        ])
                  }}
                </div>
              </div>
            </div>
            <div class="ml-auto flex flex-row-reverse items-center gap-2">
              <Dropdown
                :options="getMoreOptions(user)"
                :button="{
                  icon: LucideEllipsis,
                  onblur: (e) => {
                    e.stopPropagation()
                    confirmRemove = false
                  },
                }"
                align="end"
              />
              <Tooltip
                v-if="isManager() && user.role == 'System Manager'"
                :text="__('Cannot change role of user with Admin access')"
              >
                <Button :label="__('Admin')" icon-left="lucide-shield" />
              </Tooltip>
              <Dropdown
                v-else
                :options="getDropdownOptions(user)"
                :button="{
                  label: roleMap[user.role],
                  iconRight: LucideChevronDown,
                  iconLeft:
                    user.role === 'System Manager'
                      ? LucideShield
                      : user.role === 'Sales Manager'
                        ? LucideBriefcase
                        : LucideUserCheck,
                }"
                align="end"
              />
            </div>
          </li>
        </template>
        <!-- Load More Button -->
        <div
          v-if="!users.loading && users.hasNextPage"
          class="flex justify-center"
        >
          <Button
            class="mt-3.5 p-2"
            :loading="users.loading"
            :label="__('Load More')"
            icon-left="lucide-refresh-cw"
            @click="() => users.next()"
          />
        </div>
      </ul>
    </div>
  </div>
  <AddExistingUserModal
    v-if="showAddExistingModal"
    v-model="showAddExistingModal"
  />
</template>

<script setup>
import AddExistingUserModal from '@/components/Modals/AddExistingUserModal.vue'
import EmptyState from '@/components/ListViews/EmptyState.vue'
import { activeSettingsPage } from '@/composables/settings'
import { usersStore } from '@/stores/users'
import { DropdownOption, TemplateOption } from '@/utils'
import { errorText } from '@/utils/errorText'
import {
  Dropdown,
  Avatar,
  TextInput,
  toast,
  call,
  createResource,
  Tooltip,
  Select,
} from 'frappe-ui'
import { ref, computed, onMounted, watch } from 'vue'
import { ConfirmDelete } from '../../utils'
import LucidePlus from '~icons/lucide/plus'
import LucideEllipsis from '~icons/lucide/ellipsis'
import LucideChevronDown from '~icons/lucide/chevron-down'
import LucideShield from '~icons/lucide/shield'
import LucideBriefcase from '~icons/lucide/briefcase'
import LucideUserCheck from '~icons/lucide/user-check'

const { users, isAdmin, isManager } = usersStore()

const hiddenModules = createResource({
  url: 'crm.api.user.hidden_modules',
  auto: isAdmin(),
})
watch(
  () => users.data,
  () => isAdmin() && hiddenModules.reload(),
)
const hiddenCount = (user) => hiddenModules.data?.[user.name] || 0

const showAddExistingModal = ref(false)
const searchRef = ref(null)
const search = ref('')
const currentRole = ref('All')

const roleMap = {
  'System Manager': __('Admin'),
  'Sales Manager': __('Manager'),
  'Sales User': __('Sales User'),
}

const usersList = computed(() => {
  let filteredUsers =
    users.data?.crmUsers?.filter((user) => user.name !== 'Administrator') || []

  return filteredUsers
    .filter(
      (user) =>
        user.name?.includes(search.value) ||
        user.full_name?.includes(search.value),
    )
    .filter((user) => {
      if (currentRole.value === 'All') return true
      return user.role === currentRole.value
    })
})

const confirmRemove = ref(false)

function getMoreOptions(user) {
  return [
    {
      label: __('Show the modules you see'),
      component: (props) =>
        TemplateOption({
          option: __('Show the modules you see'),
          icon: 'eye',
          active: props.active,
          onClick: () => showMyModules(user),
        }),
      condition: () => isAdmin() && hiddenCount(user) > 0,
    },
    ...ConfirmDelete({
      onConfirmDelete: () => removeUser(user),
      isConfirmingDelete: confirmRemove,
      label: __('Remove'),
    }),
  ]
}

function getDropdownOptions(user) {
  let options = [
    {
      label: __('Admin'),
      component: () =>
        DropdownOption({
          option: __('Admin'),
          icon: 'shield',
          selected: user.role === 'System Manager',
        }),
      onClick: () => updateRole(user, 'System Manager'),
      condition: () => isAdmin(),
    },
    {
      label: __('Manager'),
      component: () =>
        DropdownOption({
          option: __('Manager'),
          icon: 'briefcase',
          selected: user.role === 'Sales Manager',
        }),
      onClick: () => updateRole(user, 'Sales Manager'),
      condition: () => isAdmin(),
    },
    {
      label: __('Sales User'),
      component: () =>
        DropdownOption({
          option: __('Sales User'),
          icon: 'user-check',
          selected: user.role === 'Sales User',
        }),
      onClick: () => updateRole(user, 'Sales User'),
    },
  ]

  return options.filter((option) =>
    option.condition ? option.condition() : true,
  )
}

function updateRole(user, newRole) {
  if (user.role === newRole) return

  call('crm.api.user.update_user_role', {
    user: user.name,
    new_role: newRole,
  })
    .then(() => {
      toast.success(
        __('{0} has been granted {1} access', [
          user.full_name,
          roleMap[newRole],
        ]),
      )
      users.reload()
    })
    .catch((e) => {
      toast.error(e?.messages?.[0] || __('Something went wrong'))
    })
}

function showMyModules(user) {
  call('crm.api.user.show_my_modules', { user: user.name })
    .then(() => {
      toast.success(__('Showing {0} the modules you see', [user.full_name]))
      hiddenModules.reload()
    })
    .catch((e) => toast.error(errorText(e, __('Something went wrong'))))
}

function removeUser(user) {
  call('crm.api.user.remove_crm_roles_from_user', {
    user: user.name,
  })
    .then(() => {
      toast.success(__('User {0} has been removed', [user.full_name]))
      users.reload()
    })
    .catch((e) => {
      toast.error(e?.messages?.[0] || __('Something went wrong'))
    })
}

onMounted(() => {
  if (searchRef.value) {
    searchRef.value.el.focus()
  }
})
</script>
