<template>
  <!-- The one live comparison: the verdict, then each product at each supplier.
       A table where its columns have room, a list of offers where they do not. -->
  <section :aria-label="__('Comparison', null, 'Proveedores')" data-comparacion>
    <p class="text-md font-medium leading-snug text-ink-gray-9">
      {{ data.por_que }}
    </p>
    <p
      v-if="data.pasa_del_tope"
      class="mt-1 text-sm font-medium text-ink-red-7"
      role="alert"
    >
      {{ __('Over the budget') }}
    </p>
    <div ref="box" class="mt-3">
      <table v-if="roomy" class="w-full text-left text-sm">
        <thead>
          <tr class="text-ink-gray-7">
            <th class="py-1.5 pr-3 font-medium">
              {{ __('Product', null, 'Proveedores') }}
            </th>
            <th
              v-for="c in data.columnas"
              :key="c.supplier"
              class="px-2 py-1.5 text-right font-medium"
            >
              {{ c.nombre }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in data.renglones"
            :key="row.linea"
            class="border-t border-outline-gray-1 align-top"
          >
            <th scope="row" class="py-2 pr-3 font-normal text-ink-gray-9">
              <span class="num">{{ qty(row.cantidad) }}</span>
              {{ row.descripcion }}
            </th>
            <td
              v-for="c in data.columnas"
              :key="c.supplier"
              class="px-1 py-1 text-right"
            >
              <Oferta :offer="row.ofertas[c.supplier]" :currency="currency" />
            </td>
          </tr>
          <tr class="border-t border-outline-gray-1 text-ink-gray-7">
            <th scope="row" class="py-2 pr-3 font-normal">
              {{ __('Shipping', null, 'Proveedores') }}
            </th>
            <td
              v-for="c in data.columnas"
              :key="c.supplier"
              class="num px-3 py-2 text-right"
            >
              {{ shipping(c) }}
            </td>
          </tr>
        </tbody>
      </table>
      <ul v-else class="space-y-3">
        <li v-for="row in data.renglones" :key="row.linea">
          <p class="text-sm font-medium text-ink-gray-9">
            <span class="num">{{ qty(row.cantidad) }}</span>
            {{ row.descripcion }}
          </p>
          <ul class="mt-1 space-y-1">
            <li
              v-for="c in offered(row)"
              :key="c.supplier"
              class="flex items-start justify-between gap-3 text-sm"
            >
              <span class="min-w-0 pt-1.5 text-ink-gray-7">
                {{ c.nombre }}
                <span class="block text-ink-gray-6">{{
                  c.envio === null
                    ? __('shipping not said')
                    : c.envio
                      ? __('shipping {0}', [shipping(c)])
                      : __('free shipping')
                }}</span>
              </span>
              <Oferta :offer="row.ofertas[c.supplier]" :currency="currency" />
            </li>
          </ul>
        </li>
      </ul>
    </div>
    <ul
      v-if="data.avisos.length || data.sin_nadie.length"
      class="mt-3 space-y-1 text-sm text-ink-gray-7"
    >
      <li v-for="name in data.sin_nadie" :key="name">
        {{ __('Nobody has {0}', [name]) }}
      </li>
      <li v-for="warning in data.avisos" :key="warning">{{ warning }}</li>
    </ul>
  </section>
</template>
<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Oferta from './OfertaProveedor.vue'
import { money, qty } from '@/composables/useCompras'

const props = defineProps({
  data: { type: Object, required: true },
  currency: { type: String, default: '' },
})
const box = ref(null)
const roomy = ref(false)
let watcher = null
onMounted(() => {
  const measure = () => {
    const width = box.value?.clientWidth || 0
    roomy.value = width >= 220 + props.data.columnas.length * 132
  }
  measure()
  watcher = new ResizeObserver(measure)
  watcher.observe(box.value)
})
onBeforeUnmount(() => watcher?.disconnect())

const offered = (row) =>
  props.data.columnas.filter((c) => row.ofertas[c.supplier])
const shipping = (c) =>
  c.envio === null
    ? __('Not said', null, 'Proveedores')
    : c.envio
      ? money(c.envio, props.currency)
      : __('Free', null, 'Proveedores')
</script>
