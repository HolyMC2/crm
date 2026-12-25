// A sign for the shelf or the box: the price in big, the terms under it, on
// one sheet of the paper the person's printer has. It prints from a hidden
// frame, so the page stays where it was.
const escapa = (texto) =>
  String(texto ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )

/** The sign's own page. The big line shrinks with its length so it never wraps badly. */
export function letreroHtml({ grande, letra }) {
  const largo = String(grande || '').length
  const talla = largo <= 6 ? 34 : largo <= 12 ? 22 : largo <= 20 ? 15 : 10
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapa(grande)}</title><style>
@page{margin:12mm}html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;justify-content:center;text-align:center;font-family:Archivo,"Helvetica Neue",Arial,sans-serif;color:#000}
h1{margin:0;font-size:${talla}vw;line-height:.95;font-weight:800;letter-spacing:-.03em}
p{margin:4vh auto 0;max-width:80%;font-size:3.4vw;line-height:1.3}
</style></head><body><h1>${escapa(grande)}</h1><p>${escapa(letra)}</p></body></html>`
}

export function imprimeLetrero(letrero, doc = document) {
  const marco = doc.createElement('iframe')
  marco.setAttribute('aria-hidden', 'true')
  marco.style.cssText = 'position:fixed;width:0;height:0;border:0'
  marco.srcdoc = letreroHtml(letrero)
  marco.onload = () => {
    const ventana = marco.contentWindow
    ventana.onafterprint = () => marco.remove()
    ventana.focus()
    ventana.print()
  }
  doc.body.append(marco)
}
