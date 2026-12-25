// «Compartir › Muelle» in a real browser: the built app, its real worker and the
// POST Android makes, against a site in memory (server.mjs). Run after a build:
//
//   node tests/browser/compartir.mjs            every case
//   node tests/browser/compartir.mjs clip       the cases whose name says «clip»
//   SHOTS=/some/folder node tests/browser/compartir.mjs shots
//
// CHROMIUM names the browser when Playwright's own is not installed. ffmpeg makes
// the clips.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { newSite } from './server.mjs'

const work = mkdtempSync(join(tmpdir(), 'compartir-'))
const film = (name, ...args) => {
  const file = join(work, name)
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, file])
  return file
}
const photo = (name, colour) =>
  film(
    name,
    '-f',
    'lavfi',
    '-i',
    `color=${colour}:s=1200x1500`,
    '-frames:v',
    '1',
  )
const video = (name, seconds, ...more) =>
  film(
    name,
    ...['-f', 'lavfi', '-i', `testsrc2=s=540x960:r=30:d=${seconds}`],
    ...[
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      ...more,
    ],
  )
const FILES = {
  one: photo('IMG_1.jpg', 'teal'),
  two: photo('IMG_2.jpg', 'orange'),
  clip: video(
    'VID_1.mp4',
    8,
    '-b:v',
    '3M',
    '-minrate',
    '3M',
    '-maxrate',
    '3M',
    '-bufsize',
    '3M',
  ),
  long: video('VID_2.mp4', 95, '-r', '24'),
}

