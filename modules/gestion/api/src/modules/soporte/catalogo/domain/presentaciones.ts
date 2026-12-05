import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CodigoProducto } from './value-objects/codigo-producto.vo';
import { PresentacionInvalidaException } from '../catalogo.exceptions';

/**
 * LAS PRESENTACIONES DE UN PRODUCTO: la lata, el six-pack y la caja.
 *
 * Hasta el 24-10-2026 el producto tenía tres mecanismos separados, cada uno de
 * UN solo tamaño: el bulto con que se compra (la caja de 24, el saco de 25 kg),
 * el pack con que se vende (que ninguna pantalla usaba) y la segunda unidad (la
 * palta de a una cuando se vende por kilo). Una botillería que vende la lata, el
 * six-pack y la caja no cabía en ninguno, y terminaba con tres fichas y tres
 * stocks que nunca cuadraban.
 *
 * Ahora es una LISTA, para cualquier negocio: cada presentación dice a cuánto de
 * la unidad base equivale, a qué precio se vende (si se vende), con qué código
 * de barras la encuentra la pistola, y si sirve para vender, para comprar o para
 * las dos. El STOCK SE LLEVA SIEMPRE EN LA UNIDAD BASE: vender un six-pack baja
 * seis latas, y recibir diez cajas suma doscientas cuarenta.
 */

/**
 * De qué campo viejo vino. Las rutas viejas (`PATCH :id/fraccionamiento`,
 * `:id/pack` y `:id/unidad-alternativa`) siguen funcionando: escriben la
 * presentación marcada con su origen, y los campos viejos del listado se leen de
 * ahí. Una presentación cargada desde la ficha nueva no tiene origen.
 */
export type OrigenDePresentacion = 'bulto' | 'pack' | 'alternativa';

export interface Presentacion {
  id: string;
  /** "Six-pack", "Caja", "Unidad", "Saco". */
  nombre: string;
  /** Cuánto de la unidad base trae (6 latas, 25 kg, 0,25 kg la palta). Siempre > 0. */
  equivalencia: number;
  /**
   * Lo que se cobra por UNA presentación. `null` = la cuenta de siempre: el
   * precio de la unidad base por la equivalencia.
   */
  precio: Money | null;
  /** Sus códigos de barras: el primero es el suyo; los demás llegaron al juntar fichas. */
  codigos: CodigoProducto[];
  paraVender: boolean;
  paraComprar: boolean;
  origen: OrigenDePresentacion | null;
}

/** Lo que llega para cargar o corregir una presentación. Sin `id`, es nueva. */
export interface DatosDePresentacion {
  id?: string | null;
  nombre: string;
  equivalencia: number;
  precio?: Money | null;
  codigos?: CodigoProducto[];
  paraVender: boolean;
  paraComprar: boolean;
}

export const LARGO_MAXIMO_NOMBRE_PRESENTACION = 60;

/**
 * Valida y arma UNA presentación. Lo que puede estar mal escrito se dice en
 * palabras del que la carga, con el nombre de la presentación adelante.
 */
export function armarPresentacion(
  datos: DatosDePresentacion,
  anterior: Presentacion | undefined,
): Presentacion {
  const nombre = (datos.nombre ?? '').trim();
  if (nombre === '') {
    throw new PresentacionInvalidaException('ponle un nombre, como "Six-pack", "Caja" o "Unidad"');
  }
  if (nombre.length > LARGO_MAXIMO_NOMBRE_PRESENTACION) {
    throw new PresentacionInvalidaException(
      `el nombre "${nombre}" es muy largo: usa ${LARGO_MAXIMO_NOMBRE_PRESENTACION} letras o menos`,
    );
  }
  if (!Number.isFinite(datos.equivalencia) || datos.equivalencia <= 0) {
    throw new PresentacionInvalidaException(
      `"${nombre}" tiene que decir cuánto trae, con un número mayor que cero`,
    );
  }
  const precio = datos.precio ?? null;
  if (precio !== null && precio.esNegativo()) {
    throw new PresentacionInvalidaException(`el precio de "${nombre}" no puede ser negativo`);
  }
  if (!datos.paraVender && !datos.paraComprar) {
    throw new PresentacionInvalidaException(
      `"${nombre}" tiene que servir para vender, para comprar o para las dos`,
    );
  }
  const codigos: CodigoProducto[] = [];
  for (const codigo of datos.codigos ?? []) {
    if (!codigos.some((c) => c.equals(codigo))) codigos.push(codigo);
  }
  return {
    id: anterior?.id ?? (datos.id?.trim() || UniqueEntityId.crear().toString()),
    nombre,
    // Cuatro decimales, lo que guarda la base: la palta de 0,25 kg cabe, y un
    // 0,33333… no queda distinto en memoria que en la base.
    equivalencia: Math.round(datos.equivalencia * 10000) / 10000,
    precio,
    codigos,
    paraVender: datos.paraVender,
    paraComprar: datos.paraComprar,
    origen: anterior?.origen ?? null,
  };
}

