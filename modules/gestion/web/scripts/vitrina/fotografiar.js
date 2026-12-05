/**
 * LAS FOTOS DE LA VITRINA, sacadas del minimarket que siembra `sembrar.js`.
 *
 * Entra como el dueño y fotografía a doble resolución, en public/vitrina:
 * - el mostrador con una venta a medio cobrar (el héroe), y su cuenta sola para
 *   el teléfono;
 * - el recorte de cada módulo, sin la barra lateral;
 * - el ticket de la última boleta, con los estilos de impresión: igual que sale
 *   en la térmica de 80 mm.
 * Y las pasa a WebP sin pérdida, que en pantallas planas pesa menos que el PNG
 * y no ensucia la letra.
 *
 * LAS HORAS se escriben con el reloj del navegador corrido a UTC+4. Si se corre
 * de madrugada en Chile, las ventas salen al mediodía y no a las cinco de la
 * mañana. Solo cambia cómo se escriben las horas, no los datos.
 *
 * El stock se fotografía sin las pestañas de vencimientos y mermas, que llegan
 * con el rubro.
 *
 * QUÉ NECESITA: el backend y el front locales andando, `npm i --no-save
 * puppeteer-core`, un Chromium (CHROMIUM=ruta; por defecto el de Playwright) y
 * cwebp (brew install webp).
 *
 * Uso: node scripts/vitrina/fotografiar.js [subdominio]
 */
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { entrar, idDelNegocio, NOMBRE_VISIBLE, pedir, soloLocal, SUBDOMINIO } from './sembrar.js'

