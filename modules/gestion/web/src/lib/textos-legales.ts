import { CORREO_DE_SOPORTE } from './soporte'
import { ADICIONALES_DEL_PLAN, DIAS_DE_PRUEBA, PLANES_DE_LA_VITRINA, precioChileno, type PlanDeLaVitrina } from './landing'

/**
 * LOS TÉRMINOS Y CONDICIONES Y LA POLÍTICA DE PRIVACIDAD (PRD del onboarding, O9-RF4).
 *
 * Los plazos y lo que se promete al irse los decidió Danilo el 16-09-2026
 * (versión 2026-09-16).
 *
 * CAMBIAR UNA COMA ACÁ ES CAMBIAR LA VERSIÓN, que está en
 * `version-de-los-terminos.ts`: con cada negocio se guarda qué versión aceptó,
 * y un texto distinto con la misma fecha haría mentir a ese registro.
 *
 * Los precios, los días de prueba y el correo salen de las mismas constantes
 * que usa la vitrina: si cambian allá, cambian acá.
 */

/**
 * Quién presta el servicio. La dirección exacta no va todavía: es una decisión
 * abierta del PRD (§9), y por ahora se identifica con razón social, RUT, comuna
 * y correo.
 */
export const PROVEEDOR = {
  razonSocial: 'GESTIO SpA',
  rut: '78.467.868-7',
  domicilio: 'Tomé, Región del Biobío',
} as const

/** D1 del PRD: cuántos días sigue vendiendo después de vencer, y desde cuándo se avisa. */
export const DIAS_DE_GRACIA = 3
/** Lo pagado da más aire que la prueba: son los de `vigencia-del-plan.ts` en el backend. */
export const DIAS_DE_GRACIA_DE_LO_PAGADO = 30
export const DIAS_HASTA_SOLO_VENDER = 15
export const DIAS_DE_AVISO_ANTES_DE_VENCER = 7
/**
 * Los plazos de los términos, decididos el 16-09-2026: cuánto se guarda la
 * información de un negocio que se fue (sus documentos tributarios aparte, que
 * van los seis años que exige el SII), con cuánta anticipación se avisa un
 * cambio, y hasta cuánto respondemos.
 */
export const DIAS_QUE_GUARDAMOS_TRAS_TERMINAR = 40
export const DIAS_DE_AVISO_DE_CAMBIOS = 30
export const MESES_DE_TOPE_DE_RESPONSABILIDAD = 12

/** Un párrafo es un texto; una lista, un arreglo de textos. */
export type BloqueLegal = string | string[]

export interface SeccionLegal {
  titulo: string
  bloques: BloqueLegal[]
}

export interface TextoLegal {
  titulo: string
  bajada: string
  /** El asunto del correo que se arma al tocar la dirección de contacto. */
  asuntoDelCorreo: string
  secciones: SeccionLegal[]
}

function conMinuscula(texto: string): string {
  return texto.charAt(0).toLowerCase() + texto.slice(1)
}

/** Un plan en una línea, con lo mismo que promete la vitrina. */
function planEnPalabras(plan: PlanDeLaVitrina): string {
  const incluye = plan.incluye.map(conMinuscula).join('; ')
  return `${plan.nombre}: ${precioChileno(plan.precio)} al mes o ${precioChileno(plan.precioAnual)} al año (${conMinuscula(plan.limites)}). Incluye ${incluye}.`
}

const { razonSocial, rut, domicilio } = PROVEEDOR