let port = 8950
const open = []
async function phone({
  width = 412,
  theme = 'light',
  userAgent,
  ...site
} = {}) {
  const here = newSite({ port: port++, ...site })
  await here.start()
  const context = await chromium.launchPersistentContext(
    mkdtempSync(join(work, 'perfil-')),
    {
      executablePath: process.env.CHROMIUM || undefined,
      viewport: { width, height: 860 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
      locale: 'es-MX',
      colorScheme: theme,
      ...(userAgent ? { userAgent } : {}),
    },
  )
  await context.addInitScript(
    (value) => localStorage.setItem('theme', value),
    theme,
  )
  const page = context.pages()[0]
  const faults = []
  page.on('pageerror', (error) => faults.push(error.message))
  const muelle = { site: here, context, page, faults }
  open.push(muelle)
  return muelle
}

/** Signs in and lets the worker settle, as on a phone with Muelle installed. */
async function install({ site, page }, { user = 'ana@tienda.test' } = {}) {
  site.signedIn = user
  await page.goto(`${site.url}/login?redirect-to=/crm/recibido`)
  await page.click('button')
  await page.waitForSelector('[data-recibido-vacio]')
  await page.waitForFunction(
    async () =>
      (await navigator.serviceWorker.getRegistrations())[0]?.active?.state ===
      'activated',
  )
}

async function signOut({ site, context }) {
  await context.clearCookies({ name: 'sid' })
  await context.clearCookies({ name: 'user_id' })
  site.signedIn = ''
}

/** What Android does: a POST navigation of the app itself, with its form. */
async function share(
  { site, page },
  files,
  words = {},
  from = `${site.url}/compartir`,
) {
  await page.goto(from)
  for (const [name, value] of Object.entries(words))
    await page.fill(`[name=${name}]`, value)
  await page.setInputFiles('[name=files]', files)
  await page.evaluate(() => document.forms[0].submit())
}

const PLACE = '[data-testid="recibido-lugar-publicacion"]'
const SEND = '[data-recibido-guardar]'
const COMPOSER = 'text=Editar publicación'
const strip = (page) => page.locator('[data-recibido-aviso] [role=status]')

async function publish({ page }) {
  await page.waitForSelector(PLACE)
  if ((await page.getAttribute(PLACE, 'aria-pressed')) !== 'true')
    await page.click(PLACE)
  await page.click(SEND)
  await page.waitForSelector(COMPOSER)
}
const post = (site) => Object.values(site.posts).at(-1)
const captions = (site) =>
  post(site).channels.map(({ channel, caption }) => [channel, caption])

const CASES = {
  async 'two photos, signed in: a new post in their order, with the text and the branch'() {
    const muelle = await phone()
    await install(muelle)
    await share(muelle, [FILES.one, FILES.two], { text: 'Llegaron las fundas' })
    await publish(muelle)
    const { site, page } = muelle
    assert.deepEqual(
      site
        .calls('upload_file')
        .map(({ args }) => [args.filename, args.is_private]),
      [
        ['IMG_1.jpg', '0'],
        ['IMG_2.jpg', '0'],
      ],
    )
    assert.deepEqual(captions(site), [
      ['FB Feed', 'Llegaron las fundas'],
      ['IG Feed', 'Llegaron las fundas'],
    ])
    assert.equal(post(site).shop, 'S-1')
    assert.equal(
      await page.locator('textarea').first().inputValue(),
      'Llegaron las fundas',
    )
    assert.equal(new URL(page.url()).pathname, '/crm/social')
  },

  async 'two photos, signed out: they wait through the sign-in'() {
    const muelle = await phone()
    await install(muelle)
    await signOut(muelle)
    await share(muelle, [FILES.one, FILES.two])
    const { page, site } = muelle
    await page.waitForURL(/\/login/)
    await page.click('button')
    await publish(muelle)
    assert.equal(post(site).media.length, 2)
  },

  async 'two photos join the draft the person picks'() {
    const draft = {
      name: 'SP-90',
      title: 'Oferta',
      text: 'Oferta',
      shop: 'S-1',
      status: 'Draft',
      channels: ['FB Feed'],
      pictures: 0,
      video: false,
      thumb: '',
    }
    const muelle = await phone({ drafts: [draft] })
    await install(muelle)
    await share(muelle, [FILES.one, FILES.two])
    const { page, site } = muelle
    await page.click(PLACE)
    await page.click('[data-recibido-registro="SP-90"]')
    await publish(muelle)
    assert.equal(site.posts['SP-90'].media.length, 2)
    assert.equal(Object.keys(site.posts).length, 1)
  },

  async 'a clip goes up from the phone, and goes on after a reload'() {
    const muelle = await phone()
    const { page, site } = muelle
    await install(muelle)
    site.pace = 120
    await share(muelle, [FILES.clip], { text: 'Así se cambia' })
    await publish(muelle)
    assert.deepEqual(
      captions(site).map(([channel]) => channel),
      ['FB Reel', 'IG Reel'],
    )
    const clip = () => site.videos['SV-1']
    await until(() => clip().received > 512 * 1024)
    const questions = []
    page.on('dialog', (dialog) => questions.push(dialog.type()))
    await page.reload()
    assert.deepEqual(questions, [], 'leaving is safe: nobody is asked')
    const before = clip().received
    assert.ok(before < clip().size, 'the reload cut it half way')
    await until(() => clip().state === 'Queued', 40000)
    assert.ok(
      Buffer.concat(clip().bytes).equals(readFileSync(FILES.clip)),
      'every byte arrived, in its place',
    )
    await until(async () => (await kept(page)).every((row) => !row.part))
  },

  async 'a clip with no signal waits, and is offered when Muelle opens again'() {
    const muelle = await phone()
    const { page, site, context } = muelle
    await install(muelle)
    await page.goto(`${site.url}/compartir`)
    await page.setInputFiles('[name=files]', [FILES.clip])
    await site.stop()
    await page.evaluate(() => document.forms[0].submit())
    await page.waitForSelector('text=Guardado en este teléfono')
    // The person closes it there, and opens Muelle later.
    const later = await context.newPage()
    await page.close()
    await site.start()
    await later.goto(`${site.url}/crm/perfil`)
    await strip(later).waitFor({ timeout: 20000 })
    assert.equal(
      await strip(later).innerText(),
      'Lo que compartiste espera su lugar',
    )
    await strip(later).click()
    await publish({ page: later })
    assert.equal(post(site).media[0].video, 'SV-1')
  },

  async 'a clip shared signed out waits through the sign-in'() {
    const muelle = await phone()
    await install(muelle)
    await signOut(muelle)
    await share(muelle, [FILES.clip])
    const { page, site } = muelle
    await page.waitForURL(/\/login/)
    await page.click('button')
    await publish(muelle)
    assert.equal(post(site).media[0].video, 'SV-1')
  },

  async 'a clip no network takes says which and why, and stays'() {
    const muelle = await phone({
      shops: [{ name: 'S-1', shop_name: 'Centro', channels: ['FB Feed'] }],
    })
    await install(muelle)
    await share(muelle, [FILES.long])
    const { page, site } = muelle
    await page.click(SEND)
    await page.waitForSelector('[data-recibido-problema]')
    assert.match(
      await page.innerText('[data-recibido-problema]'),
      /tus redes no lo admiten\. Reel de Facebook: Dura 1:35 y admite hasta 1:30\.$/,
    )
    assert.deepEqual(Object.keys(site.posts), [])
    assert.equal((await kept(page)).filter((row) => row.part).length, 1)
  },

  async 'photos with no signal, then in the session of somebody else: never shown'() {
    const muelle = await phone()
    const { page, site } = muelle
    await install(muelle)
    await page.goto(`${site.url}/compartir`)
    await page.setInputFiles('[name=files]', [FILES.one])
    await site.stop()
    await page.evaluate(() => document.forms[0].submit())
    await page.waitForSelector('text=Guardado en este teléfono')
    await site.start()
    site.signedIn = 'beto@tienda.test'
    await page.goto(`${site.url}/login?redirect-to=/crm/recibido`)
    await page.click('button')
    await page.waitForSelector('[data-recibido-vacio]')
    await page.goto(`${site.url}/crm/perfil`)
    await page.waitForTimeout(4000)
    assert.equal(await strip(page).count(), 0)
  },

  async 'signed in on another company’s site, the share stays in its own'() {
    const muelle = await phone()
    await install(muelle)
    await signOut(muelle)
    const other = newSite({ port: port++, host: 'otra.localhost' })
    await other.start()
    open.push({ site: other })
    const { page } = muelle
    await install({ site: other, page })
    await share(muelle, [FILES.one])
    await page.waitForURL(/tienda\.localhost.*\/login/)
    await page.goto(`${other.url}/crm/recibido`)
    await page.waitForSelector('[data-recibido-vacio]')
  },

  async 'what another website posts is never shown'() {
    const muelle = await phone()
    const { page, site } = muelle
    await install(muelle)
    for (const policy of ['no-referrer', 'same-origin', 'unsafe-url']) {
      const foreign = `http://127.0.0.1:${site.port}/compartir?r=${policy}&a=${site.url}`
      await share(muelle, [FILES.one], {}, foreign)
      await page.waitForSelector('[data-recibido-vacio]')
    }
  },

  async 'what was written on the post survives a reload and a step back'() {
    const muelle = await phone()
    const { page, site } = muelle
    await install(muelle)
    await share(muelle, [FILES.one, FILES.two], { text: 'Llegaron' })
    await publish(muelle)
    const caption = page.locator('textarea').first()
    await page.waitForTimeout(500)
    await caption.fill('Llegaron las fundas del 17')
    await until(async () => (await kept(page)).some((row) => row.kept))
    await page.reload()
    await strip(page).waitFor({ timeout: 20000 })
    assert.equal(await strip(page).innerText(), '«Llegaron» quedó sin guardar')
    await strip(page).click()
    await until(
      async () => (await caption.inputValue()) === 'Llegaron las fundas del 17',
    )
    await page.goto(`${site.url}/crm/recibido`)
    await page.click('[data-recibido-van] button')
    await until(
      async () => (await caption.inputValue()) === 'Llegaron las fundas del 17',
    )
    await page.click('text=Guardar borrador')
    await until(() => captions(site)[0][1] === 'Llegaron las fundas del 17')
    await until(async () => !(await kept(page)).length)
  },

  async 'an iPhone opens the page, and nothing there speaks of it'() {
    const muelle = await phone({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    })
    const { page, site } = muelle
    site.signedIn = 'ana@tienda.test'
    await page.goto(`${site.url}/login?redirect-to=/crm/recibido`)
    await page.click('button')
    await page.waitForSelector('[data-recibido-vacio]')
    assert.doesNotMatch(
      await page.innerText('[data-recibido]'),
      /iPhone|Android/,
    )
  },
}

const SHOPS = [
  { name: 'S-1', shop_name: 'Centro', channels: ['FB Feed', 'IG Feed'] },
  { name: 'S-2', shop_name: 'Playa Sur', channels: ['FB Feed'] },
]
const DRAFTS = [
  {
    name: 'SP-91',
    title: 'Fundas para el iPhone 17',
    text: '',
    shop: 'S-1',
    status: 'Draft',
    channels: ['FB Feed'],
    pictures: 3,
    video: false,
    thumb: '/files/1.jpg',
  },
  {
    name: 'SP-92',
    title: 'Cómo se cambia una batería',
    text: '',
    shop: 'S-2',
    status: 'Pending Approval',
    channels: ['FB Reel'],
    pictures: 0,
    video: true,
    thumb: '',
  },
]
async function shots(folder) {
  mkdirSync(folder, { recursive: true })
  for (const width of [305, 412, 1280])
    for (const theme of ['light', 'dark']) {
      const muelle = await phone({
        width,
        theme,
        shops: structuredClone(SHOPS),
        drafts: DRAFTS,
      })
      const { page, site } = muelle
      site.files['/files/1.jpg'] = readFileSync(FILES.two)
      const shoot = async (name) => {
        await page.waitForTimeout(700)
        await page.screenshot({
          path: join(
            folder,
            `${width}-${theme === 'dark' ? 'oscuro' : 'claro'}-${name}.png`,
          ),
        })
      }
      await install(muelle)
      await share(muelle, [FILES.one, FILES.two, FILES.clip], {
        text: 'Llegaron las fundas del 17',
      })
      await page.click(PLACE)
      await page.waitForSelector('[data-recibido-registro="SP-91"]')
      await shoot('fotos-y-video')
      await page.click('[data-testid="recibido-sucursal-S-1"]')
      await shoot('sucursal-elegida')
      await page.click('[data-recibido-registro="SP-91"]')
      await shoot('borrador-elegido')
      await page.goto(`${site.url}/crm/perfil`)
      await strip(page).waitFor({ timeout: 20000 })
      await shoot('espera-su-lugar')
      await share(muelle, [FILES.long])
      await page.waitForSelector('[data-recibido-video]')
      await page.waitForSelector('[data-recibido-registro="nueva"]')
      await shoot('video')
      site.shops[0].channels = ['FB Feed']
      await page.reload()
      await page.click('[data-testid="recibido-sucursal-S-1"]')
      await page.click(SEND)
      await page.waitForSelector('[data-recibido-problema]')
      await shoot('video-que-no-admiten')
      site.pace = 400
      await share(muelle, [FILES.clip], { text: 'Así se cambia' })
      await page.click('[data-testid="recibido-sucursal-S-1"]')
      await publish(muelle)
      await page.waitForTimeout(800)
      await shoot('publicacion-abierta')
      await page.goto(`${site.url}/crm/perfil`)
      await strip(page).waitFor({ timeout: 20000 })
      await page.click('[data-recibido-aviso-cerrar]')
      await page.waitForFunction(() =>
        /Subiendo/.test(
          document.querySelector('[data-recibido-aviso]')?.textContent || '',
        ),
      )
      await shoot('video-subiendo')
      await close()
    }
}

/** Every row the phone keeps of what was shared. */
const kept = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((done) => {
      const request = indexedDB.open('muelle-recibido', 1)
      request.onsuccess = () => done(request.result)
    })
    const rows = await new Promise((done) => {
      const request = db
        .transaction('compartidos')
        .objectStore('compartidos')
        .getAll()
      request.onsuccess = () => done(request.result)
    })
    db.close()
    return rows.map(({ id, part, kept: words, clip }) => ({
      id,
      part,
      kept: Boolean(words),
      clip,
    }))
  })

