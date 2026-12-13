// Display identity only. Routes, app ids, DocTypes and tenant settings stay intact.
// `color` is the product mark's; the shop's own colour is the site palette
// (utils/shellAppearance.js).
export const PRODUCT_IDENTITY = Object.freeze({
  name: 'CRM',
  logo: '/assets/crm/images/logo.svg',
  favicon: '/assets/crm/images/logo.svg',
  color: '#0f6b78',
})

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function imageUrl(value) {
  const url = text(value)
  return /^(\/[^/]|https?:\/\/)/i.test(url) ? url : ''
}

export function resolveProductIdentity(settings = {}) {
  const tenantName = text(settings?.brand_name)
  return {
    name: tenantName || PRODUCT_IDENTITY.name,
    tenantName,
    // An empty tenant logo renders the inline, accessible product mark.
    logo: imageUrl(settings?.brand_logo),
    favicon: imageUrl(settings?.favicon) || PRODUCT_IDENTITY.favicon,
  }
}