export const TERMINOS_Y_CONDICIONES: TextoLegal = {
  titulo: 'Términos y condiciones',
  bajada: `Este es el acuerdo entre tu negocio y ${razonSocial} para usar HiGestio. Lo escribimos para que se entienda de una leída. Si algo no te queda claro, escríbenos a ${CORREO_DE_SOPORTE} antes de aceptar.`,
  asuntoDelCorreo: 'Consulta sobre los términos y condiciones',
  secciones: [
    {
      titulo: 'Quiénes somos',
      bloques: [
        `HiGestio es un servicio de ${razonSocial}, RUT ${rut}, con domicilio en ${domicilio}, Chile. Nuestro correo es ${CORREO_DE_SOPORTE}.`,
        `Cuando estos términos dicen “nosotros”, hablan de ${razonSocial}. Cuando dicen “tú”, hablan de la persona o empresa que crea un negocio en HiGestio y de quienes lo usan en su nombre.`,
      ],
    },
    {
      titulo: 'Qué es HiGestio',
      bloques: [
        'Un sistema en internet para llevar tu negocio: vender y cobrar, controlar el stock y la caja, llevar la cuenta de tus clientes y proveedores, y emitir boletas, facturas y otros documentos tributarios electrónicos ante el Servicio de Impuestos Internos (SII).',
        'Funciona en el navegador de un computador, una tablet o un teléfono, sin instalar nada.',
      ],
    },
    {
      titulo: 'Cómo aceptas estos términos',
      bloques: [
        'Los aceptas al marcar la casilla y crear tu negocio. Si lo creas a nombre de una empresa, declaras que tienes facultades para comprometerla.',
        'Con tu negocio queda guardado qué versión aceptaste y cuándo.',
      ],
    },
    {
      titulo: 'Tu cuenta y tus usuarios',
      bloques: [
        [
          'Tú creas los usuarios de tu negocio y decides qué puede hacer cada uno. Lo que se haga con esos usuarios queda a tu cargo.',
          'Cada clave es personal: no la compartas. Nunca te vamos a pedir tu clave de HiGestio.',
          `Si crees que alguien entró sin permiso, cambia la clave y avísanos a ${CORREO_DE_SOPORTE}.`,
          'Mantén al día el correo de tu cuenta: es por donde recuperas tu clave y por donde te avisamos lo importante.',
        ],
      ],
    },
    {
      titulo: 'El plan y sus precios',
      bloques: [
        'HiGestio tiene un solo plan, con todas las funciones. Se paga por mes o por año, y los precios van en pesos chilenos y con IVA incluido:',
        PLANES_DE_LA_VITRINA.map(planEnPalabras),
        `Lo que incluye el plan puede crecer. Si alguna vez tenemos que subir su precio o sacarle algo, te avisamos por correo con al menos ${DIAS_DE_AVISO_DE_CAMBIOS} días de anticipación, y puedes cancelar antes de que el cambio rija.`,
      ],
    },
    {
      titulo: 'Los adicionales',
      bloques: [
        'Si necesitas más de lo que trae el plan, puedes sumar:',
        ADICIONALES_DEL_PLAN.map(({ que, precio }) => `${que}: ${precioChileno(precio)} al mes, con IVA incluido.`),
        'Los adicionales se pagan por mes, también si tu plan se paga por año.',
        'Si sumas un adicional a mitad de un período, se cobra lo proporcional a lo que queda de ese período. Si lo sacas, lo pagado no se devuelve y el adicional dura hasta el fin de lo que ya pagaste.',
        'Si el cobro de un adicional no se puede hacer, dejamos de darte ese adicional. Nadie pierde su cuenta ni se cierra ningún local, pero no vas a poder crear más hasta volver a sumarlo.',
      ],
    },
    {
      titulo: 'La prueba gratis',
      bloques: [
        `Al crear tu negocio tienes ${DIAS_DE_PRUEBA} días para probar HiGestio con todas sus funciones, sin costo y sin dar una tarjeta.`,
        'Si al terminar la prueba no activas un plan, pasa lo que explica la sección “Si tu plan vence”.',
      ],
    },
    {
      titulo: 'Cómo se paga',
      bloques: [
        [
          'El plan se paga por adelantado, por mes o por año, según lo que elijas.',
          'Con tarjeta, el cargo se hace solo cada mes o cada año, a través de un procesador de pagos. Los datos de tu tarjeta los recibe y los guarda ese procesador: nosotros solo vemos la marca y los últimos cuatro números.',
          'Pagando por año, pagas diez meses por los doce. Y si es la primera vez que activas un plan, el primer mes es gratis: el primer cargo se hace cuando termina ese mes, que empieza al terminar tu prueba si todavía estás en ella. El mes gratis se da una sola vez por negocio.',
          `También puedes pagar por transferencia u otro medio que acordemos contigo. Para eso, escríbenos a ${CORREO_DE_SOPORTE}.`,
          `Si un cargo a tu tarjeta falla, te avisamos para que lo resuelvas. Mientras tanto tu negocio sigue funcionando hasta el fin del período pagado y ${DIAS_DE_GRACIA_DE_LO_PAGADO} días más. Desde el día ${DIAS_HASTA_SOLO_VENDER} de atraso solo puedes vender, cobrar y emitir documentos.`,
        ],
      ],
    },
    {
      titulo: 'Cancelar',
      bloques: [
        `Puedes cancelar cuando quieras, desde Configuración, en la pestaña Plan, o escribiéndonos a ${CORREO_DE_SOPORTE}. No hay permanencia mínima ni multa por irte.`,
        'Al cancelar no se hacen más cargos, y tu plan sigue funcionando hasta el último día del período que ya pagaste, sea un mes o un año. Lo pagado no se devuelve por los días que queden sin usar, salvo que la ley disponga otra cosa. Si cancelas durante el mes gratis, no se te cobra nada.',
      ],
    },
    {
      titulo: 'Si tu plan vence',
      bloques: [
        'Tu plan vence cuando termina la prueba sin que actives un plan, o cuando termina el período pagado sin que llegue el pago siguiente.',
        [
          `Desde ${DIAS_DE_AVISO_ANTES_DE_VENCER} días antes te avisamos en el sistema y por correo.`,
          `Si termina la prueba, tienes ${DIAS_DE_GRACIA} días de gracia en que todo sigue funcionando igual.`,
          `Si termina un período pagado, tienes ${DIAS_DE_GRACIA_DE_LO_PAGADO} días de gracia: los primeros ${DIAS_HASTA_SOLO_VENDER} todo sigue igual y después solo puedes vender, cobrar y emitir documentos.`,
          'Pasados esos días, tu negocio queda en modo consulta: entras, miras y bajas todos tus datos, pero no puedes vender, cobrar ni emitir documentos hasta activar un plan.',
          'Los documentos de las ventas que hiciste antes del corte se siguen enviando al SII.',
          'Vencer el plan no borra tus datos. Apenas se confirma tu pago, vuelves a vender.',
        ],
      ],
    },
    {
      titulo: 'Tus obligaciones tributarias',
      bloques: [
        'Tú eres el contribuyente. HiGestio es la herramienta con que emites, y la responsabilidad ante el SII sigue siendo tuya:',
        [
          'Los datos que cargas los decides y los revisas tú: precios, impuestos, productos exentos, y los datos de tu negocio y de tus clientes.',
          'Los documentos salen con tu RUT y se firman con tu certificado digital, a partir de lo que registras. El sistema te muestra el estado de cada uno ante el SII: revisa que queden aceptados.',
          'Tus declaraciones, el pago de tus impuestos y sus plazos son tuyos o de tu contador. No somos tu contador ni te damos asesoría tributaria.',
          'Conserva tus documentos tributarios por el plazo que exige la ley.',
          'Para emitir necesitas tu certificado digital y folios autorizados por el SII. Si tu negocio nunca ha emitido documentos electrónicos con otro sistema, el SII pide además un trámite antes de empezar: lo hacemos contigo, y los pasos que piden tu clave del SII los haces tú.',
        ],
      ],
    },
    {
      titulo: 'Tu certificado digital',
      bloques: [
        'Para firmar tus documentos, guardas en HiGestio tu certificado digital y su clave. Así lo cuidamos:',
        [
          'Lo guardamos cifrado y separado del de cualquier otro negocio. La llave que lo abre no se guarda junto con la base de datos.',
          'Solo se usa para firmar los documentos que emites y para comunicarnos con el SII en tu nombre, por ejemplo al enviar un documento o al consultar su estado.',
          'Puedes reemplazarlo cuando quieras, cargando uno nuevo.',
          `Si crees que tu certificado quedó expuesto, revócalo con la empresa que te lo emitió y avísanos a ${CORREO_DE_SOPORTE}.`,
        ],
      ],
    },
    {
      titulo: 'Tus datos y nuestro sistema',
      bloques: [
        [
          'Lo que cargas y registras en HiGestio es tuyo. Lo usamos solo para prestarte el servicio, como explica la Política de privacidad.',
          'No vendemos tus datos ni los de tus clientes.',
          `El sistema, su código y la marca HiGestio son de ${razonSocial}. Mientras tengas tu cuenta puedes usarlo para tu negocio; no puedes copiarlo, revenderlo ni ofrecerlo a otros sin un acuerdo con nosotros.`,
        ],
      ],
    },
    {
      titulo: 'Uso correcto',
      bloques: [
        'No puedes usar HiGestio para actividades ilegales, para emitir documentos falsos o a nombre de otra persona, para intentar entrar a los datos de otros negocios, ni de una forma que ponga en riesgo el sistema.',
        'Si pasa, podemos suspender el acceso. Te avisamos y te explicamos por qué, salvo que la ley o la seguridad del sistema lo impidan.',
      ],
    },
    {
      titulo: 'Disponibilidad del servicio',
      bloques: [
        'Trabajamos para que HiGestio funcione todos los días, a toda hora. Aun así, no podemos prometer que nunca falle: puede haber mantenciones, errores, cortes de internet o problemas en servicios de los que dependemos, como el del SII.',
        'Cuando una mantención planificada vaya a afectar tu trabajo, te avisamos antes. Si algo falla, lo arreglamos lo antes posible.',
        'Te recomendamos bajar a Excel de vez en cuando tus ventas, tus productos y tus clientes, desde cada pantalla.',
      ],
    },
    {
      titulo: 'Hasta dónde respondemos',
      bloques: [
        'Respondemos por los daños directos que te cause un incumplimiento nuestro, con estos límites y en la medida en que la ley lo permita:',
        [
          'No respondemos por ganancias que dejaste de percibir ni por daños indirectos.',
          `Lo máximo que respondemos es lo que nos pagaste en los últimos ${MESES_DE_TOPE_DE_RESPONSABILIDAD} meses.`,
          'No respondemos por lo que depende de ti, como los datos que cargas o el cuidado de tus claves, ni por lo que depende de otros, como el SII, tu conexión a internet o la empresa que emitió tu certificado.',
        ],
        'Estos límites no se aplican si hubo dolo o culpa grave de nuestra parte.',
      ],
    },
    {
      titulo: 'Cuando decides irte',
      bloques: [
        'Puedes dejar HiGestio cuando quieras. Antes de irte, o mientras tu negocio está en modo consulta, puedes bajar tus datos desde cada pantalla.',
        'Tus documentos tributarios electrónicos los guardamos los seis años que exige el SII, o te los entregamos completos si nos los pides al irte.',
        `El resto de la información de tu negocio la guardamos ${DIAS_QUE_GUARDAMOS_TRAS_TERMINAR} días después de terminar, por si vuelves. Pasado ese plazo la borramos, salvo lo que una ley nos obligue a conservar.`,
      ],
    },
    {
      titulo: 'Cambios a estos términos',
      bloques: [
        `Si cambiamos estos términos, publicamos la versión nueva con su fecha arriba. Si el cambio te afecta, te avisamos por correo con al menos ${DIAS_DE_AVISO_DE_CAMBIOS} días de anticipación, y si no estás de acuerdo puedes cancelar antes de que rija.`,
      ],
    },
    {
      titulo: 'Ley aplicable',
      bloques: [
        `Estos términos se rigen por las leyes de Chile. Si tenemos una diferencia, primero intentamos resolverla conversando: escríbenos a ${CORREO_DE_SOPORTE}. Si no llegamos a acuerdo, la resuelven los tribunales de justicia de Chile.`,
      ],
    },
  ],
}

