import type { Configuracion } from '../api/config'
import type { Emisor } from '../api/emisor'

/**
 * LOS DATOS QUE EL NEGOCIO DECLARA UNA SOLA VEZ.
 *
 * El RUT, el nombre legal, el giro, la dirección y la comuna se pedían en dos
 * lados: en "Tu negocio" y otra vez en "Datos fiscales". Al comerciante nadie
 * le avisaba cuál de los dos manda, así que los dos terminaban distintos y el
 * que salía impreso era el de los datos fiscales. Corregir "Tu negocio" no
 * cambiaba la boleta, y eso es lo peor que puede pasar: se ve arreglado y no
 * lo está.
 */
export interface FichaDelNegocio {
  rut: string
  razonSocial: string
  giro: string
  /** La calle y el número, sin la comuna. */
  direccion: string
  /** La comuna, que el SII pide por separado y acá también va por separado. */
  comuna: string
}

/** Lo que el negocio tiene guardado de sí mismo, sin el resto de la configuración. */
export type NegocioGuardado = Pick<
  Configuracion,
  'rutNegocio' | 'razonSocial' | 'giroNegocio' | 'direccionNegocio'
>

/**
 * CUÁL DE LOS DOS DATOS MANDA.
 *
 * Manda el que sale impreso, o sea el de los datos fiscales: es el que el SII
 * ya vio en cada boleta emitida, y el que el contador va a encontrar en el
 * libro de ventas. El de "Tu negocio" es lo que alguien escribió alguna vez en
 * una pantalla y nunca llegó al papel.
 *
 * El RUT es la excepción y va al revés: es el ancla con la que se comprueba el
 * negocio ante el SII y con la que se acepta el archivo de folios, así que sale
 * de la ficha del negocio y de ahí no se mueve. Ojo: eso vale para MOSTRARLO y
 * para comprobarlo. El RUT con el que se EMITE es otra cosa y no se pisa desde
 * acá nunca: ver `rutQueEmite`.
 */
export function fichaDelNegocio(
  negocio: NegocioGuardado | null,
  emisor: Emisor | null,
): FichaDelNegocio {
  // La dirección del negocio se guardó siempre en una sola línea. Mientras no
  // haya datos fiscales cargados, de ahí salen la calle y la comuna, y las dos
  // quedan a la vista en su propio campo para que el comerciante las corrija.
  const guardada = partirDireccion(negocio?.direccionNegocio ?? '')
  return {
    rut: (negocio?.rutNegocio ?? '').trim() || (emisor?.rut ?? '').trim(),
    razonSocial: (emisor?.razonSocial ?? '').trim() || (negocio?.razonSocial ?? '').trim(),
    giro: (emisor?.giro ?? '').trim() || (negocio?.giroNegocio ?? '').trim(),
    direccion: (emisor?.direccionOrigen ?? '').trim() || guardada.calle,
    comuna: (emisor?.comunaOrigen ?? '').trim() || guardada.comuna,
  }
}

/**
 * EL RUT CON EL QUE SE EMITE.
 *
 * Es el que viaja como RUTEmisor en cada boleta, el que va en la firma y el que
 * tiene que decir el archivo de folios del SII. Manda el que ya está en los
 * datos fiscales y NO se reemplaza por el de la ficha: si los dos alguna vez
 * quedaron distintos (el RUT de la persona en un lado y el de la SpA en el
 * otro), cambiarlo solos rompería los folios cargados y el SII rechazaría el
 * sobre entero semanas después. Se completa únicamente cuando todavía no hay
 * ninguno, que es el día que el negocio carga sus datos fiscales por primera
 * vez. Cambiarlo es una decisión del comerciante, con su botón.
 */
export function rutQueEmite(emisor: Emisor | null, ficha: FichaDelNegocio): string {
  return (emisor?.rut ?? '').trim() || ficha.rut.trim()
}

/**
 * LA DIRECCIÓN VIEJA, DE UNA LÍNEA, DEVUELTA A CALLE Y COMUNA.
 *
 * Solo para acomodar lo que ya estaba guardado: la dirección del negocio fue
 * siempre un campo de texto libre. Se corta en la última coma y el resultado
 * queda en dos campos a la vista, nunca se manda al SII a ciegas. Sin coma no
 * se inventa comuna: el campo queda vacío y se pide.
 */
