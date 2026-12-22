// Almacén: what it holds leads (AlmacenPanel).
export default {
  panels: [
    {
      key: 'almacen',
      at: 'hero',
      load: () => import('@/components/documentos/almacen/AlmacenPanel.vue'),
    },
  ],
}
