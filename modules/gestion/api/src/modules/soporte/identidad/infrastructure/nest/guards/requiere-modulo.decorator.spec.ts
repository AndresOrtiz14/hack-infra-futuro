import { ModuloDesconocidoException } from '@modules/identidad/identidad.exceptions';
import { ModuloSistema } from '@modules/identidad/domain/value-objects/modulo-sistema.vo';
import type { ClaveModulo } from '@modules/identidad/domain/value-objects/modulo-sistema.vo';

/**
 * Lo que se prueba acá es el TIPO, no el runtime: que una clave mal escrita en
 * un `@RequiereModulo` no compile.
 *
 * El síntoma que evita es el peor de encontrar. `@RequiereModulo('inventaroi')`
 * no rompe nada al arrancar: ninguna clave otorgada matchea el typo, así que el
 * `ModuloGuard` responde 403 a todo el mundo salvo al admin —que pasa siempre—.
 * O sea que anda perfecto cuando lo prueba el dueño y está muerto para el resto
 * del negocio.
 *
 * Quien hace valer el `@ts-expect-error` es `npm run typecheck`: si `ClaveModulo`
 * volviera a ser `string` la línea compilaría, el directivo quedaría sin usar y
 * tsc daría error ahí mismo.
 */
describe('RequiereModulo: las claves son un catálogo cerrado', () => {
  it('una clave con typo no compila', () => {
    // @ts-expect-error 'inventaroi' no existe en el catálogo de módulos
    const conTypo: ClaveModulo = 'inventaroi';

    // La contraparte en runtime, para que el test también diga algo al correr:
    // esa misma clave tampoco existe para el dominio.
    expect(() => ModuloSistema.desdeClave(conTypo)).toThrow(ModuloDesconocidoException);
  });

  it('una clave del catálogo compila y el dominio la acepta', () => {
    const buena: ClaveModulo = 'inventario';

    expect(ModuloSistema.desdeClave(buena).clave).toBe('inventario');
  });
});
