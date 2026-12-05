/**
 * LA CAJA DE HIGESTIO COMO PROGRAMA DEL COMPUTADOR (Danilo, 30-10-2026: "eso es para el .exe
 * de higestio").
 *
 * Es una ventana sin barra de navegador que abre la caja publicada (`/caja-instalada`). La
 * pantalla NO viene adentro: se carga desde higestio.com, así cada arreglo llega solo, sin
 * bajar el programa de nuevo. Es la misma idea que el programa del restaurant
 * (higestio-restaurant/escritorio).
 *
 * El programa es SOLO la caja. Después de entrar, el sistema manda a su pantalla de inicio;
 * acá esa navegación se devuelve a la caja, y lo que es del sistema (Ir al sistema, la ayuda)
 * se abre en el navegador de siempre.
 *
 *   npm run abrir          contra producción
 *   npm run abrir:local    contra el front local (npm run dev en la raíz)
 *   --url <dirección>      contra cualquier otra
 */
const { app, BrowserWindow, ipcMain, Menu, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const PRODUCCION = 'https://higestio.com/caja-instalada'

function direccionPedida() {
  const i = process.argv.indexOf('--url')
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1]
  return process.env.HIGESTIO_URL || PRODUCCION
}

const DIRECCION = new URL(direccionPedida())
const ORIGEN = DIRECCION.origin
const LA_CAJA = new URL('/caja-instalada', ORIGEN).href

// Lo que se puede mostrar dentro del programa además de la caja: entrar y recuperar la clave.
// Todo lo demás del sistema va al navegador.
const PARA_ENTRAR = ['/login', '/registro', '/olvide-mi-clave', '/nueva-clave', '/verificar-correo']

// LAS MÁQUINAS DE TARJETAS LE HABLAN AL AGENTE EN EL COMPUTADOR (http://localhost:7772). En
// Chrome eso pasa por Local Network Access, que pregunta una vez; en el programa no hay a quién
// preguntarle, así que el permiso se da solo, pero únicamente a la caja (ver `esNuestro`).
app.commandLine.appendSwitch('disable-features', 'LocalNetworkAccessChecks')

/** Lo que se abre adentro del programa: higestio.com y nada más. */
function esNuestro(direccion) {
  try {
    return new URL(direccion).origin === ORIGEN
  } catch {
    return false
  }
}

/** ¿Esta dirección se queda en el programa, o es del sistema y va al navegador? */
function esDeLaCaja(direccion) {
  if (!esNuestro(direccion)) return false
  const ruta = new URL(direccion).pathname
  return ruta.startsWith('/caja-instalada') || PARA_ENTRAR.some((p) => ruta.startsWith(p))
}

// Un solo programa abierto: el segundo doble clic trae al frente el que ya estaba, para que
// la caja no quede con dos ventanas cobrando lo mismo.
if (!app.requestSingleInstanceLock()) app.quit()

let ventana = null

function abrirVentana() {
  ventana = new BrowserWindow({
    title: 'HiGestio Caja',
    icon: path.join(__dirname, 'recursos', 'icon.png'),
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'puente.js'),
    },
  })
  ventana.maximize()
  ventana.once('ready-to-show', () => ventana.show())

  // La caja muestra un botón de pantalla completa: se le avisa cada vez que entra o sale, sea
  // por el botón o por F11, para que el botón diga lo que corresponde.
  const avisarLaPantalla = () => ventana.webContents.send('caja:cambio-pantalla-completa', ventana.isFullScreen())
  ventana.on('enter-full-screen', avisarLaPantalla)
  ventana.on('leave-full-screen', avisarLaPantalla)

  // Una ventana nueva (el Excel, el SII, la ayuda) va al navegador de siempre: esta no tiene
  // barra para volver ni para ver dónde se está.
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  ventana.webContents.on('will-navigate', (evento, url) => {
    if (esDeLaCaja(url)) return
    evento.preventDefault()
    void shell.openExternal(url)
  })

  // DESPUÉS DE ENTRAR, el sistema navega dentro de la página (sin recargar) a su inicio, que
  // en el programa no existe. Esa navegación no pasa por `will-navigate`: se ve acá y se
  // devuelve a la caja. "Ir al sistema" desde la caja también llega por acá, y ese sí se abre
  // en el navegador.
  ventana.webContents.on('did-navigate-in-page', (_evento, url, principal) => {
    if (!principal || esDeLaCaja(url)) return
    if (esNuestro(url) && new URL(url).pathname !== '/') void shell.openExternal(url)
    void ventana.loadURL(LA_CAJA)
  })

  // Sin internet y sin nada guardado todavía: en vez de la página en blanco de Chromium, una
  // que lo dice y vuelve a probar sola.
  ventana.webContents.on('did-fail-load', (_evento, codigo, _descripcion, url, principal) => {
    if (!principal || codigo === -3) return // -3: se canceló porque empezó otra carga
    void ventana.loadFile(path.join(__dirname, 'sin-conexion.html'), { query: { volver: url || DIRECCION.href } })
  })

  // Las teclas de un navegador que sirven en la caja: recargar si algo se ve raro y pantalla
  // completa. Sin menú, Electron no las trae. F12 NO abre las herramientas: en la caja es Cobrar.
  ventana.webContents.on('before-input-event', (evento, tecla) => {
    if (tecla.type !== 'keyDown') return
    const control = tecla.control || tecla.meta
    if (tecla.key === 'F5' || (control && tecla.key.toLowerCase() === 'r')) {
      evento.preventDefault()
      ventana.webContents.reload()
    } else if (tecla.key === 'F11') {
      evento.preventDefault()
      ventana.setFullScreen(!ventana.isFullScreen())
    } else if (control && tecla.shift && tecla.key.toLowerCase() === 'i' && !app.isPackaged) {
      ventana.webContents.toggleDevTools()
    }
  })

  void ventana.loadURL(DIRECCION.href)
}

