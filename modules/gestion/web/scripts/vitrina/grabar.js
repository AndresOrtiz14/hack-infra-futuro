/**
 * LOS VIDEOS DE LA VITRINA, grabados del minimarket que siembra `sembrar.js`.
 *
 * Entra como el dueño y graba cuatro clips cortos, sin sonido, del sistema
 * andando de verdad: lo que se ve es la pantalla real con los datos de prueba,
 * tocada por un cursor que se mueve a ritmo de persona. Cada clip queda en
 * public/vitrina/videos como WebM (VP9), MP4 (H.264, para Safari viejo) y un
 * póster WebP del mismo tamaño (1280 x 800). Ver `src/lib/vitrina/videos.ts`.
 *
 * - vender-con-boleta: en el mostrador se tocan cuatro productos de lo más
 *   vendido, se cobra en efectivo con un billete de $10.000 y sale la boleta
 *   con su vuelto. "Listo" deja la cuenta vacía, como al empezar.
 * - stock-y-compras: el stock con lo que está bajo su mínimo, la factura del
 *   proveedor que trae 24 marraquetas (el papel ya viene con el proveedor y su
 *   número: el clip es lo que llegó), y el stock de nuevo, ya repuesto.
 * - fiado: la libreta, la cuenta de la vecina que más debe (con su tope) y un
 *   pago de $10.000 que le baja la deuda.
 * - cierre-de-caja: el cajón con lo que debería haber, y el cierre con lo
 *   contado: faltó $100 y la tarjeta cuadró. No se aprieta el último botón:
 *   la caja queda abierta y el clip se puede volver a grabar.
 *
 * Se graban en ese orden a propósito: la venta y el pago del fiado aparecen
 * después en los movimientos de la caja, como en un día de verdad.
 *
 * CÓMO SE GRABA. El screencast de Chrome (CDP) manda un cuadro cada vez que
 * algo cambia en la pantalla, con su hora; ffmpeg los arma a 30 cuadros por
 * segundo respetando esas horas. Se graba la ventana de un notebook (1248 x 712)
 * a escala 1,25 y se recorta lo de adentro, sin la barra lateral ni la de
 * arriba: 1024 x 640 puntos que salen 1280 x 800 pixeles nítidos, el mismo
 * recorte que las fotos de `fotografiar.js`. Un clip con varias pantallas se
 * graba por escenas y se pega con cortes.
 *
 * EL CURSOR se dibuja en la página: el Chrome sin ventana no tiene uno, y sin
 * cursor no se entiende qué se tocó. Es un dibujo que sigue al mouse de
 * verdad; cada toque es un clic real.
 *
 * LAS HORAS se escriben con el reloj del navegador corrido a la zona donde
 * ahora es cerca de mediodía, sin cambiar de día: las ventas salen de día
 * aunque se grabe de noche. Solo cambia cómo se escriben las horas, no los
 * datos.
 *
 * CADA GRABACIÓN DEJA DATOS: una venta, una compra y un pago de fiado más.
 * Para volver a grabar con los números de las primeras fotos, se siembra un
 * negocio nuevo o se restaura una copia de la base de después de sembrar.
 *
 * EL FIADO. El backend de hoy pide la clave del dueño para anotar el tope y la
 * deuda del cuaderno, y `sembrar.js` todavía no la manda: si la libreta está
 * vacía, acá se completa con los mismos cuatro vecinos, con la clave guardada.
 *
 * QUÉ NECESITA: el backend y el front locales andando (ver `sembrar.js`),
 * `npm i --no-save puppeteer-core`, un Chrome o Chromium (CHROMIUM=ruta; por
 * defecto el de Playwright o el Google Chrome de /Applications), ffmpeg con
 * libx264 y libvpx-vp9, y cwebp (brew install ffmpeg webp).
 *
 * Uso: node scripts/vitrina/grabar.js [subdominio] [clip ...]
 *   Sin clips graba los cuatro, en el orden de la vitrina. VITRINA_SALIDA
 *   cambia la carpeta de los videos.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLAVES, entrar, idDelNegocio, NOMBRE_VISIBLE, pedir, soloLocal, SUBDOMINIO } from './sembrar.js'

const FRONT = process.env.VITRINA_FRONT ?? 'http://localhost:5193'
const SALIDA = process.env.VITRINA_SALIDA ?? fileURLToPath(new URL('../../public/vitrina/videos/', import.meta.url))

/** La ventana del navegador, en puntos, y su escala: 1248 x 712 a 1,25 son 1560 x 890 pixeles. */
const VENTANA = { width: 1248, height: 712 }
const ESCALA = 1.25
/**
 * Lo que sale en el video, en pixeles del cuadro: desde el borde de la barra
 * lateral (224 puntos) y justo bajo la línea de la barra de arriba (69,6).
 */
