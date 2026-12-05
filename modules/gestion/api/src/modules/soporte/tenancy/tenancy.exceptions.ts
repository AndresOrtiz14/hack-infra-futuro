import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { FaltanteFiscal } from './domain/ports/preparacion-fiscal.port';

/** Base de todo lo que lanza tenancy. */
export abstract class ErrorDeTenancy extends ErrorDeNegocio {}

/**
 * EL ALTA SIN LA CASILLA DEL CAPTCHA, o con una que no vale (29-11-2026, #141).
 * Solo pasa cuando la instalación tiene el captcha encendido
 * (`TURNSTILE_SECRET_KEY`). 409 del mapeo por defecto: la pantalla muestra el
 * mensaje y vuelve a dibujar la casilla.
 */
export class VerificacionHumanaFallidaException extends ErrorDeTenancy {
  readonly code = 'VERIFICACION_HUMANA_FALLIDA';

  constructor() {
    super('No pudimos comprobar que no eres un robot. Marca la casilla de nuevo y vuelve a intentar.');
  }
}

// ---------- Tenant: identidad y ciclo de vida ----------

export class NombreTenantVacioException extends ErrorDeTenancy {
  readonly code = 'NOMBRE_TENANT_VACIO';

  constructor() {
    super('El nombre del negocio no puede quedar vacío.');
  }
}

export class EstadoTenantInvalidoException extends ErrorDeTenancy {
  readonly code = 'ESTADO_TENANT_INVALIDO';

  constructor(codigo: unknown) {
    super(`Estado de negocio inválido: "${String(codigo)}"`);
  }
}

export class TenantYaSuspendidoException extends ErrorDeTenancy {
  readonly code = 'TENANT_YA_SUSPENDIDO';

  constructor(tenantId: string) {
    super('Ese negocio ya está suspendido.');
  }
}

/** Se quiso quitar la suspensión a un negocio que no está suspendido. */
export class TenantNoEstaSuspendidoException extends ErrorDeTenancy {
  readonly code = 'TENANT_NO_ESTA_SUSPENDIDO';

  constructor(estado: string) {
    super(`Este negocio no está suspendido (está ${estado}).`);
  }
}

/** La prueba de ese negocio no se puede extender así (O4-RF5). */
export class PruebaNoSeExtiendeException extends ErrorDeTenancy {
  readonly code = 'PRUEBA_NO_SE_EXTIENDE';

  constructor(motivo: string) {
    super(`No se puede extender la prueba: ${motivo}.`);
  }
}

export class TenantNoEstaEnTrialException extends ErrorDeTenancy {
  readonly code = 'TENANT_NO_ESTA_EN_TRIAL';

  constructor(tenantId: string, estado: string) {
    super(`Este negocio ya no está en período de prueba (está ${estado}).`);
  }
}

export class TrialTodaviaVigenteException extends ErrorDeTenancy {
  readonly code = 'TRIAL_TODAVIA_VIGENTE';

  constructor(_tenantId: string, trialHasta: Date | null) {
    // La fecha en hora de Chile: el servidor corre en UTC.
    const hasta = trialHasta?.toLocaleDateString('es-CL', { timeZone: 'America/Santiago' });
    super(`La prueba gratis de este negocio todavía está vigente${hasta ? ` (hasta el ${hasta})` : ''}.`);
  }
}

export class TenantNoEncontradoException extends ErrorDeTenancy {
  readonly code = 'TENANT_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese negocio. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

// ---------- Dominios personalizados ----------

export class DominioInvalidoException extends ErrorDeTenancy {
  readonly code = 'DOMINIO_INVALIDO';

  constructor(raw: unknown) {
    super(`Hostname de dominio inválido: "${String(raw)}"`);
  }
}

export class DominioDuplicadoException extends ErrorDeTenancy {
  readonly code = 'DOMINIO_DUPLICADO';

  constructor(hostname: string) {
    super(`Este negocio ya tiene el dominio "${hostname}".`);
  }
}

// ---------- Subdominio ----------

export class SubdominioInvalidoException extends ErrorDeTenancy {
  readonly code = 'SUBDOMINIO_INVALIDO';

