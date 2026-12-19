// What a refusal says, per module: why the worker cannot open it (reason),
// the request «Pedir acceso» copies for the manager (request), and what a
// retry that found nothing new says (missing). One table for the shell's
// blocked page, Not Permitted and Mi cuenta's guard. Its own module, loaded
// with the refusal pane only: the router's entry chunk never carries it.
// Each entry calls __() on literals, so the catalog sees every sentence.
const COPY = {
  agenda: () => ({
    reason: __(
      'The Agenda needs a staff account that may read events. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to the Agenda in Muelle: read permission for Event as a staff account, so I can see and schedule my appointments.',
    ),
  }),
  archivos: () => ({
    reason: __(
      'Archivos needs access to your company’s documents. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Archivos in Muelle (documents of my company) to receive and classify receipts.',
    ),
  }),
  avisos: () => ({
    reason: __(
      'Avisos is for active staff accounts. Ask your manager to make your user an active staff user.',
    ),
    request: __(
      'I need my Muelle user to be an active staff (System User) account to see my Avisos; I want to resume them after the change.',
    ),
    missing: __(
      'Your user is not a staff account yet. Share the request and retry once it is set.',
    ),
  }),
  bancos: () => ({
    reason: __(
      'Bancos is for whoever keeps the books (the owner, the accounts manager or the accountant). Ask the owner to check your user.',
    ),
    request: __(
      'I need access to Bancos in Muelle: read permission for my company’s bank accounts or general ledger.',
    ),
  }),
  cobranza: () => ({
    reason: __(
      'Cobranza needs permission to read sales invoices. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Cobranza: read permission for Sales Invoice so I can follow what customers owe.',
    ),
  }),
  compras: () => ({
    reason: __(
      'Compras needs permission to read purchase orders. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Compras: read permission for Purchase Order so I can follow purchases.',
    ),
  }),
  contactos: () => ({
    reason: __(
      'Contactos needs permission to read contacts, customers or suppliers. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Contactos and read permission on the native records to continue. Please check my create/edit permissions if I need to save data.',
    ),
  }),
  cuenta: () => ({
    title: __('The shop’s plan is for the owner', null, 'Cuenta'),
    reason: __(
      'The owner and whoever holds the «Mi Plan» permission see it. Ask the owner for it.',
      null,
      'Cuenta',
    ),
    request: __(
      'I need the «Mi Plan» permission in Muelle to see and pay the shop’s plan (My account).',
      null,
      'Cuenta',
    ),
    missing: __(
      'You still do not have the «Mi Plan» permission. Share the request and retry once it is set.',
      null,
      'Cuenta',
    ),
    copied: __('Request copied. Share it with the owner.', null, 'Cuenta'),
  }),
  documentos: () => ({
    reason: __(
      'Documentos needs permission to read at least one kind of document (quotes, orders, invoices, purchases or payments). Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Documentos in Muelle: read permission for the sales, purchase or payment documents I work with (for example Sales Invoice).',
    ),
  }),
  efectivo: () => ({
    reason: __(
      'Efectivo is for whoever keeps, carries or checks the shop’s cash. Ask your manager for access to the safe.',
    ),
    request: __(
      'I need access to Efectivo in Muelle: access to my shop’s safe (cash custody).',
    ),
  }),
  encuestas: () => ({
    reason: __(
      'Encuestas needs permission to read customer feedback in your company. Ask the owner to check your user.',
    ),
    request: __(
      'I need access to Encuestas: read permission for Quality Feedback in my company so I can follow up on unhappy customers.',
    ),
  }),
  equipo: () => ({
    reason: __('Equipo is for the owner and the managers.'),
    request: __(
      'I need access to Equipo: my puesto must be Dueño or Encargado so I can follow the team, its shifts and vacations.',
    ),
    missing: __(
      'Your puesto is not Dueño or Encargado yet. Share the request and retry once it is set.',
    ),
  }),
  garantias: () => ({
    reason: __(
      'Garantías needs permission to read warranty cases in your company. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Garantías: read permission for Warranty Claim in my company so I can follow warranty and return cases.',
    ),
  }),
  gastos: () => ({
    reason: __(
      'Gastos needs permission to read supplier bills. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Gastos: read permission for Purchase Invoice so I can follow supplier bills and payments.',
    ),
  }),
  gsm: () => ({
    reason: __(
      'Servidor GSM is for whoever manages the suppliers and their costs. Ask the owner to check your user.',
    ),
    request: __(
      'I need access to Servidor GSM in Muelle: permission to manage the suppliers’ services and their costs.',
    ),
  }),
  hoy: () => ({
    reason: __(
      'Hoy is the start page of team accounts, and your user is not an active team account yet.',
    ),
    request: __(
      'I need to open Hoy in Muelle: please check that my user is an active team account.',
    ),
    missing: __(
      'Your user is not an active team account yet. Share the request and retry once it is set.',
    ),
  }),
  inmobiliaria: () => ({
    reason: __(
      'Inmobiliaria needs permission to read units or one of its work lists. Ask an administrator to check your user.',
    ),
    request: __(
      'I need access to Inmobiliaria in Muelle: read permission for units or my work lists.',
    ),
  }),
  inventario: () => ({
    reason: __(
      'Inventario needs permission to read stock movements or warehouses. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Inventario in Muelle: read permission for Stock Entry and Warehouse in my company.',
    ),
  }),
  manual: () => ({
    reason: __(
      'The shop manual is for team accounts. Ask the owner or your manager to check your user.',
    ),
    request: __(
      'I need to read the shop manual in Muelle (Manual de la tienda): please check that my user is an active team account.',
    ),
  }),
  pendientes: () => ({
    reason: __(
      'Pendientes needs permission to read your to-dos or the sales tasks. Ventas is not needed.',
    ),
    request: __(
      'I need access to Pendientes: permission to read my ToDo (and Sales tasks, if I sell). Please review my user.',
    ),
  }),
  perfil: () => ({
    reason: __(
      'Mi perfil is for active team accounts. Ask your manager to check your user.',
    ),
    request: __(
      'I need to open my profile in Muelle: please check that my user is an active team account.',
      null,
      'Perfil',
    ),
  }),
  productos: () => ({
    reason: __(
      'Productos needs permission to read items. Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Productos: read permission for Item so I can see prices and stock.',
    ),
  }),
  resultados: () => ({
    reason: __(
      'Resultados is for whoever follows the sales, the cash or the repairs (sales, accounts or workshop managers). Ask your manager to check your user.',
    ),
    request: __(
      'I need access to Resultados in Muelle: read permission for the sales, cash or repair numbers of my shop.',
    ),
  }),
  ventas: () => ({
    reason: __(
      'Deals and leads need access to Ventas. Your other modules stay open.',
    ),
    request: __(
      'I need access to Ventas in Muelle: please check my sales role and my access to the module.',
    ),
  }),
}

/** A refusal's words for `key` ({ title?, reason, request, missing, copied }); a module the table does not know (proyectos, a new one) gets the general words with its `label`, never an error. */
export function refusalCopy(key, label = '') {
  const own = COPY[key]?.() || {}
  return {
    title: own.title || '',
    reason: own.reason || __('Ask your manager to check your user.'),
    request:
      own.request ||
      __('I need access to {0} in Muelle. Please check my user.', [label]),
    missing:
      own.missing ||
      __(
        'You still have no access to {0}. Share the request and retry once it is set.',
        [label],
      ),
    copied: own.copied || __('Request copied. Share it with your manager.'),
  }
}