const RECORTE = { x: 280, y: 87, ancho: 1280, alto: 800 }
const CUADROS_POR_SEGUNDO = 30

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const lista = (cuerpo) => (Array.isArray(cuerpo) ? cuerpo : (cuerpo?.items ?? []))

/** El Chrome con que se graba: el que digan, el de Playwright o el instalado. */
function buscarChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const candidatos = []
  const playwright = join(homedir(), 'Library/Caches/ms-playwright')
  if (existsSync(playwright)) {
    for (const version of readdirSync(playwright).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
      candidatos.push(
        join(playwright, version, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        join(playwright, version, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
      )
    }
  }
  candidatos.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const hallado = candidatos.find((c) => existsSync(c))
  if (!hallado) throw new Error('No encontré un Chrome: pásalo en CHROMIUM=ruta, o npx playwright install chromium')
  return hallado
}

/**
 * La zona horaria donde ahora es cerca de la una de la tarde y es el mismo día
 * que en Chile. `Etc/GMT+8` es UTC-8: el signo de esas zonas va al revés.
 */
function zonaDeMediodia(ahora = new Date()) {
  const diaEnChile = ahora.toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })
  let mejor = { zona: 'America/Santiago', distancia: Infinity }
  for (let horas = -12; horas <= 14; horas++) {
    const alla = new Date(ahora.getTime() + horas * 3_600_000)
    if (alla.toISOString().slice(0, 10) !== diaEnChile) continue
    const distancia = Math.abs(alla.getUTCHours() + alla.getUTCMinutes() / 60 - 13)
    if (distancia < mejor.distancia) mejor = { zona: horas === 0 ? 'Etc/GMT' : `Etc/GMT${horas > 0 ? '-' : '+'}${Math.abs(horas)}`, distancia }
  }
  return mejor.zona
}

/* ------------------------------------------------------------------ */
/* El fiado que sembrar.js no alcanza a anotar                          */
/* ------------------------------------------------------------------ */

/** Los mismos cuatro vecinos de `sembrar.js`: lo que debían en el cuaderno y su tope. */
const VECINOS = [
  { nombre: 'Rosa Pérez', debe: 12500, tope: 30000, abono: 5000 },
  { nombre: 'Luis Contreras', debe: 8300, tope: 20000 },
  { nombre: 'Carmen Soto', debe: 21750, tope: 30000 },
  { nombre: 'Pedro Rojas', debe: 4900, tope: 10000 },
]