  constructor(raw: unknown) {
    super(
      `El nombre corto "${String(raw)}" no sirve para la dirección: ` +
        'usa de 3 a 40 letras minúsculas o números, sin espacios ni tildes (el guion va solo en el medio).',
    );
  }
}

export class SubdominioReservadoException extends ErrorDeTenancy {
  readonly code = 'SUBDOMINIO_RESERVADO';

  constructor(subdominio: string) {
    super(`El subdominio "${subdominio}" está reservado por la plataforma.`);
  }
}

/** El subdominio es único por plataforma (invariante entre agregados). */
export class SubdominioNoDisponibleException extends ErrorDeTenancy {
  readonly code = 'SUBDOMINIO_NO_DISPONIBLE';

  constructor(subdominio: string) {
    super(`El subdominio '${subdominio}' ya está en uso`);
  }
}

// ---------- Plan ----------

export class PlanInvalidoException extends ErrorDeTenancy {
  readonly code = 'PLAN_INVALIDO';

  constructor(codigo: unknown) {
    super(`Plan inválido: "${String(codigo)}"`);
  }
}

/**
 * Lo que ve el comerciante cuando elige un plan que ya no se vende. Lo comparten
 * la excepción y los DTO que validan el plan, para que diga lo mismo venga por
 * donde venga.
 */
export const MENSAJE_PLAN_NO_SE_OFRECE = 'Ese plan ya no se ofrece: elige el plan HiGestio';

/**
 * Se eligió un plan que existe pero ya no se vende (Pro, desde el 15-09-2026).
 *
 * El negocio que ya estaba en ese plan sigue operando igual: lo que no puede es
 * elegirlo de nuevo, ni pagarlo, ni pasarse a él. Responde 400.
 */
export class PlanNoSeOfreceException extends ErrorDeTenancy {
  readonly code = 'PLAN_NO_SE_OFRECE';

  constructor() {
    super(MENSAJE_PLAN_NO_SE_OFRECE);
  }
}

/**
 * Se intentó pasar un tope del plan contratado.
 *
 * El mensaje nombra el plan que sí lo permite: un límite que solo dice "no"
 * es una pared; uno que dice "esto lo trae el plan Pyme" es una venta.
 */
export class LimiteDePlanAlcanzadoException extends ErrorDeTenancy {
  readonly code = 'LIMITE_DE_PLAN_ALCANZADO';

  constructor(que: string, tope: number, planActual: string) {
    super(`Tu plan ${planActual} incluye ${tope} ${que}. Para tener más, suma una sucursal adicional en Mi plan.`);
  }
}

/**
 * Se intentó cambiar de plan un negocio que ya no está en prueba.
 *
 * Cambiar de plan ya contratado cambia lo que paga, y eso no puede pasar por
 * apretar un botón: ni subirle el cobro sin avisarle, ni bajárselo dejándolo
 * con módulos apagados de un día para otro.
 */
export class SoloEnPruebaException extends ErrorDeTenancy {
  readonly code = 'SOLO_EN_PRUEBA';

  constructor() {
    super(
      'El plan se puede cambiar solo durante los días de prueba. ' +
        'Escríbenos y lo cambiamos contigo.',
    );
  }
}

/**
 * El negocio quedó en modo consulta: se le acabó la prueba o lo pagado, y la
 * gracia (O2-RF3). Responde 402. El mensaje es el que ve el comerciante.
 */
export class NegocioSinPlanVigenteException extends ErrorDeTenancy {
  readonly code = 'NEGOCIO_SIN_PLAN_VIGENTE';

  constructor() {
    super(
      'Tu negocio quedó en modo consulta: puedes mirar y bajar todo, pero para vender ' +
        'tienes que activar un plan. Actívalo en Configuración, pestaña Plan.',
    );
  }
}

/**
 * El negocio pagó, no renovó y lleva 15 días o más sin pagar: solo puede
 * vender (02-11-2026). Responde 402.
 */
export class NegocioEnPausaException extends ErrorDeTenancy {
  readonly code = 'NEGOCIO_EN_PAUSA';

  constructor() {
    super(
      'Tu plan está pendiente de pago: por ahora puedes vender, emitir y cobrar, pero lo demás ' +
        'espera el pago. Renuévalo en Configuración, pestaña Plan.',
    );
  }
}

/** La plataforma suspendió el negocio (O2-RN4). Responde 402. */
export class NegocioSuspendidoException extends ErrorDeTenancy {
  readonly code = 'NEGOCIO_SUSPENDIDO';