async function until(look, ms = 15000) {
  const end = Date.now() + ms
  while (!(await look())) {
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${look}`)
    await pause(40)
  }
}

async function close() {
  for (const { site, context } of open.splice(0)) {
    await context?.close()
    await site.stop().catch(() => {})
  }
}

const wanted = process.argv[2] || ''
let red = 0
try {
  if (wanted === 'shots') await shots(process.env.SHOTS || join(work, 'shots'))
  else
    for (const [name, run] of Object.entries(CASES)) {
      if (!name.includes(wanted)) continue
      const at = Date.now()
      try {
        await run()
        for (const { faults = [] } of open) assert.deepEqual(faults, [])
        console.log(`ok    ${name} (${Date.now() - at} ms)`)
      } catch (error) {
        red += 1
        console.log(`ROJO  ${name}\n      ${error.stack}`)
        const page = open[0]?.context?.pages().at(-1)
        await page
          ?.screenshot({ path: join(tmpdir(), `compartir-rojo-${red}.png`) })
          .catch(() => {})
        console.log(
          `      ${page?.url()} · ${tmpdir()}/compartir-rojo-${red}.png`,
        )
      }
      await close()
    }
} finally {
  await close()
  rmSync(work, { recursive: true, force: true })
}
process.exit(red ? 1 : 0)