async function completarElFiado(token, sucursal) {
  const clientes = lista((await pedir('/clientes?limit=100', {}, token)).cuerpo)
  const caja = lista((await pedir('/cuentas', {}, token, sucursal)).cuerpo).find((c) => c.tipo === 'caja')
  // La clave del dueño, tipeada de nuevo: así lo pide el sistema para la deuda de antes.
  const clave = readFileSync(join(CLAVES, `${SUBDOMINIO}-admin.clave`), 'utf8')
  for (const [i, vecino] of VECINOS.entries()) {
    const cliente = clientes.find((c) => c.nombre === vecino.nombre)
    if (!cliente) continue
    const cuenta = (await pedir(`/cuentas-corrientes/${cliente.id}`, {}, token, sucursal)).cuerpo
    if ((cuenta?.movimientos ?? []).length > 0) continue
    await pedir(`/clientes/${cliente.id}/tope-fiado`, { method: 'PATCH', body: JSON.stringify({ tope: vecino.tope, clave }) }, token)
    await pedir(
      `/cuentas-corrientes/${cliente.id}/cargos`,
      { method: 'POST', body: JSON.stringify({ monto: vecino.debe, claveIdempotencia: `cuaderno-${SUBDOMINIO}-${i}`, clave }) },
      token,
      sucursal,
    )
    if (vecino.abono && caja) {
      await pedir(
        `/cuentas-corrientes/${cliente.id}/pagos`,
        { method: 'POST', body: JSON.stringify({ monto: vecino.abono, medioPago: 'efectivo', cuentaId: caja.id, claveIdempotencia: `abono-${SUBDOMINIO}-${i}` }) },
        token,
        sucursal,
      )
    }
    console.log(`  fiado de ${vecino.nombre} anotado`)
  }
}

/* ------------------------------------------------------------------ */
/* El cursor                                                            */
/* ------------------------------------------------------------------ */

