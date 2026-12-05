import { ErrorDeNegocio } from '@shared/error-de-negocio';

/** Base de todo lo que lanza identidad. */
export abstract class ErrorDeIdentidad extends ErrorDeNegocio {}

// ---------- Auditoría ----------

export class AccionAuditoriaDesconocidaException extends ErrorDeIdentidad {
  readonly code = 'ACCION_AUDITORIA_DESCONOCIDA';

  constructor(clave: unknown) {
    super(`Acción de auditoría desconocida: "${String(clave)}".`);
  }
}

export class EntidadAuditadaVaciaException extends ErrorDeIdentidad {
  readonly code = 'ENTIDAD_AUDITADA_VACIA';

  constructor() {
    super('Un registro de auditoría necesita el nombre de la entidad auditada.');
  }
}

// ---------- Módulos del sistema ----------

export class ModuloDesconocidoException extends ErrorDeIdentidad {
  readonly code = 'MODULO_DESCONOCIDO';

  constructor(clave: unknown) {
    super(`Módulo desconocido: "${String(clave)}". No está en el catálogo de módulos del sistema.`);
  }
}

// ---------- Usuario: identidad y datos ----------

export class NombreUsuarioInvalidoException extends ErrorDeIdentidad {
  readonly code = 'NOMBRE_USUARIO_INVALIDO';

  constructor(raw: unknown) {
    super(
      `Nombre de usuario inválido: "${String(raw)}". ` +
        'Debe tener 3 a 30 caracteres: minúsculas, dígitos, ".", "_" o "-".',
    );
  }
}

/** El username es único por tenant (invariante entre agregados). */
export class UsernameDuplicadoException extends ErrorDeIdentidad {
  readonly code = 'USERNAME_DUPLICADO';

  constructor(username: string) {
    super(`Ya hay otra persona con el usuario '${username}'. Elige otro.`);
  }
}

export class PasswordHashVacioException extends ErrorDeIdentidad {
  readonly code = 'PASSWORD_HASH_VACIO';

  constructor() {
    super('El hash de la clave no puede estar vacío.');
  }
}

export class UsuarioNoEncontradoException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese usuario. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

// ---------- Usuario: estado y roles ----------

/**
 * Guard portado de usuario_toggle_activo / usuario_eliminar (core/views.py):
 * el sistema no puede quedar sin ningún administrador activo.
 */
export class UltimoAdminException extends ErrorDeIdentidad {
  readonly code = 'ULTIMO_ADMIN_ACTIVO';

  constructor(username: string) {
    super(`"${username}" es el único administrador activo: no se puede desactivar ni degradar.`);
  }
}

export class UsuarioNoEsAdminException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_NO_ES_ADMIN';

  constructor(username: string) {
    super(`El usuario "${username}" no es administrador: no se puede degradar.`);
  }
}

export class UsuarioYaActivoException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_YA_ACTIVO';

  constructor(username: string) {
    super(`El usuario "${username}" ya está activo.`);
  }
}

export class UsuarioYaEsAdminException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_YA_ES_ADMIN';

  constructor(username: string) {
    super(`El usuario "${username}" ya es administrador.`);
  }
}

export class UsuarioYaInactivoException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_YA_INACTIVO';

  constructor(username: string) {
    super(`El usuario "${username}" ya está desactivado.`);
  }
}

// ---------- Usuario: el local donde trabaja ----------

/**
 * El local que se le quiso asignar no sirve para trabajar: no es de este
 * negocio, no existe o está cerrado. Antes se guardaba igual, y la persona
 * quedaba atada a un local donde no podía vender ni abrir caja, sin que nadie
 * entendiera por qué.
 */
export class LocalNoDisponibleException extends ErrorDeIdentidad {
  readonly code = 'LOCAL_NO_DISPONIBLE';

  constructor(motivo: 'cerrado' | 'no-existe') {
    super(
      motivo === 'cerrado'
        ? 'Ese local está cerrado. Ábrelo en Configuración o elige otro local para esta persona.'
        : 'No encontramos ese local en tu negocio. Actualiza la pantalla y elige otro.',
    );
  }
}

/**
 * "Todos los locales" es solo para administradores. Con más de un local
 * abierto, quien no es administrador tiene que quedar en uno: si no, ve la
 * caja, el stock y las ventas de todos.
 */
export class LocalObligatorioException extends ErrorDeIdentidad {
  readonly code = 'LOCAL_OBLIGATORIO';

  constructor() {
    super('Elige el local donde trabaja esta persona. «Todos los locales» es solo para administradores.');
  }
}