app.on('second-instance', () => {
  if (!ventana) return
  if (ventana.isMinimized()) ventana.restore()
  ventana.focus()
})

/**
 * IGUAL EN WINDOWS Y EN MAC (Danilo, 30-10-2026: "para windows y para mac tienen que estar
 * iguales"). En Windows el programa va sin menú. En el Mac no se puede sacar la barra de
 * arriba, y sin menú tampoco funcionan Cmd+C, Cmd+V ni Cmd+Q: se deja lo mínimo, con los
 * nombres que pone el propio Mac en su idioma (los `role`).
 */
function menuDelPrograma() {
  if (process.platform !== 'darwin') return null
  return Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { role: 'windowMenu' },
  ])
}

// ---------- Imprimir directo ----------

/**
 * IMPRIMIR SIN EL CUADRO DE IMPRESIÓN (Danilo, 31-10-2026: "tiene que imprimir directo sin el
 * dialogo de impresion"). En un navegador `window.print()` siempre pregunta; acá la página le
 * pide al programa que imprima y sale directo, con el mismo papel de 80 mm que arma la página.
 *
 * Va a la impresora elegida en la caja (Impresora, en el menú de la persona) o, si no se eligió
 * ninguna o ya no está, a la que el computador tiene por defecto. Lo elegido queda en
 * ajustes.json, en la carpeta del programa en este computador.
 */
const AJUSTES = () => path.join(app.getPath('userData'), 'ajustes.json')

function leerAjustes() {
  try {
    return JSON.parse(fs.readFileSync(AJUSTES(), 'utf8'))
  } catch {
    return {}
  }
}

function guardarAjustes(ajustes) {
  try {
    fs.writeFileSync(AJUSTES(), JSON.stringify(ajustes, null, 2))
  } catch {
    /* sin permiso para escribir: se sigue imprimiendo en la de por defecto */
  }
}

/** Solo la caja de higestio.com puede pedir estas cosas, no otra página que se cuele. */
function desdeLaCaja(evento) {
  return esNuestro(evento.senderFrame?.url ?? '')
}

async function lasImpresoras(contenido) {
  const lista = await contenido.getPrintersAsync()
  return lista.map((i) => ({ nombre: i.name, texto: i.displayName || i.name, porDefecto: Boolean(i.isDefault) }))
}

ipcMain.handle('caja:impresoras', async (evento) => (desdeLaCaja(evento) ? lasImpresoras(evento.sender) : []))

ipcMain.handle('caja:impresora-elegida', (evento) => (desdeLaCaja(evento) ? leerAjustes().impresora ?? null : null))

ipcMain.handle('caja:elegir-impresora', (evento, nombre) => {
  if (!desdeLaCaja(evento)) return
  guardarAjustes({ ...leerAjustes(), impresora: typeof nombre === 'string' && nombre ? nombre : null })
})

ipcMain.handle('caja:imprimir', async (evento) => {
  if (!desdeLaCaja(evento)) return { ok: false, motivo: 'No es la caja' }
  const impresoras = await lasImpresoras(evento.sender)
  if (impresoras.length === 0) return { ok: false, motivo: 'Este computador no tiene impresoras' }
  const elegida = leerAjustes().impresora
  const destino =
    impresoras.find((i) => i.nombre === elegida) ?? impresoras.find((i) => i.porDefecto) ?? impresoras[0]
  return new Promise((listo) => {
    evento.sender.print(
      { silent: true, printBackground: true, deviceName: destino.nombre, margins: { marginType: 'none' } },
      (ok, motivo) => listo(ok ? { ok: true } : { ok: false, motivo: motivo || 'No se pudo imprimir' }),
    )
  })
})

// ---------- Pantalla completa ----------

/**
 * EL BOTÓN DE PANTALLA COMPLETA DE LA CAJA (04-11-2026). Es la misma de F11: la de la ventana,
 * que tapa también la barra de tareas. Esc NO se maneja acá: lo decide la página, porque en la
 * caja Esc también vuelve de Cobrar y borra el buscador, y solo ella sabe si hay algo abierto
 * (ver src/caja-instalada/lib/pantalla-completa.ts).
 */
ipcMain.handle('caja:pantalla-completa', (evento, si) => {
  if (!desdeLaCaja(evento) || !ventana) return
  ventana.setFullScreen(si === true)
})

ipcMain.handle('caja:esta-en-pantalla-completa', (evento) =>
  desdeLaCaja(evento) && ventana ? ventana.isFullScreen() : false,
)

app.whenReady().then(() => {
  Menu.setApplicationMenu(menuDelPrograma())

  // Los permisos que pide la pantalla (avisos, red local, portapapeles) se dan solo a ella.
  session.defaultSession.setPermissionRequestHandler((contenido, _permiso, responder) => {
    responder(esNuestro(contenido.getURL()))
  })
  session.defaultSession.setPermissionCheckHandler((_contenido, _permiso, origen) => esNuestro(origen))

  abrirVentana()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) abrirVentana()
  })
})

// Cerrar la ventana es cerrar la caja, en los dos: en el Mac los programas suelen quedar
// abiertos sin ventana, pero una caja escondida que sigue subiendo ventas confunde.
app.on('window-all-closed', () => app.quit())
