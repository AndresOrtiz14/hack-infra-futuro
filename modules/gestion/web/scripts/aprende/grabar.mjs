/**
 * EL GRABADOR DE LAS LECCIONES EN VIDEO ("Aprende a usarlo", en el menú).
 *
 * Entra a la demo LOCAL como el dueño, pone encima una leyenda con el paso, un
 * cursor que se acerca al botón antes de tocarlo (en el celular, un toque), una
 * portada y un cierre, y graba la pantalla con el screencast de puppeteer.
 * Deja en `public/aprende/` el MP4 de cada lección y su foto de portada.
 *
 * CUÁNDO CORRERLO: cuando cambia una pantalla que sale en un video, ese video
 * queda viejo. Se regraba solo ese: `node scripts/aprende/grabar.mjs vender`.
 *
 * QUÉ NECESITA (lo mismo que las fotos de la vitrina, ver scripts/vitrina):
 * - El backend local con FISCAL_MODO=simulado y FISCAL_LLAVE_MAESTRA, y la demo
 *   sembrada con `scripts/vitrina/sembrar.js` (la boleta tiene que emitirse).
 * - Este front corriendo (APRENDE_FRONT, por defecto http://localhost:5173).
 * - `npm i --no-save puppeteer-core`, un Chromium (CHROMIUM=ruta; por defecto
 *   el de Playwright), ffmpeg y cwebp.
 *
 * SOLO CORRE CONTRA UNA API LOCAL: las lecciones venden, fían y cierran la caja
 * de verdad, y eso en un negocio real sería meterle datos falsos.
 *
 * Uso: node scripts/aprende/grabar.mjs [parte|todas] [computador|celular|ambos]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// sembrar.js lee el negocio del argv: se le deja el de la demo y la lección va aparte.
const [ARG_LECCION = 'todas', ARG_FORMATO = 'ambos'] = process.argv.slice(2)
process.argv = [process.argv[0], process.argv[1], process.env.APRENDE_NEGOCIO ?? 'elsolminimarket']
const { entrar, idDelNegocio, NOMBRE_VISIBLE, pedir, soloLocal, SUBDOMINIO } = await import('../vitrina/sembrar.js')
const { LECCIONES, ORDEN } = await import('./lecciones.mjs')
let puppeteer
try {
  puppeteer = (await import('puppeteer-core')).default
} catch {
  throw new Error('Falta puppeteer-core: npm i --no-save puppeteer-core')
}

const FRONT = process.env.APRENDE_FRONT ?? 'http://localhost:5173'
const CHROMIUM =
  process.env.CHROMIUM ??
  join(homedir(), 'Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const SALIDA = fileURLToPath(new URL('../../public/aprende/', import.meta.url))
const BORRADORES = join(tmpdir(), 'higestio-aprende')
mkdirSync(SALIDA, { recursive: true })
mkdirSync(BORRADORES, { recursive: true })

const FORMATOS = {
  computador: { width: 1280, height: 800, deviceScaleFactor: 1 },
  celular: { width: 360, height: 640, deviceScaleFactor: 2 },
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// La capa que se ve encima de la pantalla. Se cuelga del <html> y no del <body>: un contenedor
// transformado (el cajón del menú en el celular) se lleva a los `fixed` que viven adentro.
function instalarCapa(celular) {
  if (document.getElementById('leccion-capa')) return
  const capa = document.createElement('div')
  capa.id = 'leccion-capa'
  capa.innerHTML = `
<style>
#leccion-capa{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-family:Manrope,system-ui,sans-serif}
#leccion-leyenda{position:fixed;left:50%;bottom:${celular ? 14 : 26}px;transform:translate(-50%,8px);opacity:0;transition:opacity .35s ease,transform .35s ease;
  background:#1a2231;color:#fff;border-radius:999px;padding:${celular ? '10px 16px' : '12px 22px'};font-size:${celular ? 15 : 19}px;font-weight:600;
  box-shadow:0 10px 30px rgba(26,34,49,.28);display:flex;align-items:center;gap:${celular ? 10 : 12}px;white-space:nowrap;max-width:calc(100vw - 24px)}
#leccion-leyenda.visible{opacity:1;transform:translate(-50%,0)}
#leccion-leyenda .n{display:inline-flex;align-items:center;justify-content:center;width:${celular ? 24 : 28}px;height:${celular ? 24 : 28}px;border-radius:999px;background:#0070f3;font-size:${celular ? 13 : 15}px}
#leccion-leyenda .t{overflow:hidden;text-overflow:ellipsis}
#leccion-cursor{position:fixed;left:0;top:0;width:26px;height:26px;transform:translate(-3px,-2px);transition:left .7s cubic-bezier(.3,.1,.2,1),top .7s cubic-bezier(.3,.1,.2,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));opacity:0}
#leccion-cursor.visible{opacity:1}
.leccion-toque{position:fixed;width:${celular ? 44 : 34}px;height:${celular ? 44 : 34}px;margin:-${celular ? 22 : 17}px 0 0 -${celular ? 22 : 17}px;border-radius:999px;
  background:rgba(0,112,243,.28);border:2px solid rgba(0,112,243,.9);animation:leccion-toque .6s ease-out forwards}
@keyframes leccion-toque{0%{transform:scale(.5);opacity:1}100%{transform:scale(1.5);opacity:0}}
#leccion-portada{position:fixed;inset:0;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${celular ? 14 : 18}px;transition:opacity .45s ease}
#leccion-portada .marca{font-size:${celular ? 26 : 34}px;font-weight:700;letter-spacing:-.02em;color:#1a2231}
#leccion-portada .marca b{color:#0070f3;font-weight:700}
#leccion-portada .titulo{font-size:${celular ? 30 : 46}px;font-weight:600;letter-spacing:-.02em;color:#1a2231;text-align:center;padding:0 24px;line-height:1.15}
#leccion-portada .sub{font-size:${celular ? 16 : 20}px;color:#556075;text-align:center;padding:0 28px}
</style>
<div id="leccion-leyenda"><span class="n"></span><span class="t"></span></div>
<svg id="leccion-cursor" viewBox="0 0 26 26"><path d="M4 2.5l16 11.2-7.1 1.1 4.2 7.6-3 1.6-4.2-7.6L4 21.6z" fill="#1a2231" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>
<div id="leccion-portada" style="opacity:0"><div class="marca">hi<b>gestio</b></div><div class="titulo"></div><div class="sub"></div></div>`
  document.documentElement.appendChild(capa)
}

/** La API local a veces corta una conexión entre una grabación y otra: se reintenta antes de rendirse. */
async function conReintentos(hacer, veces = 3) {
  for (let intento = 1; ; intento++) {
    try {
      return await hacer()
    } catch (e) {
      if (intento >= veces) throw e
      await new Promise((r) => setTimeout(r, 1500 * intento))
    }
  }
}

