import { describe, expect, it } from 'vitest'

/**
 * LA LETRA DE VENDER TIENE QUE CRECER CON EL AJUSTE DE LETRA.
 *
 * "Letra grande" agranda la raíz de la página, así que todo lo que mide en rem
 * crece y lo que mide en px se queda chico. En la cuenta de Vender quedaban
 * tamaños en píxeles y el renglón, el aviso y los medios de pago no crecían:
 * el cajero que necesita letra grande la tenía en todas partes menos donde
 * mira el precio.
 *
 * Se prueba leyendo el código (como `recorrido.test.ts`) porque acá no se
 * montan componentes, ver CONTRIBUTING. No mide el diseño: mide la regla, que
 * es "en esta zona, ningún tamaño de letra en px".
 */
const FUENTES = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })

const ARCHIVOS = [
  '/src/components/cuenta/RenglonDeCuenta.tsx',
  '/src/components/Toaster.tsx',
  '/src/pages/POS.tsx',
]

describe('la letra de la cuenta de Vender', () => {
  it.each(ARCHIVOS)('%s no fija el tamaño de letra en píxeles', (archivo) => {
    expect(FUENTES[archivo].match(/text-\[\d+px\]/g)).toBeNull()
  })

  it('el ancho para abreviar los medios de pago se mide en letras, no en píxeles', () => {
    const pos = FUENTES['/src/pages/POS.tsx']
    const renglon = FUENTES['/src/components/cuenta/RenglonDeCuenta.tsx']
    expect(pos).toContain('@[21.25rem]')
    expect(pos.match(/@\[\d+px\]/g)).toBeNull()
    expect(renglon.match(/@\[\d+px\]/g)).toBeNull()
  })
})