  constructor() {
    super(
      'Tu negocio está suspendido: puedes mirar tus datos, pero no hacer cambios. ' +
        'Escríbenos a contacto@higestio.com para reactivarlo.',
    );
  }
}

/** Un pago del plan que no se puede anotar así (monto negativo, período al revés, sin referencia). */
export class PagoDelPlanInvalidoException extends ErrorDeTenancy {
  readonly code = 'PAGO_DEL_PLAN_INVALIDO';

  constructor(motivo: string) {
    super(`No se puede registrar el pago: ${motivo}.`);
  }
}

// ---------- Rubro y configuración del negocio ----------

export class RubroInvalidoException extends ErrorDeTenancy {
  readonly code = 'RUBRO_INVALIDO';

  constructor(codigo: unknown) {
    super(`Rubro inválido: "${String(codigo)}"`);
  }
}

export class ColorHexInvalidoException extends ErrorDeTenancy {
  readonly code = 'COLOR_HEX_INVALIDO';

  constructor(raw: unknown) {
    super(`Color hex inválido: "${String(raw)}" (formato exigido: #RRGGBB).`);
  }
}

export class TerminoVacioException extends ErrorDeTenancy {
  readonly code = 'TERMINO_VACIO';

  constructor(campo: string) {
    super(`El término de terminología "${campo}" no puede quedar vacío.`);
  }
}

export class ConfiguracionTenantNoEncontradaException extends ErrorDeTenancy {
  readonly code = 'CONFIGURACION_TENANT_NO_ENCONTRADA';

  constructor(_tenantId: string) {
    super('Tu negocio todavía no tiene su configuración.');
  }
}

const QUE_ES_CADA_FALTANTE: Record<FaltanteFiscal, string> = {
  emisor: 'los datos del emisor',
  certificado: 'el certificado digital vigente',
  folios: 'folios vigentes',
};

/**
 * Se quiso encender la emisión al SII sin tener con qué emitir.
 *
 * Viaja con `faltantes` para que la pantalla diga qué falta y lleve a cada
 * cosa, en vez de un "no se pudo" que obliga a adivinar.
 */
export class FiscalNoEstaListoException extends ErrorDeTenancy {
  readonly code = 'FISCAL_NO_ESTA_LISTO';

  constructor(readonly faltantes: FaltanteFiscal[]) {
    super(
      `Para encender la emisión al SII te falta: ${faltantes.map((f) => QUE_ES_CADA_FALTANTE[f]).join(', ')}.`,
    );
  }

  /** Lo que `ErrorDeNegocioFilter` suma a la respuesta: la lista de lo que falta. */
  get datosParaLaPantalla(): { faltantes: FaltanteFiscal[] } {
    return { faltantes: [...this.faltantes] };
  }
}

// ---------- Sucursales ----------

export class NombreSucursalVacioException extends ErrorDeTenancy {
  readonly code = 'NOMBRE_SUCURSAL_VACIO';

  constructor() {
    super('El local necesita un nombre para poder distinguirlo de los demás.');
  }
}

/** La hora de cierre del local va como "HH:MM" de 24 horas ("22:30"). */
export class HoraDeCierreInvalidaException extends ErrorDeTenancy {
  readonly code = 'HORA_DE_CIERRE_INVALIDA';

  constructor(valor: string) {
    super(`La hora de cierre "${valor}" no se entiende: escríbela como HH:MM, por ejemplo 22:30`);
  }
}

/**
 * El código de sucursal del SII es un número entero positivo de hasta 9
 * cifras (`CdgSIISucur`). Con letras, puntos o un cero, el SII bota el sobre
 * entero, con las boletas de los otros locales que iban adentro.
 */
export class CodigoSiiInvalidoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_SII_INVALIDO';

  constructor(valor: string) {
    super(
      `El código de sucursal del SII "${valor}" no sirve: son solo números, de 1 a 9 cifras y distinto de 0, ` +
        'como aparece en el sitio del SII para ese local. Si el local no tiene código, déjalo vacío.',
    );
  }
}