/**
 * Lo que se cobra por esa cantidad de presentaciones, en pesos: el precio de la
 * presentación o, si no tiene, el de la unidad base por lo que trae.
 */
export function precioDePresentacion(presentacion: Presentacion, precioBase: Money): number {
  return presentacion.precio !== null
    ? presentacion.precio.pesos
    : Math.round(precioBase.pesos * presentacion.equivalencia);
}

/**
 * EL RENGLÓN DE VENTA DE UNA PRESENTACIÓN, EN UNIDADES BASE.
 *
 * Es la misma cuenta del pack y de la palta (`AgregarPackUseCase`,
 * `AgregarEnUnidadAlternativaUseCase` y `renglonEnUnidadAlternativa` del
 * front): la cantidad va en la unidad base, el unitario se redondea hacia
 * arriba y la diferencia va al descuento, así el total es exacto (dos
 * six-packs a $6.500 son $13.000, no $13.008) y el descuento nunca es negativo.
 */
export function renglonDePresentacion(
  cuantas: number,
  precioDeUna: number,
  equivalencia: number,
): { cantidad: number; precioUnitario: number; descuento: number } {
  const cantidad = Math.round(equivalencia * cuantas * 1000) / 1000;
  const total = precioDeUna * cuantas;
  const precioUnitario = Math.ceil(total / cantidad);
  return { cantidad, precioUnitario, descuento: Math.round(precioUnitario * cantidad - total) };
}

/** "12,5" y no "12.5": así lo lee el comerciante. */
function numeroEnPalabras(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ',');
}

/**
 * LO QUE YA ESTABA CARGADO, COMO PRESENTACIONES.
 *
 * Es la misma regla de la migración `1786200000000`, para la fila que se lea
 * sin presentaciones guardadas y con los campos viejos llenos (una base que
 * todavía no corrió la migración, o un dato que entró por otro lado). Los ids
 * salen del producto y del origen para que leer dos veces dé lo mismo.
 */
export function presentacionesDesdeCamposViejos(
  productoId: string,
  viejos: {
    presentacion: string | null;
    unidadesPorBulto: number | null;
    unidadesPorPack: number | null;
    precioPack: Money | null;
    unidadAlternativa: string | null;
    precioUnidadAlternativa: Money | null;
    equivalenciaUnidadAlternativa: number | null;
  },
): Presentacion[] {
  const lista: Presentacion[] = [];
  const id = (origen: OrigenDePresentacion) =>
    UniqueEntityId.derivado(`presentacion:${productoId}:${origen}`).toString();
  if (viejos.unidadesPorBulto !== null && viejos.unidadesPorBulto > 0) {
    lista.push({
      id: id('bulto'),
      nombre: viejos.presentacion?.trim() || `Bulto de ${numeroEnPalabras(viejos.unidadesPorBulto)}`,
      equivalencia: viejos.unidadesPorBulto,
      precio: null,
      codigos: [],
      paraVender: false,
      paraComprar: true,
      origen: 'bulto',
    });
  }
  if (viejos.unidadesPorPack !== null && viejos.unidadesPorPack > 0 && viejos.precioPack !== null) {
    lista.push({
      id: id('pack'),
      nombre: `Pack de ${numeroEnPalabras(viejos.unidadesPorPack)}`,
      equivalencia: viejos.unidadesPorPack,
      precio: viejos.precioPack,
      codigos: [],
      paraVender: true,
      paraComprar: false,
      origen: 'pack',
    });
  }
  const nombreAlternativa = viejos.unidadAlternativa?.trim() ?? '';
  if (
    nombreAlternativa !== '' &&
    viejos.precioUnidadAlternativa !== null &&
    viejos.equivalenciaUnidadAlternativa !== null &&
    viejos.equivalenciaUnidadAlternativa > 0
  ) {
    lista.push({
      id: id('alternativa'),
      nombre: nombreAlternativa,
      equivalencia: viejos.equivalenciaUnidadAlternativa,
      precio: viejos.precioUnidadAlternativa,
      codigos: [],
      paraVender: true,
      paraComprar: false,
      origen: 'alternativa',
    });
  }
  return lista;
}