export function partirDireccion(direccion: string): { calle: string; comuna: string } {
  const entera = direccion.trim()
  const corte = entera.lastIndexOf(',')
  if (corte === -1) return { calle: entera, comuna: '' }
  const calle = entera.slice(0, corte).trim()
  const comuna = entera.slice(corte + 1).trim()
  if (calle === '' || comuna === '') return { calle: entera, comuna: '' }
  return { calle, comuna }
}

/**
 * LAS DOS DE VUELTA EN UNA LÍNEA, que es como las guarda el negocio y como se
 * leen en el ticket: "Los Aromos 450, Tomé".
 */
export function direccionEnUnaLinea(calle: string, comuna: string): string {
  return [calle.trim(), comuna.trim()].filter((p) => p !== '').join(', ')
}

/**
 * QUÉ HAY QUE HACER CON LOS DATOS FISCALES cuando se guarda la ficha.
 *
 * `no_se_pudo_revisar`: no sabemos qué dicen los datos fiscales, porque no se
 * pudieron leer. No es lo mismo que no tenerlos, y guardar como si no
 * existieran dejaría la boleta saliendo con el nombre viejo y la pantalla
 * diciendo que quedó arreglado.
 * `sin_emisor`: todavía no hay datos fiscales que corregir. No se crean acá:
 * el SII pide además el código de actividad y la resolución, y esos se cargan
 * en su propia ficha.
 * `al_dia`: lo impreso ya dice lo mismo, no hay viaje que hacer.
 * `faltan_datos`: guardar así dejaría vacío algo que el SII exige, y el
 * servidor lo rechazaría entero.
 * `actualizar`: los datos fiscales con la ficha puesta, listos para guardar.
 */
export type AjusteDelEmisor =
  | { estado: 'no_se_pudo_revisar' }
  | { estado: 'sin_emisor' }
  | { estado: 'al_dia' }
  | { estado: 'faltan_datos'; falta: string[] }
  | { estado: 'actualizar'; emisor: Emisor }

/** Los datos de la ficha que se copian a los datos fiscales, con su nombre. */
function loQueViajaAlPapel(ficha: FichaDelNegocio): { valor: string; nombre: string }[] {
  return [
    { valor: ficha.razonSocial.trim(), nombre: 'la razón social' },
    { valor: ficha.giro.trim(), nombre: 'el giro' },
    { valor: ficha.direccion.trim(), nombre: 'la dirección' },
    { valor: ficha.comuna.trim(), nombre: 'la comuna' },
  ]
}

function losVacios(campos: { valor: string; nombre: string }[]): string[] {
  return campos.filter(({ valor }) => valor === '').map(({ nombre }) => nombre)
}

/**
 * QUÉ LE FALTA A LA FICHA PARA QUE EL SII LA ACEPTE.
 *
 * El servidor rechaza el guardado ENTERO si falta cualquiera de estos, así que
 * conviene decirlo antes y con el nombre del campo, no después y en general.
 */
export function loQueFalta(ficha: FichaDelNegocio): string[] {
  return losVacios([{ valor: ficha.rut.trim(), nombre: 'el RUT' }, ...loQueViajaAlPapel(ficha)])
}

/**
 * `seLeyeronLosDatosFiscales` en false cuando la consulta falló o todavía no
 * volvió: ahí no se sabe nada de ellos y hay que decirlo, no seguir de largo.
 */
export function ajusteDelEmisor(
  emisor: Emisor | null,
  ficha: FichaDelNegocio,
  seLeyeronLosDatosFiscales = true,
): AjusteDelEmisor {
  if (!seLeyeronLosDatosFiscales) return { estado: 'no_se_pudo_revisar' }
  if (emisor === null) return { estado: 'sin_emisor' }

  const falta = losVacios(loQueViajaAlPapel(ficha))
  if (falta.length > 0) return { estado: 'faltan_datos', falta }

  // El RUT NO está acá a propósito: es con el que se emitió cada boleta y con
  // el que el SII entregó los folios. Se cambia en su propia pantalla y a mano.
  const actualizado: Emisor = {
    ...emisor,
    razonSocial: ficha.razonSocial.trim(),
    giro: ficha.giro.trim(),
    direccionOrigen: ficha.direccion.trim(),
    comunaOrigen: ficha.comuna.trim(),
  }
  const igual =
    actualizado.razonSocial === emisor.razonSocial &&
    actualizado.giro === emisor.giro &&
    actualizado.direccionOrigen === emisor.direccionOrigen &&
    actualizado.comunaOrigen === emisor.comunaOrigen
  return igual ? { estado: 'al_dia' } : { estado: 'actualizar', emisor: actualizado }
}
