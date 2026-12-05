/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * LAS TRES PANTALLAS DE CIERRE PIDEN LA BANDEJA DE AHORA (hallazgo 1.2 del
 * ciclo del 01-12). La lógica se prueba en `bandeja-de-ventas-sin-cobro.test.ts`;
 * acá se revisa que cada cierre la use: una lectura al abrir y otra antes de
 * mandar el cierre al servidor, que no frena por su cuenta. Sin DOM en los
 * tests, se lee el código de cada pantalla.
 */
const PANTALLAS = ['../pages/Caja.tsx', '../pages/CajaSimple.tsx', '../caja-instalada/pages/Cerrar.tsx']

describe('el cierre lee la bandeja de ventas sin cobro al día', () => {
  for (const pantalla of PANTALLAS) {
    it(`${pantalla.split('/').pop()} la pide al abrir y justo antes de cerrar`, () => {
      const codigo = readFileSync(fileURLToPath(new URL(pantalla, import.meta.url)), 'utf8')
      expect(codigo).toContain('useBandejaAlDiaAlCerrar()')
      const antes = codigo.indexOf('await frenoConLaBandejaAlDia()')
      const cerrar = codigo.indexOf('cajaApi.cerrarCaja(')
      expect(antes).toBeGreaterThan(-1)
      expect(antes).toBeLessThan(cerrar)
    })
  }
})