export class SucursalYaActivaException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_YA_ACTIVA';

  constructor() {
    super('Este local ya está abierto.');
  }
}

/** Cubre los dos casos en que un local no se puede cerrar: ya lo está, o es la casa matriz. */
export class SucursalYaInactivaException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_NO_SE_PUEDE_CERRAR';

  constructor(mensaje = 'Este local ya está cerrado.') {
    super(mensaje);
  }
}

/**
 * Cerrar un local con la caja abierta deja esa plata sin contar y al equipo
 * vendiendo sin que nadie lo vea. Primero se cierra el turno.
 */
export class SucursalConCajaAbiertaException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_CON_CAJA_ABIERTA';

  constructor(caja: string) {
    super(
      `Este local tiene la caja «${caja}» abierta. Ciérrala contando la plata del cajón y después cierra el local.`,
    );
  }
}

/**
 * Cerrar un local con personas asignadas las deja atadas a un local donde no
 * pueden vender ni abrir caja. Primero se las cambia de local en Usuarios.
 */
export class SucursalConPersonasAsignadasException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_CON_PERSONAS_ASIGNADAS';

  constructor(nombres: string[]) {
    const quienes =
      nombres.length <= 3
        ? nombres.join(', ')
        : `${nombres.slice(0, 3).join(', ')} y ${nombres.length - 3} más`;
    super(
      nombres.length === 1
        ? `En este local trabaja ${quienes}. Cámbiala de local en Usuarios y después cierra el local.`
        : `En este local trabajan ${nombres.length} personas (${quienes}). Cámbialas de local en Usuarios y después cierra el local.`,
    );
  }
}

/**
 * CERRAR UN LOCAL CON MERCADERÍA ADENTRO (19-10-2026): la deja fuera de todo
 * (no se vende ni se cuenta) sin que el dueño lo note. No se prohíbe, se
 * pregunta: la pantalla ofrece cerrarlo igual (`aunConStock`).
 */
export class SucursalConStockException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_CON_STOCK';

  constructor(productos: number, alCosto: number | null) {
    const plata = alCosto !== null && alCosto > 0 ? ` (unos $${alCosto.toLocaleString('es-CL')} al costo)` : '';
    super(
      `En este local quedan ${productos} ${productos === 1 ? 'producto' : 'productos'} con stock${plata}. ` +
        'Si lo cierras, esa mercadería deja de verse y de venderse. Muévela a otro local o ajusta el stock, o confirma que lo quieres cerrar igual.',
    );
  }
}

/**
 * CERRAR UN LOCAL CON PLATA EN SU CAJA SE PREGUNTA (24-10-2026), como la
 * mercadería: cerrado, nadie abre turno ahí y esa plata deja de verse en un
 * cuadre. No se prohíbe (el dueño puede haberla sacado sin anotarlo), pero no
 * pasa sin que lo sepa: la pantalla ofrece cerrarlo igual (`aunConPlata`).
 */
export class SucursalConPlataEnCajaException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_CON_PLATA_EN_CAJA';

  constructor(total: number, cajas: Array<{ nombre: string; saldo: number }>) {
    const detalle = cajas.length > 1 ? ` (${cajas.map((c) => `${c.nombre}: $${c.saldo.toLocaleString('es-CL')}`).join(', ')})` : '';
    super(
      `En la caja de este local quedan $${total.toLocaleString('es-CL')}${detalle}. ` +
        'Si lo cierras, esa plata deja de verse en el cuadre. Llévala a otro local desde Caja (Llevar a otro local) o pásala al banco, o confirma que lo quieres cerrar igual.',
    );
  }
}

