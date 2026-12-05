/// <reference types="vitest/config" />
import { createHash } from 'node:crypto'
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { ARCHIVO_DEL_TRABAJADOR, armazonDeLaCaja, hojasDeLetrasDel, type PiezaDelArmado } from './src/caja-instalada/armazon/lista.ts'
import escribirExcel from 'write-excel-file/node'
import { PLANILLAS_GRATIS, type CodigoDePlanilla } from './src/lib/vitrina/planillas.ts'
import { OPCIONES_DEL_LIBRO, hojasDeLaPlanilla } from './src/lib/vitrina/planillas-en-excel.ts'

/** Los archivos de una carpeta, con su camino relativo a ella. */
function listar(carpeta: string, base = carpeta): string[] {
  let nombres: string[]
  try {
    nombres = readdirSync(carpeta)
  } catch {
    return []
  }
  return nombres.flatMap((nombre) => {
    const camino = join(carpeta, nombre)
    return statSync(camino).isDirectory() ? listar(camino, base) : [relative(base, camino).split('\\').join('/')]
  })
}

/**
 * EL ARMAZÓN DE LA CAJA INSTALADA (30-10-2026, ver `src/caja-instalada/armazon/`).
 *
 * Arma el service worker de la caja como `/sw-caja.js` (en la raíz y sin
 * hash: el navegador lo busca siempre en la misma dirección) y le escribe
 * adentro la lista de lo que tiene que guardar al instalarse: la pantalla de
 * la caja, la entrada y el trozo de la caja con lo que importan, y los íconos
 * (`armazonDeLaCaja`). La versión sale de esa lista: cada vez que se publica
 * algo nuevo cambia, y el trabajador nuevo borra el armazón viejo. Escrito a
 * mano, sin plugins, como el del restaurant: es una lista y tres reemplazos.
 * Solo en el armado de la app; ni en desarrollo ni en el prerenderizado.
 */
function elArmazonDeLaCaja(): Plugin {
  const entrada = fileURLToPath(new URL('./src/caja-instalada/armazon/sw.ts', import.meta.url))
  let publico = ''
  return {
    name: 'higestio-armazon-de-la-caja',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      publico = config.publicDir
    },
    buildStart() {
      this.emitFile({ type: 'chunk', id: entrada, fileName: ARCHIVO_DEL_TRABAJADOR })
    },
    generateBundle(_opciones, bundle) {
      const sw = bundle[ARCHIVO_DEL_TRABAJADOR]
      if (!sw || sw.type !== 'chunk') return this.error(`No se armó el service worker de la caja (${ARCHIVO_DEL_TRABAJADOR}).`)
      if (sw.imports.length > 0) return this.error('El service worker de la caja no puede importar otros archivos: tiene que ir solo.')
      const piezas: Record<string, PiezaDelArmado> = {}
      for (const [archivo, pieza] of Object.entries(bundle)) {
        piezas[archivo] =
          pieza.type === 'chunk'
            ? {
                tipo: 'chunk',
                esEntrada: pieza.isEntry,
                modulo: pieza.facadeModuleId,
                importa: pieza.imports,
                css: [...(pieza.viteMetadata?.importedCss ?? [])],
                recursos: [...(pieza.viteMetadata?.importedAssets ?? [])],
              }
            : { tipo: 'asset' }
      }
      const armazon = armazonDeLaCaja(piezas, listar(publico))
      if (!armazon.some((f) => f.endsWith('.js') && f !== `/${ARCHIVO_DEL_TRABAJADOR}`)) {
        return this.error('La lista del armazón de la caja salió sin archivos de la app.')
      }
      const html = bundle['index.html']
      const letras = hojasDeLetrasDel(html && html.type === 'asset' ? String(html.source) : '')
      const version = createHash('sha1').update(armazon.join('\n')).digest('hex').slice(0, 12)
      const poner = (codigo: string, marca: string, valor: string) => {
        const patron = new RegExp(`(["'\`])%%${marca}%%\\1`)
        if (!patron.test(codigo)) this.error(`El service worker de la caja no trae la marca %%${marca}%%.`)
        return codigo.replace(patron, JSON.stringify(valor))
      }
      sw.code = poner(poner(poner(sw.code, 'ARMAZON', JSON.stringify(armazon)), 'LETRAS', JSON.stringify(letras)), 'VERSION', version)
    },
  }
}

/**
 * LAS PLANILLAS GRATIS DE /herramientas (24-11-2026, ver
 * `src/lib/vitrina/planillas-en-excel.ts`).
 *
 * Al construir, escribe cada Excel en `dist/herramientas/`: un archivo de
 * verdad, con su dirección, que se baja con un enlace común, sin registrarse
 * y sin que corra nada en el navegador. No se guardan en el repositorio: salen
 * siempre del mismo código que las pruebas revisan. En desarrollo se arman al
 * pedirlas, para que el botón de bajar ande igual.
 */
function lasPlanillasGratis(): Plugin {
  const codigos = Object.keys(PLANILLAS_GRATIS) as CodigoDePlanilla[]
  const armar = (codigo: CodigoDePlanilla) => escribirExcel(hojasDeLaPlanilla(codigo), OPCIONES_DEL_LIBRO).toBuffer()
  return {
    name: 'higestio-planillas-gratis',
    async generateBundle() {
      for (const codigo of codigos) {
        this.emitFile({ type: 'asset', fileName: PLANILLAS_GRATIS[codigo].archivo.slice(1), source: await armar(codigo) })
      }
    },
    configureServer(servidor) {
      servidor.middlewares.use((peticion, respuesta, seguir) => {
        const ruta = (peticion.url ?? '').split('?')[0]
        const codigo = codigos.find((c) => PLANILLAS_GRATIS[c].archivo === ruta)
        if (codigo === undefined) return seguir()
        armar(codigo).then(
          (archivo) => {
            respuesta.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            respuesta.end(archivo)
          },
          (error: unknown) => seguir(error),
        )
      })
    },
  }
}

// El backend expone TODA la api bajo /api. Acá el proxy manda /api a :3220 SIN
// tocar la ruta, así en desarrollo el front usa rutas relativas y no hay que
// configurar ninguna dirección ni pelear con CORS: para el navegador, todo
// viene del mismo lugar.
//
// En producción ya no es así. Hasta el 14-08-2026 el backend servía además las
// pantallas desde su propio dominio y por eso tampoco había CORS; desde que
// cada uno vive en su repositorio y su servicio, hay que decirle al front dónde
// está la API con `VITE_API_URL`, y el backend tiene que aceptar ese origen en
// `CORS_ORIGINS`. Si falta cualquiera de las dos, la pantalla queda en blanco
// sin ningún error del lado del servidor.
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), ...(isSsrBuild ? [] : [elArmazonDeLaCaja(), lasPlanillasGratis()])],
  build: {
    // El mapa de qué trozo es cada pantalla (dist/.vite/manifest.json). Lo lee
    // `scripts/prerender.mjs` para que la vitrina prerenderizada pida su trozo
    // junto con el HTML, sin esperar a que arranque la aplicación.
    manifest: !isSsrBuild,
    // El build del prerenderizado (dist-ssr) solo deja la función que dibuja
    // las páginas: no necesita copiar los 14 MB de public, que ya están en dist.
    copyPublicDir: !isSsrBuild,
  },
  test: {
    // Vitest entrega vacío todo `.css`, incluso pedido con `?raw`. index.css se
    // deja pasar para que `lib/tema.test.ts` mida la paleta oscura de verdad.
    css: { include: [/\/src\/index\.css/] },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3220',
        changeOrigin: true,
      },
    },
  },
}))