export const POLITICA_DE_PRIVACIDAD: TextoLegal = {
  titulo: 'Política de privacidad',
  bajada:
    'Esta política explica qué datos personales tratamos en HiGestio, para qué, con quién los compartimos, cuánto tiempo los guardamos y cómo ejerces tus derechos, según la Ley 19.628 sobre protección de la vida privada y la Ley 21.719 sobre protección de datos personales.',
  asuntoDelCorreo: 'Consulta sobre mis datos personales',
  secciones: [
    {
      titulo: 'Quién es responsable',
      bloques: [
        `${razonSocial}, RUT ${rut}, con domicilio en ${domicilio}, Chile, es responsable de los datos de las personas que crean y usan cuentas en HiGestio.`,
        `Para cualquier consulta o pedido sobre tus datos, escríbenos a ${CORREO_DE_SOPORTE}.`,
      ],
    },
    {
      titulo: 'Qué datos tratamos',
      bloques: [
        'De ti y de los usuarios de tu negocio:',
        [
          'Los de la cuenta: nombre del negocio, dirección en internet, rubro, plan, nombre de usuario y correo. Las claves las guardamos transformadas de manera que nadie puede leerlas, tampoco nosotros.',
          'Si entras con Google, el correo y el identificador que Google nos entrega. Tu clave de Google nunca pasa por nosotros.',
          'Los datos tributarios de tu negocio: RUT, razón social, giro, dirección, teléfono y correo, y tu certificado digital con su clave, que guardamos cifrados.',
          'Los de uso y seguridad: cuándo se entra al sistema, las acciones que quedan en el historial (como anular una venta) y los registros técnicos del servidor, que incluyen la dirección IP.',
          'Los de pago: plan, montos, fechas y estado de cada pago. Si pagas con tarjeta, solo la marca y los últimos cuatro números.',
          'Lo que nos cuentas cuando nos escribes para pedir ayuda.',
        ],
        'Lo que registras sobre tus clientes, proveedores y empleados se explica aparte, en “Los datos de tus clientes”.',
      ],
    },
    {
      titulo: 'Para qué los usamos',
      bloques: [
        [
          'Para prestarte el servicio: que entres, vendas, cobres y veas tus números.',
          'Para emitir tus documentos tributarios electrónicos y enviarlos al SII en tu nombre.',
          'Para escribirte sobre tu cuenta: confirmar tu correo, recuperar tu clave, avisarte que tu plan está por vencer o que un pago falló, y responderte cuando nos pides ayuda.',
          'Para cobrar tu plan.',
          'Para cuidar la seguridad del sistema y prevenir fraudes.',
          'Para cumplir las obligaciones que nos pone la ley.',
        ],
        'Los tratamos porque son necesarios para cumplir el contrato que aceptas con los Términos y condiciones, para cumplir la ley y para proteger la seguridad del servicio. No vendemos datos, no los usamos para publicidad de terceros y no te mandamos publicidad de otras empresas.',
      ],
    },
    {
      titulo: 'Los datos de tus clientes',
      bloques: [
        'Cuando registras a tus clientes, proveedores o empleados (nombre, RUT, dirección, teléfono, correo, lo que compran o lo que te deben), tú eres el responsable de esos datos y nosotros los tratamos por encargo tuyo. Eso significa que:',
        [
          'Los usamos solo para prestarte el servicio a ti.',
          'No los usamos para contactar a esas personas por nuestra cuenta, y no los compartimos con nadie, salvo con el SII cuando van en un documento que emites.',
          'Te corresponde a ti tener un motivo válido para registrarlos y contarles que lo haces.',
          'Si una de esas personas nos pide ver o borrar sus datos, te lo hacemos saber para que le respondas, y te ayudamos a cumplir.',
        ],
      ],
    },
    {
      titulo: 'Con quién los compartimos',
      bloques: [
        'Solo con quienes hace falta para prestar el servicio, y solo lo que cada uno necesita:',
        [
          'El SII, que recibe los documentos tributarios que emites.',
          'Railway, donde funcionan nuestros servidores y la base de datos.',
          'Resend, que envía los correos del sistema.',
          'Google, si entras con tu cuenta de Google. Además, las letras de estas páginas se cargan desde Google Fonts.',
          'Cloudflare, que administra nuestro dominio y nos hace llegar los correos que nos escribes.',
          'PostHog, en Estados Unidos, que mide cómo se usa el sistema para mejorarlo, con todo el texto de las pantallas oculto; para eso guarda un identificador en tu navegador.',
          'El procesador de pagos, cuando pagas tu plan con tarjeta.',
          'Las autoridades, cuando una ley o un tribunal nos obliga a entregarlos.',
        ],
        'A cada proveedor le exigimos usar los datos solo para lo que le encargamos.',
      ],
    },
    {
      titulo: 'Dónde se guardan',
      bloques: [
        'En los servidores de Railway, un proveedor de infraestructura en la nube, fuera de Chile. Algunos de los otros proveedores de la lista anterior también procesan datos fuera de Chile.',
      ],
    },
    {
      titulo: 'Cuánto tiempo los guardamos',
      bloques: [
        [
          'Mientras tu negocio tenga cuenta en HiGestio.',
          `Si terminas, ${DIAS_QUE_GUARDAMOS_TRAS_TERMINAR} días más, por si vuelves. Después los borramos.`,
          'Tus documentos tributarios electrónicos, los seis años que exige el SII, salvo que te los entreguemos completos al irte.',
          'Lo que una ley nos obligue a guardar por más tiempo, como el registro de los pagos que nos haces, lo guardamos por el plazo que esa ley fija.',
        ],
      ],
    },
    {
      titulo: 'Tus derechos',
      bloques: [
        'Puedes pedirnos, sin costo:',
        [
          'Acceder a tus datos y saber cómo los tratamos.',
          'Corregirlos si están mal o incompletos.',
          'Borrarlos, cuando ya no sean necesarios o no haya una obligación legal de guardarlos.',
          'Oponerte a un uso determinado.',
          'Recibir una copia en un formato que puedas llevar a otro servicio.',
          'Bloquear su uso por un tiempo, mientras se resuelve un reclamo tuyo.',
        ],
        `Para pedirlo, escríbenos a ${CORREO_DE_SOPORTE} desde el correo de tu cuenta y cuéntanos qué necesitas. Podemos pedirte algo más para confirmar que eres tú. Te respondemos dentro de los plazos que fija la ley.`,
        'Si eres cliente de un negocio que usa HiGestio, ese negocio es el responsable de tus datos: pídeselo a él. Si nos escribes a nosotros, le hacemos llegar tu pedido.',
        'Si no quedas conforme con la respuesta, puedes reclamar ante la autoridad de protección de datos o ante los tribunales, según corresponda.',
      ],
    },
    {
      titulo: 'Cómo los cuidamos',
      bloques: [
        'Las conexiones van cifradas, las claves se guardan transformadas para que no se puedan leer, los certificados digitales van cifrados con una llave que se guarda aparte, y cada negocio ve solo sus propios datos. En nuestro equipo, a los datos entra solo quien lo necesita para prestar el servicio.',
        'Si ocurre un incidente de seguridad que afecte tus datos, te avisamos y tomamos las medidas que exige la ley.',
      ],
    },
    {
      titulo: 'Lo que se guarda en tu navegador',
      bloques: [
        'HiGestio guarda en tu navegador la sesión abierta y tus preferencias, como el tamaño de la letra o el menú angosto. No usamos cookies de publicidad ni herramientas para seguirte por internet. Si entras con Google, Google puede usar sus propias cookies, según sus políticas.',
      ],
    },
    {
      titulo: 'Cambios a esta política',
      bloques: [
        'Si cambiamos esta política, publicamos la versión nueva con su fecha arriba. Si el cambio es importante, te avisamos por correo antes de que rija.',
      ],
    },
  ],
}