export class SucursalNoEncontradaException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_NO_ENCONTRADA';

  constructor(id: string) {
    super(`No encontramos ese local. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

// ---------- Códigos de invitación ----------

export class CodigoInvitacionInvalidoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_INVITACION_INVALIDO';

  constructor(raw: unknown) {
    super(
      `El código de invitación "${String(raw)}" no tiene la forma esperada: ` +
        'de 4 a 40 letras, números o guiones, sin espacios.',
    );
  }
}

export class CodigoInvitacionAgotadoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_INVITACION_AGOTADO';

  constructor(codigo: string, usosMaximos: number) {
    super(`El código de invitación "${codigo}" agotó sus ${usosMaximos} usos.`);
  }
}

export class CodigoInvitacionInactivoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_INVITACION_INACTIVO';

  constructor(codigo: string) {
    super(`El código de invitación "${codigo}" está desactivado.`);
  }
}

export class CodigoInvitacionVencidoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_INVITACION_VENCIDO';

  constructor(codigo: string, venceEl: Date) {
    super(`El código de invitación "${codigo}" venció el ${venceEl.toISOString()}.`);
  }
}

export class CodigoInvitacionNoEncontradoException extends ErrorDeTenancy {
  readonly code = 'CODIGO_INVITACION_NO_ENCONTRADO';

  constructor(codigo: string) {
    super(`No conocemos el código de invitación "${codigo}". Revisa que esté bien escrito.`);
  }
}

export class UsosMaximosInvalidosException extends ErrorDeTenancy {
  readonly code = 'USOS_MAXIMOS_INVALIDOS';

  constructor(valor: unknown) {
    super(`Usos máximos inválidos: ${String(valor)} (entero mayor o igual a 1).`);
  }
}

// ---------- Alta de negocio ----------

/**
 * El alta llegó sin una contraseña usable para el primer usuario del negocio.
 *
 * En producción esto FALLA en vez de caer en la clave del entorno: un negocio
 * creado con una contraseña que nadie conoce queda encerrado afuera, y no hay
 * forma de entrar ni para el cliente ni para nosotros.
 */
export class ClaveDelAdminRequeridaException extends ErrorDeTenancy {
  readonly code = 'CLAVE_DEL_ADMIN_REQUERIDA';

  constructor(motivo: string) {
    super(`No se puede crear el negocio: ${motivo}.`);
  }
}

/**
 * El alta dijo venir de una cuenta de Google, pero el token no vale: está
 * vencido, mal firmado, es para otra aplicación, o Google no tiene confirmado
 * ese correo.
 *
 * CORTA EL ALTA EN VEZ DE SEGUIR CON EL CORREO TIPEADO. Seguir sería crear el
 * negocio con un correo que nadie probó, que es exactamente el dato que después
 * sirve para recuperar el acceso y para entrar con Google. Y esto se comprueba
 * ANTES de crear nada: fallar más adelante dejaría una empresa a medias, con el
 * subdominio tomado y sin nadie que pueda entrar.
 */
export class CuentaDeGoogleInvalidaException extends ErrorDeTenancy {
  readonly code = 'CUENTA_DE_GOOGLE_INVALIDA';

  constructor() {
    super('No pudimos confirmar esa cuenta de Google. Prueba de nuevo, o crea el negocio con tu correo.');
  }
}

/** El correo del negocio es con el que el dueño recupera su cuenta: lo cambia solo él. */
export class SoloElDuenoCambiaElCorreoException extends ErrorDeTenancy {
  readonly code = 'SOLO_EL_DUENO_CAMBIA_EL_CORREO';

  constructor() {
    super(
      'El correo del negocio lo cambia solo el dueño: es con el que recupera su cuenta y al que llegan los avisos del SII y del plan. Pídeselo a él.',
    );
  }
}

/**
 * El alta llegó sin aceptar los términos y condiciones, o sin decir qué versión
 * aceptó.
 *
 * Custodiamos el certificado digital del comerciante y le cobramos todos los
 * meses: sin constancia de qué aceptó y cuándo, no hay contrato que mostrar el
 * día que haga falta. Una aceptación sin versión no es constancia de nada.
 */
export class TerminosNoAceptadosException extends ErrorDeTenancy {
  readonly code = 'TERMINOS_NO_ACEPTADOS';

  constructor(motivo = 'Para crear el negocio tienes que aceptar los Términos y condiciones y la Política de privacidad.') {
    super(motivo);
  }
}

export class FinDelDiaInvalidoException extends ErrorDeTenancy {
  readonly code = 'FIN_DEL_DIA_INVALIDO';

  constructor() {
    super('El día termina a una hora entre las 00:00 y las 12:00, como 05:00. Elige una de la lista.');
  }
}

export class TopeDeDescuentoInvalidoException extends ErrorDeTenancy {
  readonly code = 'TOPE_DE_DESCUENTO_INVALIDO';

  constructor() {
    super('El tope de descuento va de 1 a 100 por ciento, en números enteros. Déjalo vacío para no tener tope.');
  }
}

/**
 * Hay mercadería en camino hacia este local o desde él: cerrarlo la dejaría
 * sin dónde llegar o sin a dónde volver. Primero se recibe o se anula.
 */
export class SucursalConTraspasosEnCaminoException extends ErrorDeTenancy {
  readonly code = 'SUCURSAL_CON_TRASPASOS_EN_CAMINO';

  constructor(traspasos: Array<{ numero: number; origen: string | null; destino: string | null }>) {
    const uno = (t: { numero: number; origen: string | null; destino: string | null }) =>
      `N° ${t.numero}${t.origen && t.destino ? ` de ${t.origen} a ${t.destino}` : ''}`;
    const lista =
      traspasos.length <= 3
        ? traspasos.map(uno).join(', ')
        : `${traspasos.slice(0, 3).map(uno).join(', ')} y ${traspasos.length - 3} más`;
    super(
      traspasos.length === 1
        ? `Hay un traspaso en camino con este local (${lista}). Recíbelo o anúlalo en Stock, Traspasos, y después cierra el local.`
        : `Hay ${traspasos.length} traspasos en camino con este local (${lista}). Recíbelos o anúlalos en Stock, Traspasos, y después cierra el local.`,
    );
  }
}

/**
 * NO SE APAGA TRASPASOS CON MERCADERÍA EN CAMINO (01-12-2026). Con el módulo
 * apagado las pantallas esconden lo que va en camino y nadie lo recibe: la
 * mercadería quedaba trabada entre los dos locales. Es la misma regla que
 * cerrar un local (`SucursalConTraspasosEnCaminoException`), para el negocio
 * entero.
 */
export class TraspasosEnCaminoAlApagarException extends ErrorDeTenancy {
  readonly code = 'TRASPASOS_EN_CAMINO_AL_APAGAR';

  constructor(traspasos: Array<{ numero: number; origen: string | null; destino: string | null }>) {
    const uno = (t: { numero: number; origen: string | null; destino: string | null }) =>
      `N° ${t.numero}${t.origen && t.destino ? ` de ${t.origen} a ${t.destino}` : ''}`;
    const lista =
      traspasos.length <= 3
        ? traspasos.map(uno).join(', ')
        : `${traspasos.slice(0, 3).map(uno).join(', ')} y ${traspasos.length - 3} más`;
    super(
      traspasos.length === 1
        ? `Hay un traspaso en camino (${lista}). Recíbelo o anúlalo en Stock, Traspasos, antes de apagar Traspasos.`
        : `Hay ${traspasos.length} traspasos en camino (${lista}). Recíbelos o anúlalos en Stock, Traspasos, antes de apagar Traspasos.`,
    );
  }
}

// ---------- Código SII del local ----------

/**
 * El código SII del local viaja en cada documento que se emite desde ahí:
 * cambiarlo lo hace un administrador, o alguien con la clave de uno
 * (24-10-2026). Antes bastaba el permiso de Configuración.
 */
export class CodigoSiiPideClaveException extends ErrorDeTenancy {
  readonly code = 'CODIGO_SII_PIDE_CLAVE';

  constructor() {
    super('El código SII del local va en cada boleta y factura: para cambiarlo hace falta la clave de un administrador.');
  }
}

/** La clave que se escribió no es la de un administrador activo del negocio. */
export class ClaveDeAdminIncorrectaException extends ErrorDeTenancy {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('La clave no es de un administrador del negocio. Pídele a uno que la escriba de nuevo.');
  }
}

// ---------- Bajar de plan ----------

/**
 * EL PLAN NUEVO ADMITE MENOS LOCALES DE LOS QUE ESTÁN ABIERTOS (24-10-2026):
 * primero se cierran los que sobran. Antes el negocio quedaba con más locales
 * de los que su plan trae, sin que nadie se lo dijera.
 */
export class AdicionalesInvalidosException extends ErrorDeTenancy {
  readonly code = 'ADICIONALES_INVALIDOS';

  constructor() {
    super('La cantidad de adicionales tiene que ser un número entero entre 0 y 999.');
  }
}