// ---------- Autenticación ----------

export class CredencialesInvalidasException extends ErrorDeIdentidad {
  readonly code = 'CREDENCIALES_INVALIDAS';

  constructor() {
    super('Usuario o clave incorrectos');
  }
}

/**
 * La clave actual no coincide, al cambiarse uno su propia clave.
 *
 * NO reusa `CredencialesInvalidasException` a propósito: esa mapea a 401, que
 * significa "no estás autenticado", y el cliente HTTP reacciona a un 401
 * intentando refrescar el token y cerrando la sesión. O sea que equivocarse al
 * escribir la clave actual expulsaba al usuario del sistema. Acá la sesión está
 * perfectamente bien: lo que falla es un dato del formulario, y eso es un 409
 * del mapeo por defecto, no un 401.
 */
export class PasswordActualIncorrectaException extends ErrorDeIdentidad {
  readonly code = 'PASSWORD_ACTUAL_INCORRECTA';

  constructor() {
    super('La clave actual no es correcta');
  }
}

/**
 * EL ADMINISTRADOR QUE SE CAMBIA SU PROPIA CLAVE desde la lista de Usuarios
 * sin escribir la actual (29-11-2026). Esa ruta es para ponerle clave a OTRO;
 * para la propia vale lo mismo que en "Mi clave": si deja la sesión abierta,
 * otro no se la puede cambiar y dejarlo afuera. 409 del mapeo por defecto, como
 * la clave actual equivocada: la sesión está bien, falta un dato.
 */
export class ClaveActualRequeridaException extends ErrorDeIdentidad {
  readonly code = 'CLAVE_ACTUAL_REQUERIDA';

  constructor() {
    super('Para cambiar tu propia clave, escribe primero la que usas hoy.');
  }
}

/**
 * DEMASIADOS INTENTOS FALLIDOS DE ENTRAR A UNA CUENTA.
 *
 * El tope por IP no alcanza solo: el usuario `admin` se llama igual en todos
 * los negocios y una IP del local la comparten todos. Este cuenta por CUENTA
 * Y LUGAR: cinco fallos de la cuenta desde la misma IP y esa pareja espera; o
 * treinta fallos desde la misma IP contra cualquier cuenta, y esa IP espera
 * (`CandadoDeEntrada`).
 *
 * 429 y nunca 401: un 401 en el login dice "usuario o clave incorrectos",
 * y acá lo que hay que decir es otra cosa (que espere, o que recupere la clave).
 * Mientras dura el bloqueo ni se mira la clave, así que tampoco revela si la
 * que mandó era la buena.
 */
export class DemasiadosIntentosDeEntradaException extends ErrorDeIdentidad {
  readonly code = 'DEMASIADOS_INTENTOS';
  readonly datosParaLaPantalla: { reintentarEnSegundos: number };

  constructor(segundosQueFaltan: number) {
    const minutos = Math.max(1, Math.ceil(segundosQueFaltan / 60));
    super(
      `Demasiados intentos fallidos. Espera ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'} o usa Olvidé mi clave.`,
    );
    this.datosParaLaPantalla = { reintentarEnSegundos: Math.max(1, Math.ceil(segundosQueFaltan)) };
  }
}

/**
 * DEMASIADOS INTENTOS CON LA CLAVE DEL ADMINISTRADOR (la de supervisor).
 *
 * Esa clave se tipea sobre la sesión de cualquiera, así que sin tope un cajero
 * podía probar claves de a miles hasta dar con la del dueño, y con ella entrar
 * como el dueño. Cinco fallos en quince minutos frenan a ESE usuario quince
 * minutos.
 *
 * 429 y NUNCA 401: el front cierra la sesión ante un 401, y el cajero que se
 * equivocó con la clave del jefe no tiene por qué perder su turno. La clave
 * mala sigue siendo 409 `CLAVE_INCORRECTA`.
 */
export class DemasiadosIntentosConLaClaveException extends ErrorDeIdentidad {
  readonly code = 'DEMASIADOS_INTENTOS_CON_LA_CLAVE';
  readonly datosParaLaPantalla: { reintentarEnSegundos: number };

  constructor(segundosQueFaltan: number) {
    const minutos = Math.max(1, Math.ceil(segundosQueFaltan / 60));
    super(
      `Muchos intentos con la clave de administrador. Espera ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`,
    );
    this.datosParaLaPantalla = { reintentarEnSegundos: Math.max(1, Math.ceil(segundosQueFaltan)) };
  }
}

