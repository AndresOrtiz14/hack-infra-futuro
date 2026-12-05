import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { EVENTOS_QUE_NO_SE_AUDITAN, TRADUCCION_DE_EVENTOS } from './traduccion-de-eventos';
import { TITULOS_DE_LA_BITACORA } from '../../domain/titulos-de-la-bitacora';

const SRC = join(__dirname, '../../../../..');

/** Todos los `.ts` del código (sin los tests), recorriendo carpetas. */
function archivos(carpeta: string): string[] {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return nombre === 'node_modules' ? [] : archivos(ruta);
    return ruta.endsWith('.ts') && !ruta.endsWith('.spec.ts') ? [ruta] : [];
  });
}

/**
 * Los nombres de TODOS los eventos de dominio del código, leídos de su
 * declaración (`readonly eventName = '...'`). Se leen del texto y no de las
 * clases a propósito: importarlas acá obligaría a identidad a conocer a ventas
 * y a fiscal, que es justo lo que la bitácora no hace.
 */
function eventosDelCodigo(): string[] {
  const nombres = new Set<string>();
  for (const archivo of archivos(SRC)) {
    for (const [, nombre] of readFileSync(archivo, 'utf8').matchAll(/eventName\s*(?::\s*string\s*)?=\s*'([^']+)'/g)) {
      nombres.add(nombre);
    }
  }
  return [...nombres].sort();
}

/**
 * TODAS las claves finas (`que`) que el código escribe en la bitácora: las de
 * `@Auditar` en las rutas y las de `TRADUCCION_DE_EVENTOS` (también las que se
 * eligen según el evento, que se leen de la función). Siempre llevan un punto
 * ("caja.retiro"); `porque:` y otras propiedades parecidas no cuentan.
 */
function clavesDeLaBitacoraDelCodigo(): string[] {
  const claves = new Set<string>();
  const CLAVE = /(?<![A-Za-z_])que:\s*'([a-z0-9-]+(?:\.[a-z0-9-]+)+)'/g;
  // La que se elige según el pedido (`que: ({ body }) => ... ? 'a.b' : 'c.d'`):
  // se leen las claves de esa línea.
  const SEGUN_EL_PEDIDO = /(?<![A-Za-z_])que:\s*\([^)]*\)\s*=>[^\n]*/g;
  for (const archivo of archivos(SRC)) {
    const fuente = readFileSync(archivo, 'utf8');
    for (const [, clave] of fuente.matchAll(CLAVE)) claves.add(clave);
    for (const [linea] of fuente.matchAll(SEGUN_EL_PEDIDO)) {
      for (const [, clave] of linea.matchAll(/'([a-z0-9-]+(?:\.[a-z0-9-]+)+)'/g)) claves.add(clave);
    }
  }
  for (const traduccion of Object.values(TRADUCCION_DE_EVENTOS)) {
    if (typeof traduccion.que === 'string') claves.add(traduccion.que);
    else for (const [, clave] of traduccion.que.toString().matchAll(/'([a-z0-9-]+(?:\.[a-z0-9-]+)+)'/g)) claves.add(clave);
  }
  return [...claves].sort();
}

/**
 * LA CLAVE NUEVA TAMBIÉN NECESITA SU FRASE (revisión del 24-10-2026). La tabla
 * de eventos de abajo solo miraba los eventos de dominio; lo que se anota con
 * `@Auditar` en una ruta no lo revisaba nadie, y `venta.envio-revisado` y
 * `caja.deposito-anulado` llegaron sin título.
 */
describe('El título de cada clave de la bitácora', () => {
  const claves = clavesDeLaBitacoraDelCodigo();

  it('encuentra las claves del código (si da pocas, el recorrido está roto)', () => {
    expect(claves.length).toBeGreaterThan(50);
    expect(claves).toEqual(expect.arrayContaining(['caja.retiro', 'venta.anulada', 'venta.descartada', 'fiado.pago-con-clave']));
  });

  it('cada clave que el código escribe tiene su título en palabras', () => {
    // Si esto falla: agrega la clave a TITULOS_DE_LA_BITACORA con lo que pasó,
    // en palabras del comerciante ("Anuló un retiro").
    expect(claves.filter((clave) => !(clave in TITULOS_DE_LA_BITACORA))).toEqual([]);
  });

  it('los títulos hablan como el comerciante: sin guiones de separador ni la clave cruda', () => {
    const malos = Object.entries(TITULOS_DE_LA_BITACORA).filter(
      ([clave, titulo]) => titulo.trim() === '' || /\s[-–—]\s/.test(titulo) || titulo.includes(clave),
    );
    expect(malos).toEqual([]);
  });
});

