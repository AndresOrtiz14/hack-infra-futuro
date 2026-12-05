/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ANCHOS_CHICOS, FOTOS_CON_VERSIONES, versionChica, versionesDeLaFoto } from './imagenes-de-la-vitrina'

/** El ancho de un .webp leído de su cabecera (VP8, VP8L o VP8X). */
function anchoDelWebp(ruta: string): number {
  const b = readFileSync(ruta)
  const tipo = b.toString('ascii', 12, 16)
  if (tipo === 'VP8 ') return b.readUInt16LE(26) & 0x3fff
  if (tipo === 'VP8L') return 1 + (((b[22] & 0x3f) << 8) | b[21])
  if (tipo === 'VP8X') return 1 + b.readUIntLE(24, 3)
  throw new Error(`${ruta} no es un webp conocido`)
}

// Con `fileURLToPath` y no con `.pathname`: en Windows `.pathname` da
// "/C:/Users/…" y Node lo lee como "C:\C:\Users\…". En Mac y Linux da lo mismo.
const enPublic = (src: string) => fileURLToPath(new URL(`../../public${src}`, import.meta.url))

describe('las fotos de la vitrina en varios tamaños', () => {
  it('cada foto tiene sus versiones chicas en public/vitrina, del ancho que dicen', () => {
    for (const foto of FOTOS_CON_VERSIONES) {
      for (const ancho of ANCHOS_CHICOS) {
        expect(anchoDelWebp(enPublic(versionChica(foto, ancho))), versionChica(foto, ancho)).toBe(ancho)
      }
    }
  })

  it('el srcset lleva las chicas y la original con su ancho', () => {
    expect(versionesDeLaFoto('/vitrina/mostrador.webp', 2560)).toBe(
      '/vitrina/mostrador-800.webp 800w, /vitrina/mostrador-1280.webp 1280w, /vitrina/mostrador.webp 2560w',
    )
  })

  it('una versión que no es más chica que la original no se ofrece', () => {
    expect(versionesDeLaFoto('/vitrina/modulo-caja.webp', 1000)).toBe('/vitrina/modulo-caja-800.webp 800w, /vitrina/modulo-caja.webp 1000w')
  })

  it('una foto sin versiones queda como estaba', () => {
    expect(versionesDeLaFoto('/vitrina/ticket.webp', 604)).toBeUndefined()
  })
})
