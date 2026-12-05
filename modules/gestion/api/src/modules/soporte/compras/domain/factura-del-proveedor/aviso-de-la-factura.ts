/**
 * LOS AVISOS DE UNA FACTURA SUBIDA EN XML, CON UN CÓDIGO QUE NO CAMBIA.
 *
 * Antes eran solo frases, y la pantalla las clasificaba buscando palabras con
 * expresiones regulares: bastaba con reescribir una frase acá para que la
 * guía de despacho (que puede sumar el stock dos veces) se mostrara como un
 * aviso cualquiera. El código es el contrato con la pantalla; el texto se
 * puede mejorar cuando haga falta sin romper nada.
 *
 * Los códigos no se renombran: una pantalla vieja o una nueva tienen que
 * entender lo mismo. Si un aviso cambia de sentido, va con un código nuevo.
 */
export type CodigoDeAviso =
  /** El timbre no calza con la llave del SII: la factura puede ser falsa. */
  | 'TIMBRE_INVALIDO'
  /** No se pudo probar que la emitió ese proveedor: sin timbre, o de prueba. */
  | 'TIMBRE_SIN_VERIFICAR'
  /** La armamos con lo que la IA leyó de una foto: hay que compararla con el papel. */
  | 'LEIDA_DE_UNA_FOTO'
  /** Junta guías de despacho: si la mercadería ya entró, confirmarla la suma otra vez. */
  | 'GUIA_YA_INGRESADA'
  /** Parece la misma compra que alguien ya cargó a mano. */
  | 'CARGADA_A_MANO'
  /** El negocio no tiene su RUT en Configuración: no se puede comprobar a nombre de quién viene. */
  | 'RUT_SIN_CARGAR'
  /** Los renglones no suman lo que declara la factura; se cuadraron igual. */
  | 'MONTOS_NO_CALZAN'
  /** La factura declara un monto que no está en ningún renglón. */
  | 'MONTO_SIN_RENGLONES'
  /** Un impuesto que no sabemos si es costo: se cobra, pero no va al costo. */
  | 'IMPUESTO_DESCONOCIDO'
  /** Un impuesto a las bebidas sin renglones marcados: se repartió entre todos. */
  | 'IMPUESTO_REPARTIDO'
  /** La garantía de los envases: no es mercadería. */
  | 'GARANTIA_DE_ENVASES'
  /** Renglones marcados como no facturables: no entran a la compra. */
  | 'NO_FACTURABLE'
  /** Un costo por unidad con decimales que se guarda en pesos enteros. */
  | 'PRECIO_CON_DECIMALES'
  /** El total es menor que neto más IVA: una retención o un crédito. */
  | 'RETENCION_O_CREDITO'
  /** El proveedor que ya tenías no tenía RUT: queda el de la factura. */
  | 'PROVEEDOR_SIN_RUT'
  /** El proveedor estaba quitado de la lista: vuelve a quedar activo. */
  | 'PROVEEDOR_QUITADO';

/**
 * - `peligro`: puede dejar el stock o la plata mal si se confirma sin mirar.
 * - `revisar`: conviene mirar el papel antes de confirmar.
 * - `informa`: el sistema ya lo resolvió y solo cuenta qué hizo.
 */
export type GravedadDeAviso = 'peligro' | 'revisar' | 'informa';

export interface AvisoDeLaFactura {
  codigo: CodigoDeAviso;
  gravedad: GravedadDeAviso;
  texto: string;
}

/** La gravedad sale del código, en un solo lugar: el mismo aviso pesa siempre lo mismo. */
const GRAVEDAD: Readonly<Record<CodigoDeAviso, GravedadDeAviso>> = {
  TIMBRE_INVALIDO: 'peligro',
  TIMBRE_SIN_VERIFICAR: 'revisar',
  LEIDA_DE_UNA_FOTO: 'revisar',
  GUIA_YA_INGRESADA: 'peligro',
  CARGADA_A_MANO: 'peligro',
  RUT_SIN_CARGAR: 'revisar',
  MONTOS_NO_CALZAN: 'revisar',
  MONTO_SIN_RENGLONES: 'revisar',
  IMPUESTO_DESCONOCIDO: 'revisar',
  IMPUESTO_REPARTIDO: 'informa',
  GARANTIA_DE_ENVASES: 'informa',
  NO_FACTURABLE: 'informa',
  PRECIO_CON_DECIMALES: 'informa',
  RETENCION_O_CREDITO: 'informa',
  PROVEEDOR_SIN_RUT: 'informa',
  PROVEEDOR_QUITADO: 'informa',
};

export function aviso(codigo: CodigoDeAviso, texto: string): AvisoDeLaFactura {
  return { codigo, gravedad: GRAVEDAD[codigo], texto };
}
