// Muelle bills every shop in Mexican pesos: Boat's account answers carry
// amounts with no currency of their own (`amount_mxn`). This is the platform's
// price list, not the shop's currency; a shop in another currency reads the
// code beside the amount.
export const BILLING_CURRENCY = 'MXN'