/** Corre dentro de cada página: dibuja la flecha y el toque, y sigue al mouse de verdad. */
function cursorDibujado() {
  const ESTILO = `
    #vitrina-cursor{position:fixed;left:0;top:0;width:24px;height:24px;margin:-2px 0 0 -5px;pointer-events:none;z-index:2147483647}
    #vitrina-cursor svg{display:block;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.35));transform-origin:5px 2px;transition:transform .12s ease}
    #vitrina-cursor.apretado svg{transform:scale(.85)}
    .vitrina-toque{position:fixed;left:0;top:0;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(0,112,243,.30);pointer-events:none;z-index:2147483646;animation:vitrina-toque .6s ease-out forwards}
    @keyframes vitrina-toque{from{transform:scale(.25);opacity:1}to{transform:scale(1.2);opacity:0}}`
  const FLECHA =
    '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M5 2.5v17.2l4.3-4.1 2.9 6.6 2.9-1.3-2.9-6.5h6.1z" fill="#1a2231" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
  let cursor = null
  let donde = null
  try {
    donde = JSON.parse(sessionStorage.getItem('vitrina-cursor') ?? 'null')
  } catch {
    /* sin almacenamiento, aparece con el primer movimiento */
  }
  const ubicar = (x, y) => {
    donde = { x, y }
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`
    try {
      sessionStorage.setItem('vitrina-cursor', JSON.stringify(donde))
    } catch {
      /* idem */
    }
  }
  const poner = () => {
    if (document.getElementById('vitrina-cursor')) return
    const estilo = document.createElement('style')
    estilo.textContent = ESTILO
    document.head.appendChild(estilo)
    cursor = document.createElement('div')
    cursor.id = 'vitrina-cursor'
    cursor.innerHTML = FLECHA
    cursor.style.transform = donde ? `translate(${donde.x}px, ${donde.y}px)` : 'translate(-60px, -60px)'
    document.documentElement.appendChild(cursor)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', poner)
  else poner()
  window.addEventListener('mousemove', (e) => ubicar(e.clientX, e.clientY), true)
  window.addEventListener(
    'mousedown',
    (e) => {
      cursor?.classList.add('apretado')
      const toque = document.createElement('div')
      toque.className = 'vitrina-toque'
      toque.style.transform = 'none'
      toque.style.left = `${e.clientX}px`
      toque.style.top = `${e.clientY}px`
      document.documentElement.appendChild(toque)
      setTimeout(() => toque.remove(), 700)
    },
    true,
  )
  window.addEventListener('mouseup', () => cursor?.classList.remove('apretado'), true)
}

/* ------------------------------------------------------------------ */
/* Las manos: mover, tocar, escribir                                     */
/* ------------------------------------------------------------------ */

class Manos {
  constructor(pagina) {
    this.pagina = pagina
    this.x = 900
    this.y = 520
  }

  /** Mueve el mouse en curva suave, como una mano: arranca y frena despacio. */
  async mover(x, y, ms = 650) {
    const desde = { x: this.x, y: this.y }
    const distancia = Math.hypot(x - desde.x, y - desde.y)
    if (distancia < 1) return
    const pasos = Math.max(8, Math.round(ms / 16))
    // Una comba leve, perpendicular al camino: en línea recta parece un robot.
    const comba = Math.min(40, distancia * 0.12)
    const nx = -(y - desde.y) / distancia
    const ny = (x - desde.x) / distancia
    const t0 = Date.now()
    for (let i = 1; i <= pasos; i++) {
      const t = i / pasos
      const s = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
      const arco = Math.sin(Math.PI * s) * comba
      await this.pagina.mouse.move(desde.x + (x - desde.x) * s + nx * arco, desde.y + (y - desde.y) * s + ny * arco)
      const falta = t0 + (ms * i) / pasos - Date.now()
      if (falta > 0) await espera(falta)
    }
    this.x = x
    this.y = y
  }

  /** Lo pone donde estaba, sin moverse: después de cambiar de página. */
  async reponer() {
    await this.pagina.mouse.move(this.x + 1, this.y)
    await this.pagina.mouse.move(this.x, this.y)
  }

  /** El centro de un elemento (o un punto dentro de él), en puntos de la ventana. */
  async dondeEsta(elemento, dx = 0.5, dy = 0.5) {
    await elemento.evaluate((el) => el.scrollIntoView({ block: 'nearest' }))
    const caja = await elemento.boundingBox()
    if (!caja) throw new Error('El elemento no se ve')
    return { x: caja.x + caja.width * dx, y: caja.y + caja.height * dy }
  }

  async tocar(elemento, { ms = 650, dx = 0.5, dy = 0.5, antes = 140 } = {}) {
    const { x, y } = await this.dondeEsta(elemento, dx, dy)
    await this.mover(x, y, ms)
    await espera(antes)
    await this.pagina.mouse.down()
    await espera(90)
    await this.pagina.mouse.up()
  }

  async escribir(texto, ritmo = 85) {
    for (const letra of texto) {
      await this.pagina.keyboard.type(letra)
      await espera(ritmo * (0.7 + Math.random() * 0.6))
    }
  }

  /** Baja la página de a poco con la rueda, como se hace con el mouse. */
  async bajar(px, ms = 500) {
    const pasos = Math.max(6, Math.round(ms / 30))
    for (let i = 0; i < pasos; i++) {
      await this.pagina.mouse.wheel({ deltaY: px / pasos })
      await espera(ms / pasos)
    }
  }
}

/** El primer botón (o enlace) visible cuyo texto empieza así. */
async function boton(pagina, texto, { dentro = 'body', exacto = false } = {}) {
  const handle = await pagina.waitForFunction(
    (texto, dentro, exacto) =>
      [...document.querySelectorAll(`${dentro} button, ${dentro} a`)].find((b) => {
        const t = b.textContent.trim().replace(/\s+/g, ' ')
        return (exacto ? t === texto : t.startsWith(texto)) && b.offsetParent !== null && !b.disabled
      }),
    { timeout: 8000 },
    texto,
    dentro,
    exacto,
  )
  return handle.asElement()
}

const textoDe = (pagina) => pagina.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText)
const pesos = (texto) => Number(texto.replace(/[^\d]/g, ''))

/* ------------------------------------------------------------------ */
/* La grabación                                                         */
/* ------------------------------------------------------------------ */

/**
 * Graba por escenas. Cada escena es un screencast aparte: lo que pasa entre
 * una y otra (cargar la página siguiente) no sale en el video.
 */
class Grabacion {
  constructor(pagina, codigo) {
    this.pagina = pagina
    this.codigo = codigo
    this.carpeta = mkdtempSync(join(tmpdir(), `vitrina-${codigo}-`))
    this.escenas = []
    this.cuadros = 0
  }

  async escena(accion) {
    const cdp = await this.pagina.createCDPSession()
    const escena = { cuadros: [], inicio: 0, fin: 0 }
    cdp.on('Page.screencastFrame', (cuadro) => {
      const archivo = join(this.carpeta, `c${String(++this.cuadros).padStart(5, '0')}.jpg`)
      writeFileSync(archivo, Buffer.from(cuadro.data, 'base64'))
      escena.cuadros.push({ archivo, t: cuadro.metadata.timestamp })
      cdp.send('Page.screencastFrameAck', { sessionId: cuadro.sessionId }).catch(() => {})
    })
    escena.inicio = Date.now() / 1000
    this.actual = escena
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1 })
    try {
      await accion()
    } finally {
      escena.fin = Date.now() / 1000
      this.actual = null
      await cdp.send('Page.stopScreencast').catch(() => {})
      await cdp.detach().catch(() => {})
    }
    if (escena.cuadros.length === 0) throw new Error(`${this.codigo}: una escena salió sin cuadros`)
    this.escenas.push(escena)
  }

  /** Cuánto dura lo grabado, en segundos. */
  get duracion() {
    return this.escenas.reduce((suma, e) => suma + (e.fin - e.cuadros[0].t), 0)
  }

  /** Anota este momento como el del póster: la imagen fija que mejor cuenta el clip. */
  marcarPoster() {
    const desde = this.actual?.cuadros[0]?.t ?? this.actual?.inicio ?? Date.now() / 1000
    this.poster = this.duracion + Date.now() / 1000 - desde
  }

  /** Arma el WebM, el MP4 y el póster. */
  armar() {
    const poster = Math.min(this.poster ?? this.duracion / 2, this.duracion - 0.1)
    const lineas = ['ffconcat version 1.0']
    let ultimo = null
    for (const escena of this.escenas) {
      escena.cuadros.forEach((c, i) => {
        const hasta = i + 1 < escena.cuadros.length ? escena.cuadros[i + 1].t : escena.fin
        lineas.push(`file '${c.archivo}'`, `duration ${Math.max(hasta - c.t, 0.001).toFixed(4)}`)
        ultimo = c.archivo
      })
    }
    // El último cuadro se repite para que el demuxer respete su duración, y el
    // largo se fija con -t: ffmpeg 8 le suma al final la duración del repetido.
    lineas.push(`file '${ultimo}'`)
    const largo = ['-t', this.duracion.toFixed(3)]
    const listaDeCuadros = join(this.carpeta, 'cuadros.txt')
    writeFileSync(listaDeCuadros, lineas.join('\n'))

    mkdirSync(SALIDA, { recursive: true })
    // Los cuadros son JPEG (rango completo, BT.601): se pasan a video de rango
    // limitado BT.709 y se rotula, para que el navegador no lave los colores.
    const filtro =
      `crop=${RECORTE.ancho}:${RECORTE.alto}:${RECORTE.x}:${RECORTE.y},fps=${CUADROS_POR_SEGUNDO},` +
      'scale=in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p'
    const color = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    const entrada = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listaDeCuadros, '-vf', filtro, '-an', ...largo, ...color]
    const base = join(SALIDA, this.codigo)
    execFileSync('ffmpeg', [
      ...entrada,
      '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '20', '-tune', 'animation',
      '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
      `${base}.mp4`,
    ])
    execFileSync('ffmpeg', [
      ...entrada,
      '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-row-mt', '1',
      '-deadline', 'good', '-cpu-used', '1', '-pix_fmt', 'yuv420p',
      `${base}.webm`,
    ])
    const png = join(this.carpeta, 'poster.png')
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listaDeCuadros, '-vf', filtro, '-ss', String(poster), '-frames:v', '1', png])
    execFileSync('cwebp', ['-quiet', '-q', '86', '-m', '6', png, '-o', `${base}.webp`])
    rmSync(this.carpeta, { recursive: true, force: true })
    console.log(`listo ${this.codigo} (${this.duracion.toFixed(1)} s)`)
  }
}

/* ------------------------------------------------------------------ */
/* Los cuatro clips                                                     */
/* ------------------------------------------------------------------ */

async function abrir(pagina, manos, ruta) {
  await pagina.goto(`${FRONT}${ruta}`, { waitUntil: 'networkidle0' })
  await espera(700)
  await manos.reponer()
  await espera(150)
}

/** El número de stock de un producto en la tabla de Stock, para señalarlo. */
async function stockDe(pagina, nombre) {
  const caja = await pagina.waitForFunction(
    (nombre) => {
      const fila = [...document.querySelectorAll('tr')].find((tr) => tr.cells[0]?.textContent.includes(nombre) && tr.offsetParent !== null)
      const r = fila?.cells[1]?.getBoundingClientRect()
      return r && r.width > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null
    },
    { timeout: 8000 },
    nombre,
  )
  const r = await caja.jsonValue()
  // A la derecha del número y un poco abajo: que se vea a qué apunta sin taparlo.
  return { x: r.x + r.width - 8, y: r.y + r.height * 0.75 }
}

/** Cuatro productos de lo más vendido, en efectivo con uno de diez lucas, y la boleta. */
async function venderConBoleta(pagina, manos, grabacion) {
  const PRODUCTOS = ['Marraqueta', 'Leche entera Colun', 'Huevos color docena', 'Bebida Sprite']
  manos.x = 960
  manos.y = 560
  await abrir(pagina, manos, '/pos')
  await grabacion.escena(async () => {
    await espera(600)
    for (const nombre of PRODUCTOS) {
      await manos.tocar(await boton(pagina, nombre), { ms: 560, dx: 0.42, dy: 0.45 })
      await espera(320)
    }
    await espera(300)
    await manos.tocar(await pagina.waitForSelector('button[aria-label="Paga con $10.000"]'), { ms: 650 })
    await espera(250)
    // Baja hacia Cobrar por la izquierda, para que se lea el vuelto.
    const cobrar = await manos.dondeEsta(await boton(pagina, 'Cobrar con boleta'), 0.2, 0.5)
    await manos.mover(cobrar.x, cobrar.y, 500)
    await espera(150)
    grabacion.marcarPoster()
    await espera(200)
    await manos.tocar(await boton(pagina, 'Cobrar con boleta'), { ms: 550 })
    await pagina.waitForFunction(() => document.body.innerText.includes('Cobrado'), { timeout: 15000 })
    await manos.mover(manos.x - 120, manos.y - 210, 800)
    // La boleta lista, con su número: "Imprimir ticket" reemplaza a "Preparando la boleta".
    await boton(pagina, 'Imprimir ticket')
    await espera(1400)
    await manos.tocar(await boton(pagina, 'Listo', { exacto: true }), { ms: 650 })
    await manos.mover(960, 560, 700)
    await espera(300)
  })
}

/** Lo que está bajo su mínimo, la factura que trae las marraquetas y el stock repuesto. */
async function stockYCompras(pagina, manos, grabacion) {
  manos.x = 640
  manos.y = 620
  await abrir(pagina, manos, '/inventario')
  await grabacion.escena(async () => {
    await espera(250)
    await manos.tocar(await boton(pagina, 'Para reponer'), { ms: 600 })
    await espera(200)
    const antes = await stockDe(pagina, 'Marraqueta')
    await manos.mover(antes.x, antes.y, 600)
    grabacion.marcarPoster()
    await espera(750)
  })

  await abrir(pagina, manos, '/compras')
  await (await boton(pagina, 'Anotar compra')).click()
  await pagina.waitForSelector('input[placeholder^="Escanea"]')
  // El papel ya viene con el proveedor y el número de la factura: el clip es
  // lo que llegó. El proveedor va primero porque, si no, el formulario lo pide
  // en rojo apenas entra el producto; y se elige por código porque el Chrome
  // sin ventana no dibuja la lista que se despliega.
  const valor = await pagina.$eval('select', (s) =>
    [...s.options].find((o) => o.textContent.includes('Distribuidora Andina'))?.value ?? '',
  )
  await pagina.select('select', valor)
  await pagina.type('input[placeholder="000123"]', '48391')
  await espera(400)
  await grabacion.escena(async () => {
    await espera(150)
    await manos.tocar(await pagina.$('input[placeholder^="Escanea"]'), { ms: 520, dx: 0.3 })
    await manos.escribir('marra', 80)
    const sugerencia = await pagina
      .waitForFunction(
        () =>
          [...document.querySelectorAll('button, li, [role=option]')].find(
            (b) => b.textContent.trim().startsWith('Marraqueta') && b.offsetParent !== null,
          ),
        { timeout: 3000 },
      )
      .catch(() => null)
    await espera(200)
    if (sugerencia?.asElement()) await manos.tocar(sugerencia.asElement(), { ms: 450, dx: 0.2 })
    else await pagina.keyboard.press('Enter')
    const cuantos = await pagina.waitForSelector('input[aria-label="Cuántos llegaron de Marraqueta"]')
    await espera(250)
    await manos.tocar(cuantos, { ms: 480 })
    await cuantos.evaluate((el) => el.select())
    await manos.escribir('24', 110)
    await manos.tocar(await pagina.$('input[aria-label^="Precio neto c/u, Marraqueta"]'), { ms: 420 })
    await manos.escribir('1300', 70)
    await espera(200)
    await manos.mover(1050, 600, 400)
    await manos.bajar(240, 350)
    await espera(100)
    await manos.tocar(await boton(pagina, 'Anotar compra', { exacto: true }), { ms: 450 })
    await pagina.waitForFunction(() => document.body.innerText.includes('Compra anotada'), { timeout: 15000 })
    await espera(250)
  })

  manos.x = 640
  manos.y = 620
  await abrir(pagina, manos, '/inventario')
  await grabacion.escena(async () => {
    await espera(200)
    await manos.tocar(await pagina.waitForSelector('input[placeholder^="Buscar por nombre"]'), { ms: 500, dx: 0.3 })
    await manos.escribir('marra', 70)
    await espera(250)
    const despues = await stockDe(pagina, 'Marraqueta')
    await manos.mover(despues.x, despues.y, 550)
    await espera(1050)
  })
}

/** La libreta, la cuenta de la que más debe y un pago que le baja la deuda. */
async function fiado(pagina, manos, grabacion) {
  manos.x = 760
  manos.y = 330
  await abrir(pagina, manos, '/fiado')
  const deudores = (await pedir('/cuentas-corrientes/deudores', {}, grabacion.token, grabacion.sucursal)).cuerpo?.deudores ?? []
  if (deudores.length === 0) throw new Error('El fiado está vacío: corre sembrar.js')
  await grabacion.escena(async () => {
    await espera(800)
    // La primera fila es la que más debe: ahí está "Ver fiado" y "Anotar pago".
    await manos.tocar(await boton(pagina, 'Ver fiado'), { ms: 750 })
    await espera(1600)
    await manos.tocar(await boton(pagina, 'Cerrar', { exacto: true, dentro: '.anim-velo' }), { ms: 600 })
    await espera(350)
    await manos.tocar(await boton(pagina, 'Anotar pago'), { ms: 650 })
    await pagina.waitForFunction(() => document.body.innerText.includes('Cuánto paga'))
    await espera(600)
    await manos.escribir('10000', 95)
    await espera(450)
    await manos.tocar(await boton(pagina, 'Anotar $10.000', { exacto: true }), { ms: 650 })
    await pagina.waitForFunction(() => !document.body.innerText.includes('Cuánto paga'), { timeout: 15000 })
    await manos.mover(760, 330, 900)
    grabacion.marcarPoster()
    await espera(1700)
  })
}

/** El cajón: lo que debería haber, lo contado y la diferencia. */
async function cierreDeCaja(pagina, manos, grabacion) {
  manos.x = 640
  manos.y = 560
  await abrir(pagina, manos, '/caja')
  const enElCajon = pesos((await textoDe(pagina)).match(/En el cajón debería haber\s*\$([\d.]+)/)?.[1] ?? '')
  if (!enElCajon) throw new Error('La caja no está abierta: corre sembrar.js')
  // Faltan cien pesos: lo de todos los días, y lo que el cierre tiene que mostrar.
  const contado = enElCajon - 100
  await grabacion.escena(async () => {
    await espera(1300)
    await manos.tocar(await boton(pagina, 'Cerrar la caja', { exacto: true }), { ms: 750 })
    await pagina.waitForFunction(() => document.body.innerText.includes('¿Cuánta plata contaste'))
    await espera(600)
    await manos.escribir(String(contado), 130)
    await espera(1000)
    const tarjeta = (await pagina.evaluate(() => document.body.innerText)).match(/ventas con tarjeta suman\s*\$([\d.]+)/)?.[1]
    if (tarjeta) {
      const campos = await pagina.$$('form input')
      await manos.tocar(campos.at(-1), { ms: 650 })
      await manos.escribir(String(pesos(tarjeta)), 110)
    }
    // A descansar a la derecha de la ventana, a la altura de la diferencia: sin tapar nada.
    const veredicto = await pagina.evaluate(() => {
      const el = [...document.querySelectorAll('form *')].find((e) => /^(Faltó|Sobró|Cuadró)/.test(e.textContent.trim()) && e.children.length === 0)
      const ventana = el?.closest('form')?.getBoundingClientRect()
      const r = el?.getBoundingClientRect()
      return r && ventana ? { x: ventana.right + 36, y: r.y + r.height } : null
    })
    await manos.mover(veredicto?.x ?? manos.x + 260, veredicto?.y ?? manos.y - 200, 800)
    grabacion.marcarPoster()
    await espera(2400)
  })
}


const CLIPS = {
  'vender-con-boleta': venderConBoleta,
  'stock-y-compras': stockYCompras,
  fiado,
  'cierre-de-caja': cierreDeCaja,
}

/* ------------------------------------------------------------------ */

async function main() {
  soloLocal()
  const pedidos = process.argv.slice(3)
  const desconocido = pedidos.find((c) => !(c in CLIPS))
  if (desconocido) throw new Error(`No hay clip "${desconocido}". Son: ${Object.keys(CLIPS).join(', ')}`)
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
  await completarElFiado(token, sucursal)

  const navegador = await puppeteer.launch({
    executablePath: buscarChromium(),
    headless: true,
    args: [`--force-device-scale-factor=${ESCALA}`, '--hide-scrollbars', '--lang=es-CL', '--font-render-hinting=none'],
  })
  try {
    const pagina = await navegador.newPage()
    pagina.on('dialog', (d) => d.dismiss().catch(() => {}))
    const zona = zonaDeMediodia()
    await pagina.emulateTimezone(zona)
    const cdp = await pagina.createCDPSession()
    await cdp.send('Emulation.setLocaleOverride', { locale: 'es-CL' }).catch(() => {})
    await pagina.setExtraHTTPHeaders({ 'Accept-Language': 'es-CL,es;q=0.9' })
    // La impresora no existe acá: que el ticket no deje esperando al navegador.
    await pagina.evaluateOnNewDocument(() => {
      window.print = () => {}
    })
    await pagina.evaluateOnNewDocument(cursorDibujado)
    await pagina.setViewport({ ...VENTANA, deviceScaleFactor: ESCALA })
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
    console.log(`  horas escritas en ${zona}`)

    // La invitación a aprender (la ventana y la línea del mostrador) se contesta
    // una vez, antes de grabar: "Ahora no" la guarda para este navegador.
    for (const ruta of ['/inventario', '/pos']) {
      await pagina.goto(`${FRONT}${ruta}`, { waitUntil: 'networkidle0' })
      await espera(900)
      await pagina.evaluate(() =>
        [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Ahora no').forEach((b) => b.click()),
      )
      await espera(300)
    }

    const manos = new Manos(pagina)
    for (const codigo of pedidos.length > 0 ? pedidos : Object.keys(CLIPS)) {
      console.log(`grabando ${codigo}`)
      const grabacion = new Grabacion(pagina, codigo)
      grabacion.token = token
      grabacion.sucursal = sucursal
      try {
        await CLIPS[codigo](pagina, manos, grabacion)
        grabacion.armar()
      } catch (error) {
        rmSync(grabacion.carpeta, { recursive: true, force: true })
        throw error
      }
    }
  } finally {
    await navegador.close()
  }
}

await main()
