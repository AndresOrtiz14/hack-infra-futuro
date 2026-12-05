import { describe, expect, it } from 'vitest'
import { leerActividades, textoDeActividades } from './actividades-economicas'

describe('los códigos de actividad económica', () => {
  it('DOS CÓDIGOS SEPARADOS POR COMA QUEDAN COMO DOS, no pegados en uno de 12 cifras', () => {
    expect(leerActividades('471100, 472101')).toEqual([471100, 472101])
    expect(leerActividades('471100,472101')).toEqual([471100, 472101])
  })

  it('la coma recién escrita no se pierde: el texto se relee igual al seguir escribiendo', () => {
    // Así se ve el campo tecla a tecla: con la coma al final todavía hay un solo código.
    expect(leerActividades('471100,')).toEqual([471100])
    expect(leerActividades('471100, 4')).toEqual([471100, 4])
  })

  it('acepta punto y coma o espacio, y descarta lo que no es un código', () => {
    expect(leerActividades('471100; 472101')).toEqual([471100, 472101])
    expect(leerActividades('471100 472101')).toEqual([471100, 472101])
    expect(leerActividades('471100, abc')).toEqual([471100])
    expect(leerActividades('')).toEqual([])
  })

  it('los guardados se muestran separados para poder seguir editándolos', () => {
    expect(textoDeActividades([471100, 472101])).toBe('471100, 472101')
    expect(textoDeActividades([])).toBe('')
  })
})