/**
 * ENTRAR CON GOOGLE A UN USUARIO CUYO CORREO NADIE CONFIRMÓ ACÁ.
 *
 * Google prueba que la casilla es de quien entra, pero no prueba que ESE
 * usuario sea suyo: si el correo se escribió mal al crearlo (o un admin le
 * cambió el correo a otro), el dueño de esa casilla entraría como él. Por eso
 * se exige que el correo esté confirmado en HiGestio antes de abrir la puerta
 * de Google. Con usuario y clave sigue entrando como siempre.
 *
 * No es secreto revelarle esto a quien lo pide: ya probó con Google que la
 * casilla es suya.
 */
export class CorreoSinConfirmarParaGoogleException extends ErrorDeIdentidad {
  readonly code = 'CORREO_SIN_CONFIRMAR';

  constructor() {
    super(
      'Tu correo todavía no está confirmado en HiGestio. Entra con tu usuario y clave, confirma el correo desde el aviso, y después vas a poder entrar con Google.',
    );
  }
}

// ---------- Correo: enlaces de verificación y recuperación ----------

/**
 * El enlace del correo no vale: no existe, ya se usó, o se venció.
 *
 * Los tres casos dicen lo MISMO a propósito. Distinguirlos le contaría a
 * cualquiera que pruebe tokens al azar cuáles existieron alguna vez, y a quien
 * abrió el enlace no le cambia nada: en los tres casos tiene que pedir otro.
 */
export class EnlaceYaNoSirveException extends ErrorDeIdentidad {
  readonly code = 'ENLACE_YA_NO_SIRVE';

  constructor(motivo: string) {
    super(`Este enlace ya no sirve: ${motivo}. Pide uno nuevo.`);
  }
}

/**
 * Pidió otro enlace para confirmar un correo que ya está confirmado.
 *
 * No es un error grave, pero tampoco un éxito callado: si respondiera 204, la
 * pantalla diría "te mandamos el enlace" y no llegaría nada. Con el código, el
 * front sabe que tiene que dejar de ofrecer el botón.
 */
export class CorreoYaConfirmadoException extends ErrorDeIdentidad {
  readonly code = 'CORREO_YA_CONFIRMADO';

  constructor() {
    super('Tu correo ya está confirmado. No hace falta un enlace nuevo.');
  }
}

/**
 * Se pidió un enlace por correo en una instalación que no manda correos.
 *
 * Sin servicio de correo el enlace se escribe en la consola del servidor, que
 * la persona no puede leer. Responder "listo" sería dejarla mirando una bandeja
 * vacía esperando algo que no va a llegar.
 */
export class CorreoNoConfiguradoException extends ErrorDeIdentidad {
  readonly code = 'CORREO_NO_CONFIGURADO';

  constructor() {
    super('Este sistema todavía no manda correos, así que no te podemos mandar el enlace.');
  }
}

/** Pidió confirmar el correo un usuario que no tiene correo: no hay a dónde mandar el enlace. */
export class UsuarioSinCorreoException extends ErrorDeIdentidad {
  readonly code = 'USUARIO_SIN_CORREO';

  constructor() {
    super('Tu usuario no tiene un correo registrado, así que no hay nada que confirmar.');
  }
}

/**
 * El usuario de la sesión cuelga de un negocio que ya no existe.
 *
 * No debería pasar nunca en producción: se lanza para no mandar un enlace a
 * una dirección inventada. Sin el negocio no se sabe a qué dirección vuelve.
 */
export class NegocioDelUsuarioNoEncontradoException extends ErrorDeIdentidad {
  readonly code = 'NEGOCIO_NO_ENCONTRADO';

  constructor() {
    super('No encontramos el negocio de tu usuario. Vuelve a entrar y prueba de nuevo.');
  }
}

// ---------- Plan del negocio ----------

/**
 * El negocio llegó al tope de personas de su plan.
 *
 * Mismo código y mismo tono que el tope de locales (`LIMITE_DE_PLAN_ALCANZADO`
 * en tenancy): el front los trata igual y el mensaje nombra el plan que sí lo
 * permite. Un límite que solo dice "no" es una pared; uno que dice "esto lo
 * trae el plan Pyme" es una venta.
 */
export class LimiteDeUsuariosAlcanzadoException extends ErrorDeIdentidad {
  readonly code = 'LIMITE_DE_PLAN_ALCANZADO';