export async function grabar(nombre, formato) {
  const leccion = LECCIONES[nombre]
  if (!leccion) throw new Error(`No existe la lección ${nombre}`)
  const celular = formato === 'celular'
  const tenantId = await conReintentos(() => idDelNegocio())
  const sesion = await conReintentos(() => entrar(tenantId, 'admin'))
  const sucursal = (await conReintentos(() => pedir('/sucursales', {}, sesion.accessToken))).cuerpo[0].id
  const yo = (await pedir('/auth/me', {}, sesion.accessToken)).cuerpo

  const navegador = await puppeteer.launch({ executablePath: CHROMIUM, headless: true })
  const contexto = await navegador.createBrowserContext()
  const pagina = await contexto.newPage()
  // La hora de Chile, salvo que se grabe de madrugada: ahí conviene una zona donde sea
  // de día (APRENDE_ZONA=Asia/Tokyo), para que las ventas no salgan a las cuatro de la mañana.
  await pagina.emulateTimezone(process.env.APRENDE_ZONA ?? 'America/Santiago')
  await pagina.setViewport(FORMATOS[formato])
  await pagina.goto(`${FRONT}/login`, { waitUntil: 'networkidle0' })
  await pagina.evaluate((t, r, n, s, yo) => {
    localStorage.clear()
    localStorage.setItem('gestio.accessToken', t)
    localStorage.setItem('gestio.refreshToken', r)
    localStorage.setItem('gestio.tenant', n)
    localStorage.setItem('gestio.sucursal', s)
    // Que no aparezca ningún aviso que no es de la lección, ni la bienvenida del propio tutorial.
    localStorage.setItem('gestio.aviso-de-cuenta.cerrado', '1')
    if (yo?.tenantId && yo?.usuarioId) {
      localStorage.setItem(`gestio.recorrido.${yo.tenantId}.${yo.usuarioId}`, JSON.stringify({ v: 1, estado: 'saltado', parte: null, paso: 0, hechas: [] }))
    }
  }, sesion.accessToken, sesion.refreshToken, NOMBRE_VISIBLE, sucursal, yo)
  // La dirección del negocio se escribe como en producción: en local la pestaña es localhost.
  await pagina.evaluateOnNewDocument((de, a) => {
    window.print = () => {}
    const arreglar = (nodo) => {
      if (nodo.nodeType === 3) {
        if (nodo.nodeValue.includes(de)) nodo.nodeValue = nodo.nodeValue.replaceAll(de, a)
        return
      }
      if (nodo.nodeType !== 1) return
      const w = document.createTreeWalker(nodo, NodeFilter.SHOW_TEXT)
      for (let t = w.nextNode(); t; t = w.nextNode()) if (t.nodeValue.includes(de)) t.nodeValue = t.nodeValue.replaceAll(de, a)
    }
    // El aviso rojo de "cobros pendientes" parpadea mientras viaja el cobro de CADA venta (el POS
    // lo anota antes de mandarlo). Es un error del sistema, anotado para arreglarlo: la lección
    // muestra cómo debe verse, sin el parpadeo. Arreglado el error, esto ya no esconde nada.
    const esconderElParpadeo = () => {
      for (const el of document.querySelectorAll('.bg-errorbg')) {
        if ((el.textContent ?? '').includes('cuya plata no entró a la caja')) el.style.display = 'none'
      }
    }
    new MutationObserver((cambios) => {
      for (const c of cambios) {
        if (c.type === 'characterData') arreglar(c.target)
        for (const n of c.addedNodes) arreglar(n)
      }
      esconderElParpadeo()
    }).observe(document, { subtree: true, childList: true, characterData: true })
  }, FRONT, `https://${SUBDOMINIO}.higestio.com`)
  await pagina.goto(`${FRONT}${leccion.inicio ?? '/'}`, { waitUntil: 'networkidle0' })
  await espera(1200)
  await pagina.evaluate(instalarCapa, celular)

  // --- las piezas con que se arma cada lección
  const h = {
    celular,
    pagina,
    espera,
    async portada(titulo, sub, ms = 1800) {
      await pagina.evaluate((titulo, sub) => {
        const p = document.getElementById('leccion-portada')
        p.querySelector('.titulo').textContent = titulo
        p.querySelector('.sub').textContent = sub ?? ''
        p.style.transition = 'none'
        p.style.opacity = '1'
      }, titulo, sub)
      await espera(ms)
      await pagina.evaluate(() => {
        const p = document.getElementById('leccion-portada')
        p.style.transition = 'opacity .45s ease'
        p.style.opacity = '0'
      })
      await espera(600)
    },
    async leyenda(numero, texto) {
      await pagina.evaluate((numero, texto) => {
        const l = document.getElementById('leccion-leyenda')
        const cambiar = () => {
          l.querySelector('.n').textContent = numero
          l.querySelector('.n').style.display = numero ? '' : 'none'
          l.querySelector('.t').textContent = texto
          l.classList.add('visible')
        }
        if (l.classList.contains('visible')) {
          l.classList.remove('visible')
          setTimeout(cambiar, 320)
        } else cambiar()
      }, numero, texto)
      await espera(700)
    },
    async sinLeyenda() {
      await pagina.evaluate(() => document.getElementById('leccion-leyenda').classList.remove('visible'))
      await espera(400)
    },
    async centro(selector, { texto, indice = 0, exacto = false } = {}) {
      const handle = await pagina.waitForFunction(
        (selector, texto, indice, exacto) => {
          const dice = (el) => {
            const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
            return exacto ? t === texto : t.includes(texto)
          }
          let todos = [...document.querySelectorAll(selector)].filter((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0 && (!texto || dice(el))
          })
          // Con texto, el más chico que lo dice: si no, gana el contenedor de toda la página.
          if (texto) todos = todos.filter((el) => !todos.some((otro) => otro !== el && el.contains(otro)))
          return todos[indice] ?? null
        },
        { timeout: 8000 },
        selector,
        texto,
        indice,
        exacto,
      )
      await pagina.evaluate((el) => {
        const r = el.getBoundingClientRect()
        if (r.top < 70 || r.bottom > window.innerHeight - 80) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, handle)
      await espera(450)
      const r = await pagina.evaluate((el) => {
        const b = el.getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      }, handle)
      return { handle, ...r }
    },
    async mover(selector, opciones) {
      const { x, y } = await h.centro(selector, opciones)
      if (!celular) {
        await pagina.evaluate((x, y) => {
          const c = document.getElementById('leccion-cursor')
          c.classList.add('visible')
          c.style.left = `${x}px`
          c.style.top = `${y}px`
        }, x, y)
        await espera(850)
      }
      return { x, y }
    },
    async tocar(selector, opciones = {}) {
      const { x, y } = await h.mover(selector, opciones)
      await espera(opciones.antes ?? 350)
      await pagina.evaluate((x, y) => {
        const t = document.createElement('div')
        t.className = 'leccion-toque'
        t.style.left = `${x}px`
        t.style.top = `${y}px`
        document.getElementById('leccion-capa').appendChild(t)
        setTimeout(() => t.remove(), 700)
      }, x, y)
      await pagina.mouse.click(x, y)
      await espera(opciones.despues ?? 900)
    },
    async escribir(selector, texto, opciones = {}) {
      await h.tocar(selector, { ...opciones, despues: 250 })
      if (opciones.limpiar) {
        // Con el teclado no se puede: el "seleccionar todo" no llega en un navegador sin ventana.
        await pagina.$eval(selector, (e) => {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set
          setter.call(e, '')
          e.dispatchEvent(new Event('input', { bubbles: true }))
        })
      }
      await pagina.keyboard.type(texto, { delay: opciones.lento ? 140 : 95 })
      await espera(opciones.despues ?? 700)
    },
    // Un campo por lo que dice su etiqueta, su placeholder o su aria-label.
    async campo(etiqueta, indice = 0) {
      const marca = `c${Math.random().toString(36).slice(2, 8)}`
      const ok = await pagina.evaluate((etiqueta, indice, marca) => {
        const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim()
        const todos = [...document.querySelectorAll('input, select, textarea')].filter((e) => {
          const r = e.getBoundingClientRect()
          if (r.width === 0 || r.height === 0) return false
          const textos = [e.getAttribute('aria-label'), e.placeholder, ...[...(e.labels ?? [])].map((l) => l.textContent)]
          return textos.some((t) => norm(t).includes(etiqueta))
        })
        const el = todos[indice]
        if (!el) return false
        el.dataset.leccion = marca
        return true
      }, etiqueta, indice, marca)
      if (!ok) throw new Error(`No encontré el campo "${etiqueta}"`)
      return `[data-leccion="${marca}"]`
    },
    async escribirEn(etiqueta, texto, opciones = {}) {
      await h.escribir(await h.campo(etiqueta, opciones.indice ?? 0), texto, opciones)
    },
    async elegir(etiqueta, opcion, opciones = {}) {
      const sel = await h.campo(etiqueta, opciones.indice ?? 0)
      await h.mover(sel)
      await espera(300)
      const valor = await pagina.$eval(sel, (e, opcion) => [...e.options].find((o) => o.textContent.trim().startsWith(opcion))?.value, opcion)
      if (valor === undefined) throw new Error(`No hay opción "${opcion}" en "${etiqueta}"`)
      await pagina.select(sel, valor)
      await espera(opciones.despues ?? 800)
    },
    async boton(texto, opciones = {}) {
      await h.tocar(`${opciones.dentro ?? ''} button`.trim(), { ...opciones, texto })
    },
    async texto(selector) {
      return pagina.$eval(selector, (e) => e.textContent ?? '')
    },
    async api(ruta, opciones = {}) {
      return pedir(ruta, opciones, sesion.accessToken, sucursal)
    },
    async tecla(nombre, ms = 700) {
      await pagina.keyboard.press(nombre)
      await espera(ms)
    },
    async bajar(px, ms = 900) {
      await pagina.evaluate((px) => window.scrollBy({ top: px, behavior: 'smooth' }), px)
      await espera(ms)
    },
    async arriba(ms = 700) {
      await pagina.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
      await espera(ms)
    },
    async ir(ruta, ms = 1200) {
      // Navegar sin recargar: el menú lo haría así, y la capa sigue viva.
      await pagina.evaluate((ruta) => {
        window.history.pushState({}, '', ruta)
        window.dispatchEvent(new PopStateEvent('popstate'))
      }, ruta)
      await espera(ms)
    },
    async abrirMenu() {
      if (celular) await h.tocar('button[aria-label="Abrir el menú"]', { despues: 700 })
    },
  }

  if (leccion.antes) await leccion.antes(h)
  if (leccion.antes) {
    await pagina.reload({ waitUntil: 'networkidle0' })
    await espera(1000)
    await pagina.evaluate(instalarCapa, celular)
  }

  const webm = join(BORRADORES, `${nombre}-${formato}.webm`)
  if (existsSync(webm)) rmSync(webm)
  // La portada va puesta antes de empezar, para que el primer cuadro ya sea ella.
  await pagina.evaluate((titulo, sub) => {
    const p = document.getElementById('leccion-portada')
    p.querySelector('.titulo').textContent = titulo
    p.querySelector('.sub').textContent = sub ?? ''
    p.style.opacity = '1'
  }, leccion.titulo, leccion.sub)
  // EL VIDEO SALE DEL TAMAÑO DE LA VENTANA POR `scale`, no por la densidad de la pantalla: sin
  // él, el del celular salía en 360x640 y en un teléfono de verdad se veía borroso.
  const grabacion = await pagina.screencast({
    path: webm,
    scale: FORMATOS[formato].deviceScaleFactor,
    ffmpegPath: FFMPEG === 'ffmpeg' ? execFileSync('which', ['ffmpeg']).toString().trim() : FFMPEG,
  })
  await espera(1600)
  await pagina.evaluate(() => { document.getElementById('leccion-portada').style.opacity = '0' })
  await espera(700)
  try {
    await leccion.pasos(h)
    await h.sinLeyenda()
    // El cierre entra y se queda: es el último cuadro, el que se ve si alguien lo pausa al final.
    await pagina.evaluate(() => {
      const p = document.getElementById('leccion-portada')
      p.querySelector('.titulo').textContent = 'higestio.com'
      p.querySelector('.sub').textContent = 'Vende, cobra y emite al SII desde el primer día.'
      p.style.transition = 'opacity .5s ease'
      p.style.opacity = '1'
    })
    await espera(2300)
  } finally {
    await grabacion.stop()
    await navegador.close()
  }
  if (leccion.despues) await leccion.despues(h)

  const mp4 = join(SALIDA, `${nombre}-${formato}.mp4`)
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-i', webm, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', celular ? '27' : '28', '-movflags', '+faststart', '-an', mp4])
  const poster = join(SALIDA, `${nombre}-${formato}.webp`)
  const png = join(BORRADORES, `${nombre}-${formato}.png`)
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-ss', '3.2', '-i', mp4, '-frames:v', '1', png])
  execFileSync('cwebp', ['-quiet', '-q', '82', png, '-o', poster])
  rmSync(png)
  rmSync(webm)
  console.log('listo', mp4)
}

soloLocal()
const partes = ARG_LECCION === 'todas' ? ORDEN : [ARG_LECCION]
const formatos = ARG_FORMATO === 'ambos' ? ['computador', 'celular'] : [ARG_FORMATO]
for (const formato of formatos) for (const parte of partes) await grabar(parte, formato)