const FRONT = process.env.VITRINA_FRONT ?? 'http://localhost:5193'
const SALIDA = fileURLToPath(new URL('../../public/vitrina/', import.meta.url))
const CHROMIUM =
  process.env.CHROMIUM ??
  join(homedir(), 'Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
const ZONA_DE_LAS_FOTOS = 'Asia/Dubai'

/**
 * Qué parte de cada pantalla, en px del navegador (1280 de ancho, 1000 de
 * alto). TODAS DEL MISMO TAMAÑO, 1024 x 640: en la vitrina se cambian con
 * pestañas en el mismo lugar, y una pantalla más alta que otra hacía saltar
 * la página cada vez.
 */
const RECORTE = { width: 1024, height: 640 }
const MODULOS = [
  { ruta: '/ventas', archivo: 'modulo-ventas', clip: { x: 240, y: 92, ...RECORTE } },
  { ruta: '/inventario', archivo: 'modulo-stock', clip: { x: 240, y: 92, ...RECORTE }, sinModulos: ['merma', 'vencimientos'] },
  { ruta: '/caja', archivo: 'modulo-caja', clip: { x: 240, y: 92, ...RECORTE } },
  { ruta: '/fiado', archivo: 'modulo-fiado', clip: { x: 240, y: 92, ...RECORTE } },
  { ruta: '/compras', archivo: 'modulo-compras', clip: { x: 240, y: 92, ...RECORTE } },
  { ruta: '/reportes', archivo: 'modulo-reportes', clip: { x: 240, y: 318, ...RECORTE } },
]

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

/** Guarda la foto en PNG y la deja en WebP sin pérdida. */
async function fotografiar(pagina, archivo, opciones = {}) {
  const png = join(SALIDA, `${archivo}.png`)
  await (opciones.elemento ?? pagina).screenshot({ path: png, ...(opciones.clip ? { clip: opciones.clip } : {}) })
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', png, '-o', join(SALIDA, `${archivo}.webp`)])
  rmSync(png)
  console.log('listo', archivo)
}

/**
 * El mostrador con la cuenta de la última boleta (marraqueta y huevos, $5.680),
 * y la cuenta sola para el teléfono. Es la misma cuenta del ticket que sale
 * impreso bajo la pantalla en el héroe: los dos tienen que decir lo mismo.
 */
async function elMostrador(pagina) {
  await pagina.setViewport({ width: 1280, height: 832, deviceScaleFactor: 2 })
  await pagina.goto(`${FRONT}/pos`, { waitUntil: 'networkidle0' })
  await espera(900)
  const buscador = 'input[placeholder^="Busca"]'
  for (const busqueda of ['marraqueta', 'huevos']) {
    await pagina.click(buscador, { clickCount: 3 })
    await pagina.type(buscador, busqueda, { delay: 15 })
    await pagina.waitForSelector('.anim-flotante button', { timeout: 4000 })
    await pagina.click('.anim-flotante button')
    await espera(300)
  }
  await pagina.click(buscador, { clickCount: 3 })
  await pagina.keyboard.press('Backspace')
  // La cuenta se desplaza sola al último producto: se vuelve arriba para que se lea el primero.
  await pagina.evaluate(() => {
    for (const el of document.querySelectorAll('*')) {
      const { overflowY } = getComputedStyle(el)
      if (/(auto|scroll)/.test(overflowY) && el.scrollHeight > el.clientHeight + 4 && el.textContent?.includes('Rebaja')) el.scrollTop = 0
    }
    document.activeElement?.blur?.()
  })
  await espera(600)
  await fotografiar(pagina, 'mostrador')
  const panel = await pagina.evaluate(() => {
    let el = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Cobrar con boleta'))
    while (el && !(el.getBoundingClientRect().height > 500 && el.getBoundingClientRect().width < 700)) el = el.parentElement
    const r = el?.getBoundingClientRect()
    return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
  })
  if (!panel) throw new Error('No encontré el panel de la cuenta en el mostrador')
  const margen = 12
  await fotografiar(pagina, 'mostrador-cuenta', { clip: { x: panel.x - margen, y: panel.y - margen, width: panel.width + 2 * margen, height: panel.height + 2 * margen } })
}

/** El ticket de la última boleta, reimpreso y fotografiado con los estilos de impresión. */
async function elTicket(pagina) {
  await pagina.goto(`${FRONT}/pos`, { waitUntil: 'networkidle0' })
  await espera(900)
  await pagina.evaluate(() => {
    window.print = () => {}
    ;[...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reimprimir')?.click()
  })
  await pagina.waitForSelector('#ticket', { timeout: 8000 })
  await espera(1500)
  await pagina.emulateMediaType('print')
  await fotografiar(pagina, 'ticket', { elemento: await pagina.$('#ticket') })
  await pagina.emulateMediaType('screen')
}

async function main() {
  soloLocal()
  let puppeteer
  try {
    puppeteer = (await import('puppeteer-core')).default
  } catch {
    throw new Error('Falta puppeteer-core: npm i --no-save puppeteer-core')
  }
  const tenantId = await idDelNegocio()
  if (!tenantId) throw new Error(`No existe ${SUBDOMINIO}: primero node scripts/vitrina/sembrar.js ${SUBDOMINIO}`)
  const sesion = await entrar(tenantId, 'admin')
  const token = sesion.accessToken
  const sucursal = (await pedir('/sucursales', {}, token)).cuerpo[0].id
  const modulos = async (claves) => {
    if (!claves) return (await pedir('/configuracion', {}, token)).cuerpo.modulosActivos
    await pedir('/configuracion/modulos', { method: 'PUT', body: JSON.stringify({ claves }) }, token)
  }

  const navegador = await puppeteer.launch({ executablePath: CHROMIUM, headless: true })
  try {
    const pagina = await navegador.newPage()
    await pagina.emulateTimezone(ZONA_DE_LAS_FOTOS)
    await pagina.setViewport({ width: 1280, height: 832, deviceScaleFactor: 2 })
    await pagina.goto(`${FRONT}/login`, { waitUntil: 'networkidle0' })
    await pagina.evaluate(
      (t, r, nombre, suc) => {
        localStorage.setItem('gestio.accessToken', t)
        localStorage.setItem('gestio.refreshToken', r)
        localStorage.setItem('gestio.tenant', nombre)
        localStorage.setItem('gestio.sucursal', suc)
      },
      sesion.accessToken,
      sesion.refreshToken,
      NOMBRE_VISIBLE,
      sucursal,
    )

    await elMostrador(pagina)

    await pagina.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 })
    for (const modulo of MODULOS) {
      const antes = modulo.sinModulos ? await modulos() : null
      if (antes) await modulos(antes.filter((m) => !modulo.sinModulos.includes(m)))
      try {
        await pagina.goto(`${FRONT}${modulo.ruta}`, { waitUntil: 'networkidle0' })
        await espera(900)
        await fotografiar(pagina, modulo.archivo, { clip: modulo.clip })
      } finally {
        if (antes) await modulos(antes)
      }
    }

    await elTicket(pagina)
  } finally {
    await navegador.close()
  }
}

await main()