  constructor(datos: { tope: number; plan: string }) {
    const personas = `${datos.tope} ${datos.tope === 1 ? 'persona' : 'personas'}`;
    super(
      `Tu plan ${datos.plan} incluye ${personas}. Para agregar más, suma personas adicionales en Mi plan.` +
        ' Si alguien dejó de trabajar, desactivarlo libera su puesto.',
    );
  }
}

/**
 * Ese local ya tiene las personas que el plan da por local (24-10-2026). Mismo
 * código que el tope del negocio entero: el front los trata igual.
 */
export class LimiteDeUsuariosPorLocalAlcanzadoException extends ErrorDeIdentidad {
  readonly code = 'LIMITE_DE_PLAN_ALCANZADO';

  constructor(datos: { porLocal: number; local: string | null; plan: string }) {
    const personas = `${datos.porLocal} ${datos.porLocal === 1 ? 'persona' : 'personas'}`;
    super(
      `${datos.local ? `En ${datos.local}` : 'En ese local'} ya trabajan ${personas}, que es lo que tu plan ${datos.plan} incluye por cada local.` +
        ' Asígnala a otro local, o desactiva a alguien de ese local para liberar su puesto.',
    );
  }
}

/**
 * EL DUEÑO SE CUIDA SOLO (19-10-2026): nadie más le cambia la clave, le quita el
 * rol, lo desactiva ni le cambia el correo o el usuario de entrada. Si no, un
 * empleado con rol de administrador se quedaba con el negocio.
 */
export class SoloElDuenoPuedeException extends ErrorDeIdentidad {
  readonly code = 'SOLO_EL_DUENO_PUEDE';

  /**
   * `salida`: qué hacer en vez de pedírselo. Lo de siempre es "pídeselo a él";
   * para la clave no sirve, porque el que la perdió es él (re-auditoría del
   * 19-10: la pantalla de entrar lo mandaba al administrador, y el
   * administrador de vuelta al dueño).
   */
  constructor(que: string, salida = 'Si necesitas hacerlo, pídeselo a él.') {
    super(`Solo el dueño del negocio puede ${que}. ${salida}`);
  }
}

/** Lo que hace el dueño que perdió su clave: nadie del negocio se la puede cambiar. */
export const SALIDA_DEL_DUENO_SIN_CLAVE =
  'Si la perdió, que la recupere desde «¿Olvidaste tu clave?» con el enlace a su correo, o que nos escriba a contacto@higestio.com y se la cambiamos nosotros.';

/**
 * LOS TRES "NO" DEL GUARD DE MÓDULOS, cada uno con su código para el front.
 *
 * Son distintos porque se arreglan distinto: el que no está en el plan se
 * resuelve cambiando de plan, el apagado lo enciende un administrador en
 * Configuración, y el no otorgado se lo da el administrador a la persona en
 * Usuarios. Un mismo "no tienes acceso" para los tres mandaba al cajero a
 * pedirle al jefe algo que el jefe tampoco podía darle.
 *
 * Todos responden 403 (`STATUS_POR_CODIGO` del filtro).
 */
export class ModuloFueraDelPlanException extends ErrorDeIdentidad {
  readonly code = 'MODULO_FUERA_DEL_PLAN';
  readonly datosParaLaPantalla: { modulo: string; planQueLoTrae: string };

  constructor(modulo: string, nombreDelModulo: string, planQueLoTrae: string, planActual: string) {
    super(
      `Esto viene en el plan ${planQueLoTrae}: tu plan ${planActual} no incluye ${nombreDelModulo}. ` +
        'El administrador puede cambiar de plan en Configuración, en la pestaña Plan y locales.',
    );
    this.datosParaLaPantalla = { modulo, planQueLoTrae };
  }
}

export class ModuloApagadoException extends ErrorDeIdentidad {
  readonly code = 'MODULO_APAGADO';
  readonly datosParaLaPantalla: { modulo: string };

  constructor(modulo: string, nombreDelModulo: string) {
    super(
      `El módulo ${nombreDelModulo} está apagado en tu negocio. ` +
        'El administrador lo puede encender en Configuración, en la pestaña Módulos.',
    );
    this.datosParaLaPantalla = { modulo };
  }
}

export class ModuloNoOtorgadoException extends ErrorDeIdentidad {
  readonly code = 'MODULO_NO_OTORGADO';

  constructor(nombres: string[]) {
    // El mismo texto de antes: nombra el módulo como lo nombra el catálogo,
    // que es lo que el admin ve en Usuarios al otorgarlo.
    super(`No tienes acceso a este módulo (${nombres.join(' o ')}). Pídeselo al administrador.`);
  }
}