describe('La tabla de eventos de la bitácora', () => {
  const conocidos = eventosDelCodigo();

  it('encuentra los eventos del código (si da cero, el recorrido está roto y el test no prueba nada)', () => {
    expect(conocidos.length).toBeGreaterThan(40);
    expect(conocidos).toEqual(expect.arrayContaining(['comprobante.anulado', 'caja.cerrada', 'usuario.creado']));
  });

  it('cada evento del código se anota o dice por qué no: uno nuevo no puede quedar afuera por olvido', () => {
    const sinDecidir = conocidos.filter(
      (nombre) => !(nombre in TRADUCCION_DE_EVENTOS) && !(nombre in EVENTOS_QUE_NO_SE_AUDITAN),
    );
    // Si esto falla: agrega el evento a TRADUCCION_DE_EVENTOS (con su `que` y
    // su detalle en palabras) o a EVENTOS_QUE_NO_SE_AUDITAN con el porqué.
    expect(sinDecidir).toEqual([]);
  });

  it('ninguno está en las dos listas', () => {
    expect(Object.keys(TRADUCCION_DE_EVENTOS).filter((n) => n in EVENTOS_QUE_NO_SE_AUDITAN)).toEqual([]);
  });

  it('no hay nombres viejos: cada uno de las listas existe en el código', () => {
    const listados = [...Object.keys(TRADUCCION_DE_EVENTOS), ...Object.keys(EVENTOS_QUE_NO_SE_AUDITAN)];
    expect(listados.filter((n) => !conocidos.includes(n))).toEqual([]);
  });

  it('cada "no se audita" trae su porqué', () => {
    expect(Object.entries(EVENTOS_QUE_NO_SE_AUDITAN).filter(([, porque]) => porque.trim().length < 10)).toEqual([]);
  });

  it('de las ventas emitidas solo se anota la sin costo, con su número y su plata (29-11-2026)', () => {
    const emitido = TRADUCCION_DE_EVENTOS['comprobante.emitido'];
    const base = { eventName: 'comprobante.emitido', aggregateId: 'v', occurredOn: new Date(), folio: 45, total: { pesos: 13980 } };
    const conForma = (valor: string) => ({ ...base, snapshot: { formaPago: { valor } } });
    expect(emitido.si?.(conForma('sin_costo'))).toBe(true);
    expect(emitido.si?.(conForma('contado'))).toBe(false);
    expect(emitido.si?.(conForma('credito'))).toBe(false);
    expect(emitido.si?.(base)).toBe(false);
    expect(emitido.detalle(conForma('sin_costo'))).toBe(
      'Emitió sin costo la venta N° 45 por $13.980: la mercadería sale sin cobrarse',
    );
  });

  it('anular una venta rechazada dice cómo se devolvió la plata; descartar un borrador, no', () => {
    const anulado = TRADUCCION_DE_EVENTOS['comprobante.anulado'];
    const base = { eventName: 'comprobante.anulado', aggregateId: 'v', occurredOn: new Date() };
    expect(anulado.detalle({ ...base, folio: 7, formaDevolucion: 'efectivo', total: 12000 })).toBe(
      'Anuló la venta N° 7 y devolvió $12.000 en efectivo',
    );
    expect(anulado.detalle({ ...base, folio: 7 })).toBe('Anuló la venta N° 7');
    expect(anulado.detalle({ ...base, folio: 0 })).toBe('Descartó el borrador');
  });

  it('el traspaso entre locales se cuenta de dónde a dónde, y lo que faltó como merma con su plata', () => {
    const base = {
      aggregateId: 't',
      occurredOn: new Date(),
      numero: 4,
      origenNombre: 'Centro',
      destinoNombre: 'Norte',
    };
    const t = TRADUCCION_DE_EVENTOS;
    expect(t['traspaso.enviado'].detalle({ ...base, eventName: 'traspaso.enviado', unidades: 24 })).toBe(
      'Envió el traspaso N° 4 de Centro a Norte: 24 unidades',
    );
    expect(t['traspaso.recibido'].detalle({ ...base, eventName: 'traspaso.recibido', conDiferencias: true })).toBe(
      'Recibió el traspaso N° 4 de Centro a Norte, con diferencias',
    );
    expect(t['traspaso.recibido'].detalle({ ...base, eventName: 'traspaso.recibido', deUna: true })).toBe(
      'Envió y recibió de una el traspaso N° 4 de Centro a Norte, completo',
    );
    const faltante = t['traspaso.con-faltante'];
    expect(typeof faltante.que === 'string' ? faltante.que : '').toBe('stock.merma');
    expect(
      faltante.detalle({
        ...base,
        eventName: 'traspaso.con-faltante',
        faltantes: [{ descripcion: 'Coca 1,5 L', cantidad: 3 }],
        costo: 2700,
      }),
    ).toBe('Faltó en el traspaso N° 4: 3 Coca 1,5 L ($2.700 al costo)');
    expect(t['traspaso.anulado'].detalle({ ...base, eventName: 'traspaso.anulado', yaHabiaSalido: true })).toBe(
      'Anuló el traspaso N° 4 de Centro a Norte; la mercadería volvió a Centro',
    );
  });

  it('los detalles hablan como el comerciante: sin guiones de separador', () => {
    const ejemplo = {
      eventName: 'x',
      aggregateId: 'a',
      occurredOn: new Date(),
      folio: 12,
      motivo: 'Devolución',
      precioAnterior: { pesos: 1000 },
      precioNuevo: { pesos: 1200 },
      costoAnterior: null,
      costoNuevo: { pesos: 500 },
      descuadre: -2000,
      monto: { pesos: 3000 },
      total: 3000,
      username: 'maria',
      nombre: 'Centro',
      numero: 4,
      glosa: 'RUT receptor inválido',
      tipoDte: 39,
      folioAnulado: 11,
      receptorCorregido: true,
      conCambios: false,
      formaDevolucion: 'efectivo',
    };
    for (const [nombre, t] of Object.entries(TRADUCCION_DE_EVENTOS)) {
      const detalle = t.detalle(ejemplo);
      expect([nombre, detalle]).toEqual([nombre, expect.not.stringMatching(/ - | — |undefined|null|NaN/)]);
    }
  });
  it('la factura que sale al cliente dice a qué correo, y si salió sola o la mandó alguien', () => {
    const enviado = TRADUCCION_DE_EVENTOS['dte.enviado-al-receptor'];
    const base = {
      eventName: 'dte.enviado-al-receptor',
      aggregateId: 'd',
      occurredOn: new Date(),
      documentoOrigenId: 'venta-1',
      tipoDte: 33,
      folio: 10,
      correo: 'dte@cliente.cl',
    };
    expect(enviado.detalle({ ...base, manual: false })).toBe(
      'Salió al cliente el documento N° 10, a dte@cliente.cl, apenas lo aceptó el SII',
    );
    expect(enviado.detalle({ ...base, manual: true })).toBe('Volvió a mandar al cliente el documento N° 10, a dte@cliente.cl');
    expect(enviado.objetoId?.(base)).toBe('venta-1');
  });

  /**
   * Hallazgo R3.3 del ciclo fiscal (02-12-2026): la bitácora anota a quien
   * SUBIÓ la boleta de la caja, que no siempre es quien la cobró. El texto no
   * dice que la cobró: dice que la subió y a qué hora la vendió la caja.
   */
  it('la boleta de la caja bajo la lista dice que la subió, a qué hora se vendió, y no culpa a quien la sube', () => {
    const traduccion = TRADUCCION_DE_EVENTOS['venta.caja-bajo-la-lista'];
    const evento = {
      eventName: 'venta.caja-bajo-la-lista',
      aggregateId: 'venta-1',
      // Las 11:00 en Chile (verano, UTC-3), y como llega del buzón: en texto.
      occurredOn: '2026-12-02T14:00:00.000Z',
      folio: 7,
      tope: 20,
      renglones: [{ descripcion: 'Queso mantecoso', cantidad: 1, porcentaje: 30, precioDeLista: 10000 }],
    };

    expect(traduccion.detalle(evento)).toBe(
      'Subió la boleta N° 7, que la caja vendió sin internet el 02-12-2026 a las 11:00, con Queso mantecoso 30% bajo la lista (el tope es 20%). Quien la sube no siempre es quien la cobró',
    );
    expect(TITULOS_DE_LA_BITACORA['venta.bajo-la-lista']).toBe('Subió una boleta de la caja cobrada bajo el precio de lista');
  });

  /**
   * LA VENTA SIN BOLETA DE LA CAJA (hallazgo H4 de la revisión del hallazgo D,
   * 03-12-2026): en un negocio que emite con el SII, queda con la caja, el
   * monto y la hora en que la caja la vendió.
   */
  it('la venta sin boleta de la caja dice de qué caja, por cuánto y a qué hora se vendió', () => {
    const traduccion = TRADUCCION_DE_EVENTOS['venta.caja-sin-boleta'];
    const evento = {
      eventName: 'venta.caja-sin-boleta',
      aggregateId: 'venta-1',
      // Las 11:00 en Chile (verano, UTC-3), y como llega del buzón: en texto.
      occurredOn: '2026-12-03T14:00:00.000Z',
      correlativo: 12,
      dispositivoId: 'a1b2c3d4-0000-4000-8000-0000000000f4',
      total: 50000,
    };

    expect(traduccion.que).toBe('venta.sin-boleta-de-la-caja');
    expect(traduccion.detalle(evento)).toBe(
      'Subió desde la caja instalada a1b2c3d4 la venta sin boleta N° 12 por $50.000, vendida el 03-12-2026 a las 11:00. El negocio emite con el SII y nadie la autorizó. Quien la sube no siempre es quien la cobró',
    );
    expect(traduccion.datos?.(evento)).toEqual({
      correlativo: 12,
      dispositivoId: 'a1b2c3d4-0000-4000-8000-0000000000f4',
      total: 50000,
      vendidaEn: '2026-12-03T14:00:00.000Z',
    });
    expect(TITULOS_DE_LA_BITACORA['venta.sin-boleta-de-la-caja']).toBe('Subió una venta sin boleta de la caja');
  });
});
