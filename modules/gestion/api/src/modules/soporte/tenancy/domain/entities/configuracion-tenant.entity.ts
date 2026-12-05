import { RutConfirmado } from '../events/rut-confirmado.event';
import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ColorHex } from '../value-objects/color-hex.vo';
import { Rubro } from '../value-objects/rubro.vo';
import { presetPara } from '../rubro-presets';
import {
  CATALOGO_MODULOS,
  estaEnConstruccion,
  conDependencias,
  moduloDelCatalogo,
  planAlcanza,
  sinDependientes,
  traducirClavesModulo,
} from '@shared/domain/catalogo-modulos';
import {
  completarRespuestas,
  modulosDeLasRespuestas,
  respuestasMarcadas,
  type RespuestasDelAlta,
} from '../preguntas-del-alta';
import { FinDelDiaInvalidoException, TerminoVacioException, TopeDeDescuentoInvalidoException } from '../../tenancy.exceptions';
import { esFinDelDiaValido, FIN_DEL_DIA_POR_DEFECTO } from '@shared/domain/dia-del-negocio';

/**
 * Las dos formas reales de sacar mercadería en una distribuidora. Ver el
 * comentario de `circuitoDespacho` para el porqué de cada una.
 */
export const CIRCUITOS_DESPACHO = ['al_entregar', 'con_guia'] as const;
export type CircuitoDespacho = (typeof CIRCUITOS_DESPACHO)[number];

/** Qué trae adentro la etiqueta de la balanza. `null` = el negocio no pesa. */
export type FormatoBalanza = 'peso' | 'precio' | null;

/**
 * Cuántos dígitos fijos trae la etiqueta antes del código del producto.
 *
 * 2 es como sale de fábrica la mayoría de las balanzas: `20 00012 00640 1`
 * (prefijo, producto, valor y verificador). 1 es la forma que el mostrador leía
 * hasta el 22-10-2026: `2 00012 00640 0 3`, con un dígito de relleno antes del
 * verificador. Leer una con la regla de la otra corre todo un lugar, y la
 * marraqueta de 0,640 kg se lee como 20,064 kg.
 */
export type PrefijoBalanza = 1 | 2;

export interface Terminologia {
  terminoProducto: string;
  terminoUnidad: string;
  terminoCliente: string;
  terminoVenta: string;
  terminoRemito: string;
}

/**
 * Los cuatro interruptores históricos.
 *
 * Siguen existiendo porque los lee medio sistema (despacho, el front, los
 * presets), pero YA NO SON UN DATO: se CALCULAN de `modulosActivos` cada vez
 * que alguien los pide. Ver el getter `modulos`.
 *
 * Hasta el 16-sep-2026 eran estado guardado aparte que el agregado volvía a
 * escribir en cada cambio, así que había dos fuentes de verdad para lo mismo y
 * la copia solo decía la verdad si la configuración se había vuelto a guardar
 * después de tocar los módulos.
 */
export interface ModulosTenant {
  stockActivo: boolean;
  usaRemitos: boolean;
  usaProduccion: boolean;
  emiteConSii: boolean;
}

/** Qué interruptor refleja qué módulo del catálogo. */
const FLAG_DE_MODULO: Record<string, keyof ModulosTenant> = {
  inventario: 'stockActivo',
  remitos: 'usaRemitos',
  fiscal: 'emiteConSii',
  // `usaProduccion` estuvo huérfano desde el principio: era un flag sin módulo
  // detrás. Desde que existe "Producción del día", ya tiene a quién reflejar.
  produccion: 'usaProduccion',
};

/**
 * Los cuatro interruptores, leídos de la lista de módulos.
 *
 * `emiteConSii` significa exactamente lo mismo que antes —el módulo `fiscal`
 * encendido—, porque de ahí sale el "Facturación al día con el SII" del
 * Resumen y cambiarle el significado le cambiaría la respuesta al comerciante.
 */
export function interruptoresDeModulos(modulosActivos: readonly string[]): ModulosTenant {
  const activos = new Set(modulosActivos);
  const interruptores: ModulosTenant = {
    stockActivo: false,
    usaRemitos: false,
    usaProduccion: false,
    emiteConSii: false,
  };
  for (const [clave, flag] of Object.entries(FLAG_DE_MODULO)) {
    interruptores[flag] = activos.has(clave);
  }
  return interruptores;
}

export interface ConfiguracionTenantProps {
  tenantId: UniqueEntityId;
  rubro: Rubro;
  terminologia: Terminologia;
  colorPrimario: ColorHex;
  colorSecundario: ColorHex;
  /**
   * Las claves del catálogo que el negocio tiene encendidas.
   *
   * ES LA ÚNICA fuente de verdad de qué módulos tiene el negocio; los cuatro
   * interruptores viejos de `modulos` se calculan de acá. Antes cada módulo era
   * un booleano fijo del agregado, así que agregar uno obligaba a tocar el
   * dominio, una migración y el front — que es exactamente lo que el catálogo
   * vino a terminar.
   */
  modulosActivos: string[];
  /**
   * CUÁNDO SALE LA MERCADERÍA DEL DEPÓSITO Y CUÁNDO SE EMITE EL DOCUMENTO.
   *
   * Son dos formas de trabajar de verdad y ninguna es "la correcta":
   *
   * - `al_entregar`: el repartidor marca entregada y ahí sale la boleta o
   *   factura de ese pedido. La mercadería recién baja del stock cuando se
   *   entrega, así que lo rechazado nunca salió y no hay nada que reponer. Es
   *   como trabaja la distribuidora chica, y calza con cobrar en la puerta.
   *
   * - `con_guia`: al sacar la ruta a la calle sale una guía de despacho por
   *   pedido y ahí baja el stock, porque la mercadería se subió al camión de
   *   verdad. La factura se emite después en la oficina, y lo que vuelve
   *   rechazado repone stock al cerrar la ruta. Es como trabaja la grande.
   */
  circuitoDespacho: CircuitoDespacho;
  /**
   * SI CADA COMPRA RECALCULA SOLA EL COSTO DEL PRODUCTO.
   *
   * Encendido, ingresar una factura recalcula el costo por promedio ponderado
   * con lo que acaba de entrar. Es lo que hace que el margen de los reportes
   * signifique algo: hasta ahora el costo se escribía una vez a mano y nadie
   * lo volvía a mirar, así que el margen comparaba una venta de hoy contra un
   * costo de hace meses.
   *
   * Se puede apagar porque hay negocios que administran el costo a mano —le
   * suman el flete, o lo dejan fijo por temporada— y para esos una compra que
   * les pisa el número es un estorbo, no una ayuda.
   *
   * Nace ENCENDIDO: un costo que no se actualiza nunca es la razón por la que
   * el margen era ficción, y el que quiera manejarlo a mano lo apaga una vez.
   */
  elCostoLoActualizaLaCompra: boolean;
  /**
   * QUÉ TRAE ADENTRO LA ETIQUETA DE LA BALANZA: el peso, o el precio.
   *
   * `null` = el negocio no pesa, y las etiquetas se leen como códigos comunes.
   *
   * No se puede adivinar: `01234` puede ser 1,234 kg o $1.234 y las dos
   * lecturas son plausibles. Lo sabe el comerciante, que es el que programó su
   * balanza, y equivocarse cobra diez veces de más o de menos.
   */
  formatoBalanza: FormatoBalanza;
  /**
   * CÓMO EMPIEZA LA ETIQUETA: con uno o dos dígitos fijos antes del producto.
   * Ver `PrefijoBalanza`. Tampoco se adivina: lo dice el comerciante probando
   * una etiqueta de su balanza en Configuración.
   */
  prefijoBalanza: PrefijoBalanza;
  /**
   * EL DESCUENTO A MANO MÁS GRANDE QUE EL CAJERO DA SOLO, en porcentaje del
   * renglón o de la cuenta. Más que esto pide la clave de un administrador en
   * el mostrador. `null` = sin tope. Nace en 20: un descuento mayor en un
   * almacén casi nunca es un descuento, es un error o un regalo.
   * Opcional en las props por las configuraciones armadas a mano en pruebas.
   */
  topeDescuentoManual?: number | null;
  /**
   * LA CAJA SIMPLE O CON BANCO Y TARJETAS (24-10-2026). Era el módulo "Caja
   * completa", y pasó a ser un ajuste adentro de Caja: `false` es la simple
   * (abrir, sacar plata y cerrar contando), `true` suma varias cuentas, sacar
   * plata al banco, los depósitos, la conciliación de la tarjeta y los topes
   * del cajón. El servidor no lo lee para nada: solo cambia la pantalla.
   * Opcional en las props por las configuraciones de antes; sin él, la simple.
   */
  cajaConBanco?: boolean;
  /**
   * A QUÉ HORA TERMINA EL DÍA DEL NEGOCIO ('HH:MM', hora de Chile). Con las
   * 05:00, lo vendido de madrugada cuenta en el día de ayer en el Resumen,
   * Reportes, el Excel y Mis ventas. Nace a las 00:00, el calendario de
   * siempre. Opcional en las props por las configuraciones armadas a mano.
   * Ver `@shared/domain/dia-del-negocio`.
   */
  horaFinDelDia?: string;
  /**
   * LO QUE CONTESTÓ AL REGISTRARSE (24-10-2026): Sí o No a cada pregunta del
   * alta (`preguntas-del-alta.ts`). `null` en los negocios que no las
   * contestaron, que son todos los de antes y los que se dan de alta a mano.
   *
   * Se guarda por dos cosas. Una: al subir de plan se encienden los módulos
   * del plan nuevo a los que dijo que Sí, y no los que el rubro trae por
   * defecto (al que dijo que no fía, pasar a Pyme no le enciende el fiado). Y
   * dos: el que dijo que emite con HiGestio y todavía no cargó su certificado
   * tiene ese pendiente a la vista en el Resumen, sin poder descartarlo.
   * Opcional en las props por las configuraciones armadas a mano en pruebas.
   */
  respuestasDelAlta?: RespuestasDelAlta | null;
  logo: string | null;
  moneda: string;
  /**
   * Los datos del local que van en el ticket que se le entrega al cliente.
   *
   * NO son los datos fiscales del emisor (esos viven en `fiscal` y solo los
   * tiene quien emite al SII). Son el nombre con que se conoce el negocio, la
   * dirección del local y el teléfono: el ticket salía con el nombre del tenant
   * y nada más, así que el cliente que quería reclamar un cambio no tenía a
   * dónde llamar.
   */
  datosNegocio: DatosNegocio;
}

/** Lo que se imprime en la cabecera y el pie del ticket. Todo opcional. */
/**
 * Con qué RUT factura el negocio.
 *
 * En Chile no es un detalle: el emprendedor que recién parte factura con SU
 * RUT (persona natural con giro) y una SpA con el de la empresa. Es el mismo
 * campo pero significa cosas distintas, y quien lo lee después —el contador,
 * el SII, la boleta— necesita saber cuál de las dos es.
 */
export type TipoContribuyente = 'persona' | 'empresa';

export interface DatosNegocio {
  /** El nombre con que se conoce el local, si es distinto del de la empresa. */
  nombreFantasia: string | null;
  direccion: string | null;
  telefono: string | null;
  /** Pie del ticket: "Gracias por tu compra", "Cambios con boleta dentro de 30 días". */
  mensajePie: string | null;
  /**
   * LA IDENTIDAD TRIBUTARIA DEL NEGOCIO, que hasta acá vivía en dos lugares
   * distintos y sin conectar: el RUT del tenant (que nadie llenaba) y el del
   * emisor fiscal (que solo existe si ya emite al SII).
   *
   * Va acá porque la necesita CUALQUIER comercio desde el primer día, emita o
   * no: para el contrato, para el ticket, y para que la puesta en marcha
   * fiscal no vuelva a pedir lo mismo. Cuando llegue el momento de emitir, el
   * emisor se precarga desde estos datos en vez de empezar de cero.
   */
  rut: string | null;
  tipoContribuyente: TipoContribuyente | null;
  /** El nombre legal: "Comercial Los Andes SpA", "Rosa Pérez Soto". */
  razonSocial: string | null;
  giro: string | null;
  /** A dónde le escribe el sistema, y a dónde el cliente pide su boleta. */
  email: string | null;
  /**
   * CUÁNDO EL SII CONFIRMÓ QUE ESTE RUT ES DE VERDAD.
   *
   * El dígito verificador solo prueba que el número está bien FORMADO: que no
   * hay un tipeo. No prueba que exista un contribuyente detrás, y menos que sea
   * quien dice ser. `12.345.678-5` pasa la validación y no es de nadie.
   *
   * La única prueba real que tenemos es el propio SII: los folios se piden para
   * un RUT concreto y con el certificado digital de ese contribuyente, y el
   * sobre se acepta o se rechaza. El día que el SII acepta el primer documento,
   * el RUT quedó probado por quien puede probarlo.
   *
   * `null` = declarado por el negocio y todavía sin confirmar.
   */
  rutVerificadoEl: Date | null;
  /**
   * QUIÉN LO PROBÓ. No todas las pruebas valen lo mismo y la pantalla lo dice
   * distinto según cuál sea:
   *
   * - `padron_dte`: el RUT figura en el padrón público de contribuyentes
   *   autorizados a emitir documentos electrónicos, que el SII publica abierto.
   *   Prueba que el contribuyente existe y está autorizado. NO prueba que sea
   *   quien dice ser: cualquiera puede escribir el RUT de una empresa ajena.
   * - `caf`: el archivo de folios que subió el negocio viene firmado por el SII
   *   y adentro dice para qué RUT se emitió. Tener ese archivo es bastante más
   *   que saberse el número.
   * - `certificado`: el certificado digital que subió está emitido A NOMBRE de
   *   ese RUT por una autoridad certificadora acreditada, y para abrirlo hizo
   *   falta su contraseña. No basta con saberse el número: hay que tenerlo.
   * - `dte_aceptado`: el SII aceptó un documento emitido con ese RUT y firmado
   *   con el certificado digital de ese contribuyente. Es la prueba más fuerte
   *   que existe, porque exige el certificado Y el visto bueno del SII.
   */
  rutVerificadoPor: OrigenVerificacionRut | null;
  /**
   * CUÁNDO LE PREGUNTAMOS AL SII POR ÚLTIMA VEZ, figure o no.
   *
   * Es lo que permite volver a preguntar solos, cada tanto, en vez de esperar a
   * que el comerciante se acuerde de apretar un botón. El caso normal de un
   * negocio que recién parte es "todavía no figura": pide la autorización al
   * SII y aparece semanas después. Sin esta fecha, ese negocio se quedaba para
   * siempre en "sin comprobar" aunque el SII ya lo tuviera.
   */
  rutConsultadoEl: Date | null;
  /**
   * La razón social COMO LA TIENE EL SII, si alguna de las consultas la trajo.
   * Se guarda aparte de la que escribió el comerciante: si no coinciden, hay
   * algo que revisar, y pisarle lo que escribió sería decidir por él.
   */
  razonSocialSii: string | null;
}

/** De dónde salió la prueba de que el RUT es real. Ver `rutVerificadoPor`. */
export type OrigenVerificacionRut = 'padron_dte' | 'caf' | 'certificado' | 'dte_aceptado';

/**
 * Cuánto pesa cada prueba. Una confirmación más fuerte pisa a una más débil
 * (el certificado digital prueba más que el padrón público); una más débil
 * nunca pisa a una más fuerte.
 */
const PESO_DE_LA_PRUEBA: Record<OrigenVerificacionRut, number> = {
  // Figurar en un padrón público lo puede leer cualquiera.
  padron_dte: 1,
  // El archivo de folios hay que tenerlo, pero se puede copiar.
  caf: 2,
  // El certificado hay que tenerlo Y saber su contraseña.
  certificado: 3,
  // Y esto exige las dos cosas más el visto bueno del SII.
  dte_aceptado: 4,
};

/** Un negocio recién creado no tiene ninguno de estos datos cargados. */
export const DATOS_NEGOCIO_VACIOS: DatosNegocio = {
  nombreFantasia: null,
  direccion: null,
  telefono: null,
  mensajePie: null,
  rut: null,
  tipoContribuyente: null,
  razonSocial: null,
  giro: null,
  email: null,
  rutVerificadoEl: null,
  rutVerificadoPor: null,
  rutConsultadoEl: null,
  razonSocialSii: null,
};

/**
 * Personalización del tenant (1 por tenant): terminología que ve el usuario,
 * colores del tema, módulos activos, logo y moneda. Es el equivalente del
 * singleton `Configuracion` de la referencia Django (uno por schema) en su
 * porción SaaS/personalización: lo que cambia por negocio se declara como
 * dato, no como código.
 *
 * Nace del preset del rubro (RN-13) y después el cliente lo pule a gusto
 * (RN-14). La moneda es fija 'CLP' en esta fase (RN-15).
 */
/**
 * Deja el RUT como lo espera el SII: sin puntos, con guion y el dígito en
 * mayúscula. El VO `Rut` valida el dígito verificador; acá solo se normaliza
 * la forma, porque el dato puede venir escrito de cinco maneras distintas.
 */
export function normalizarRut(valor: string | null | undefined): string | null {
  const limpio = (valor ?? '').replace(/[.\s]/g, '').toUpperCase().trim();
  if (limpio === '') return null;
  const conGuion = limpio.includes('-') ? limpio : `${limpio.slice(0, -1)}-${limpio.slice(-1)}`;
  return conGuion;
}

export class ConfiguracionTenant extends AggregateRoot<ConfiguracionTenantProps> {
  static readonly MONEDA_CLP = 'CLP';

  private constructor(props: ConfiguracionTenantProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /**
   * Crea la configuración inicial aplicando el preset del rubro. No registra
   * evento propio: el alta la cubre `tenant.creado` (esta configuración se
   * crea como parte del aprovisionamiento del tenant).
   */
  static crear(
    tenantId: UniqueEntityId,
    rubro: Rubro,
    /** El plan contratado: decide cuáles de los módulos pedidos alcanza a encender. */
    plan: string = 'inicio',
    /**
     * Lo que contestó a las preguntas del alta. Sin ellas (un alta a mano, un
     * front de antes) nace con las que su rubro deja marcadas.
     */
    respuestas?: unknown,
  ): ConfiguracionTenant {
    const preset = presetPara(rubro.codigo);
    const contestadas = respuestas === undefined || respuestas === null ? null : completarRespuestas(rubro.codigo, respuestas);
    const configuracion = new ConfiguracionTenant({
      tenantId,
      rubro,
      terminologia: {
        terminoProducto: preset.terminoProducto,
        terminoUnidad: preset.terminoUnidad,
        terminoCliente: preset.terminoCliente,
        terminoVenta: preset.terminoVenta,
        terminoRemito: preset.terminoRemito,
      },
      colorPrimario: ColorHex.crear(preset.colorPrimario),
      colorSecundario: ColorHex.crear(preset.colorSecundario),
      // Lo que encienden sus respuestas, o las que su rubro deja marcadas.
      modulosActivos: modulosDeLasRespuestas(contestadas ?? respuestasMarcadas(rubro.codigo), plan),
      // El más simple de los dos: el que recién empieza entrega y factura en el
      // mismo acto, y el que necesita el otro lo cambia sabiendo por qué.
      circuitoDespacho: 'al_entregar',
      elCostoLoActualizaLaCompra: true,
      // Nace apagado: la enorme mayoría de los negocios no pesa, y leer como
      // etiqueta un código que no lo es le cobraría cualquier cosa a un cliente.
      formatoBalanza: null,
      // Como sale de fábrica la mayoría de las balanzas.
      prefijoBalanza: 2,
      topeDescuentoManual: ConfiguracionTenant.TOPE_DESCUENTO_MANUAL_POR_DEFECTO,
      // La simple: el primer negocio real terminó con quince cuentas creadas a
      // mano porque la pantalla le ofrecía crear cuentas antes que cerrar el día.
      cajaConBanco: false,
      respuestasDelAlta: contestadas,
      logo: null,
      datosNegocio: { ...DATOS_NEGOCIO_VACIOS },
      moneda: ConfiguracionTenant.MONEDA_CLP,
    });
    return configuracion;
  }

  static desdePersistencia(
    props: ConfiguracionTenantProps,
    id: UniqueEntityId,
  ): ConfiguracionTenant {
    return new ConfiguracionTenant(props, id);
  }

  /**
   * RN-13: aplica el preset del rubro partiendo de la base completa y
   * superponiendo el del rubro (mismo merge que `aplicar_preset` del Django),
   * para no arrastrar claves del rubro anterior. Pisa terminología, colores
   * y módulos del preset; conserva `emiteConSii`, logo y moneda (no son del
   * preset: son estado propio del cliente).
   */
  aplicarPresetRubro(rubro: Rubro, plan: string = 'inicio'): void {
    const preset = presetPara(rubro.codigo);
    this.props.rubro = rubro;
    this.props.terminologia = {
      terminoProducto: preset.terminoProducto,
      terminoUnidad: preset.terminoUnidad,
      terminoCliente: preset.terminoCliente,
      terminoVenta: preset.terminoVenta,
      terminoRemito: preset.terminoRemito,
    };
    this.props.colorPrimario = ColorHex.crear(preset.colorPrimario);
    this.props.colorSecundario = ColorHex.crear(preset.colorSecundario);
    // El preset es el punto de partida, no una jaula: al cambiar de rubro se
    // reaplica lo que ese rubro trae encendido, pero se CONSERVA lo que el
    // cliente había prendido a mano y el rubro nuevo no contempla.
    const emitiaAlSii = this.props.modulosActivos.includes('fiscal');
    // Y se conserva también lo que está en construcción y el negocio tiene
    // encendido. El preset sale de lo que SÍ se ofrece, así que no lo trae: si
    // no se conservara acá, cambiar de rubro —o REAPLICAR EL MISMO— le apagaría
    // algo que hoy usa, y la pantalla de módulos no se lo vuelve a ofrecer para
    // encenderlo de nuevo. Esconder no es apagar.
    const enConstruccionEncendidos = this.props.modulosActivos.filter(estaEnConstruccion);
    // Los módulos quedan como los trae el rubro nuevo: los de sus respuestas
    // marcadas. Y esas pasan a ser sus respuestas, para que subir de plan
    // encienda lo del rubro que eligió y no lo que contestó para el anterior.
    // Lo único que se conserva es si dijo que emite, igual que la emisión.
    const marcadas = respuestasMarcadas(rubro.codigo);
    const anteriores = this.props.respuestasDelAlta ?? null;
    this.props.respuestasDelAlta =
      anteriores === null ? null : { ...marcadas, emite: anteriores.emite };
    const delPreset = modulosDeLasRespuestas(marcadas, plan);
    this.props.modulosActivos = conDependencias([
      ...delPreset,
      ...(emitiaAlSii ? ['fiscal'] : []),
      ...enConstruccionEncendidos,
    ]);
  }

  /**
   * AJUSTA LOS MÓDULOS AL PLAN NUEVO, sin tocar nada más.
   *
   * No sirve `aplicarPresetRubro` para esto: ese reaplica también la
   * terminología y los colores, y le borraría al cliente el nombre que le puso
   * a sus cosas y el color de su marca. Un cambio de plan no es un cambio de
   * rubro.
   *
   * Al SUBIR de plan se encienden los módulos del plan nuevo a los que dijo
   * que Sí al registrarse (o, si no contestó, los que su rubro deja marcados):
   * es exactamente lo que se está comprando, y dejarlos apagados obligaría a
   * prenderlos a mano sabiendo que existen. Es lo que se le prometió al
   * registrarse: "esto viene en el plan Pyme".
   *
   * Al BAJAR se apaga lo que el plan nuevo ya no cubre, y en cascada lo que
   * dependía de eso. Es la parte incómoda y es la que no puede faltar: si no,
   * el negocio se queda con las pantallas del plan caro pagando el barato.
   *
   * Lo que el cliente había prendido a mano se conserva mientras el plan nuevo
   * lo permita.
   *
   * SOLO SE ENCIENDE LO QUE EL PLAN NUEVO AGREGA (revisión del 24-10-2026).
   * Antes se encendían TODAS las respuestas Sí del alta, también las del plan
   * que ya tenía: el dueño que apagó a mano el Fiado o la Caja estando en
   * Inicio los veía volver solos al pasar a Pyme, o al pagar el mismo plan.
   * Lo que su plan de antes ya alcanzaba lo decidió él después del alta, y se
   * queda como lo dejó.
   */
  ajustarModulosAlPlan(plan: string, planAnterior: string): void {
    const delPlan = modulosDeLasRespuestas(this.respuestasParaLosModulos(), plan).filter((clave) => {
      const modulo = moduloDelCatalogo(clave);
      return modulo !== null && !planAlcanza(planAnterior, modulo.planMinimo);
    });
    const conservados = this.props.modulosActivos.filter((clave) => {
      const modulo = moduloDelCatalogo(clave);
      return modulo !== null && planAlcanza(plan, modulo.planMinimo);
    });
    this.props.modulosActivos = sinDependientes(conDependencias([...delPlan, ...conservados]));
  }

  /**
   * Enciende exactamente estas claves (más lo que necesiten para funcionar).
   *
   * Lo que no se puede apagar sigue encendido aunque no venga en la lista, y lo
   * que quedó colgando sin su dependencia se apaga en cascada: apagar Ventas no
   * puede dejar Notas de crédito prendida sobre algo que ya no está.
   */
  definirModulosActivos(claves: string[]): void {
    const obligatorios = CATALOGO_MODULOS.filter((m) => !m.apagable).map((m) => m.clave);
    // Acá NO se conserva lo que está en construcción, a propósito: lo que el
    // negocio ya tiene encendido se lo sigue mostrando la pantalla de módulos
    // (`ConsultarModulosUseCase`), así que viene en esta lista cuando lo deja
    // prendido y NO viene cuando lo apaga a propósito. Conservarlo a la fuerza
    // dejaba un interruptor que se apaga, se guarda y vuelve solo.
    // Las claves viejas (un front de antes abierto) se traducen a las de hoy.
    this.props.modulosActivos = sinDependientes(
      conDependencias([
        ...traducirClavesModulo(claves).filter((c) => moduloDelCatalogo(c) !== null),
        ...obligatorios,
      ]),
    );
  }

  /** Las que contestó, o las que su rubro deja marcadas si no contestó. */
  private respuestasParaLosModulos(): RespuestasDelAlta {
    return this.props.respuestasDelAlta ?? respuestasMarcadas(this.props.rubro.codigo);
  }

  /** Lo que contestó al registrarse, o `null` si no pasó por las preguntas. */
  get respuestasDelAlta(): RespuestasDelAlta | null {
    const respuestas = this.props.respuestasDelAlta ?? null;
    return respuestas === null ? null : { ...respuestas };
  }

  get modulosActivos(): string[] {
    return [...this.props.modulosActivos];
  }

  tieneModulo(clave: string): boolean {
    return this.props.modulosActivos.includes(clave);
  }

  /** RN-14 (Capa 4): pulido por cliente; ningún término puede quedar vacío. */
  actualizarTerminologia(cambios: Partial<Terminologia>): void {
    const nueva: Terminologia = { ...this.props.terminologia };
    for (const campo of Object.keys(cambios) as (keyof Terminologia)[]) {
      const valor = cambios[campo];
      if (valor === undefined) {
        continue;
      }
      const limpio = valor.trim();
      if (limpio === '') {
        throw new TerminoVacioException(campo);
      }
      nueva[campo] = limpio;
    }
    this.props.terminologia = nueva;
  }

  /** Capa 4: el cliente ajusta su tema (los VO ColorHex ya validan RN-12). */
  actualizarColores(primario: ColorHex, secundario: ColorHex): void {
    this.props.colorPrimario = primario;
    this.props.colorSecundario = secundario;
  }

  /**
   * Activa/desactiva módulos por los flags históricos.
   *
   * Se mantiene porque hay un endpoint y un front que todavía hablan así, pero
   * ESCRIBE SOBRE EL CATÁLOGO: si solo tocara los flags, la lista de módulos
   * —que es la fuente de verdad— quedaría contradiciéndolos, y el primer cambio
   * de rubro pisaría lo que el cliente acababa de encender.
   *
   */
  actualizarModulos(cambios: Partial<ModulosTenant>): void {
    const activos = new Set(this.props.modulosActivos);
    for (const [clave, flag] of Object.entries(FLAG_DE_MODULO)) {
      const valor = cambios[flag];
      if (valor === undefined) continue;
      if (valor) activos.add(clave);
      else activos.delete(clave);
    }
    this.definirModulosActivos([...activos]);
  }

  /** Cuándo sale la mercadería y cuándo se emite el documento. */
  get circuitoDespacho(): CircuitoDespacho {
    return this.props.circuitoDespacho;
  }

  definirCircuitoDespacho(circuito: CircuitoDespacho): void {
    this.props.circuitoDespacho = circuito;
  }

  get elCostoLoActualizaLaCompra(): boolean {
    return this.props.elCostoLoActualizaLaCompra;
  }

  definirSiElCostoLoActualizaLaCompra(activo: boolean): void {
    this.props.elCostoLoActualizaLaCompra = activo;
  }

  /** La caja simple (`false`) o con banco y tarjetas (`true`). */
  get cajaConBanco(): boolean {
    return this.props.cajaConBanco === true;
  }

  definirCajaConBanco(conBanco: boolean): void {
    this.props.cajaConBanco = conBanco;
  }

  /** Qué trae adentro la etiqueta de la balanza. `null` la apaga. */
  get formatoBalanza(): FormatoBalanza {
    return this.props.formatoBalanza;
  }

  /** Con cuántos dígitos fijos empieza la etiqueta. */
  get prefijoBalanza(): PrefijoBalanza {
    return this.props.prefijoBalanza;
  }

  /** Sin `prefijo`, queda el que estaba: el front viejo solo manda el formato. */
  definirFormatoBalanza(formato: FormatoBalanza, prefijo?: PrefijoBalanza): void {
    this.props.formatoBalanza = formato;
    if (prefijo !== undefined) this.props.prefijoBalanza = prefijo;
  }

  static readonly TOPE_DESCUENTO_MANUAL_POR_DEFECTO = 20;

  /** Hasta qué porcentaje de descuento a mano no se pide la clave de un administrador. `null` = sin tope. */
  get topeDescuentoManual(): number | null {
    return this.props.topeDescuentoManual === undefined
      ? ConfiguracionTenant.TOPE_DESCUENTO_MANUAL_POR_DEFECTO
      : this.props.topeDescuentoManual;
  }

  definirTopeDescuentoManual(porcentaje: number | null): void {
    if (porcentaje !== null && (!Number.isInteger(porcentaje) || porcentaje < 1 || porcentaje > 100)) {
      throw new TopeDeDescuentoInvalidoException();
    }
    this.props.topeDescuentoManual = porcentaje;
  }

  /** A qué hora termina el día del negocio. Sin elegir, a medianoche. */
  get horaFinDelDia(): string {
    return this.props.horaFinDelDia ?? FIN_DEL_DIA_POR_DEFECTO;
  }

  definirHoraFinDelDia(hora: string): void {
    if (!esFinDelDiaValido(hora)) throw new FinDelDiaInvalidoException();
    this.props.horaFinDelDia = hora;
  }


  /** Ruta del logo (null o vacío = sin logo). */
  asignarLogo(ruta: string | null): void {
    const limpia = (ruta ?? '').trim();
    this.props.logo = limpia === '' ? null : limpia;
  }

  /**
   * EL SII CONFIRMÓ EL RUT.
   *
   * Se llama cuando el SII acepta un documento del negocio, que es la única
   * prueba real de que ese RUT existe y es suyo: los folios se piden para ese
   * RUT y con su certificado digital, así que un documento aceptado no puede
   * venir de un RUT inventado.
   *
   * Es idempotente y conserva la PRIMERA fecha: lo que interesa es desde cuándo
   * está probado, no cuál fue el último documento aceptado.
   */
  /**
   * DEJA CONSTANCIA DE QUE PREGUNTAMOS, aunque la respuesta haya sido que no
   * figura. Es lo que hace que la reconsulta automática tenga sentido: sabemos
   * a quién ya le preguntamos y hace cuánto.
   */
  registrarConsultaAlPadron(cuando: Date): void {
    this.props.datosNegocio = { ...this.props.datosNegocio, rutConsultadoEl: cuando };
  }

  confirmarRutConElSii(
    cuando: Date,
    origen: OrigenVerificacionRut,
    razonSocialSii: string | null = null,
  ): void {
    const actuales = this.props.datosNegocio;
    if (actuales.rut === null) return;

    const previo = actuales.rutVerificadoPor;
    // Una prueba MÁS FUERTE pisa a una más débil, y se queda con su fecha: pasar
    // del padrón público al documento aceptado es información nueva y hay que
    // mostrarla. Una prueba igual o más débil no toca la fecha, así que repetir
    // la consulta no reescribe "desde cuándo" está probado.
    const mejora = previo === null || PESO_DE_LA_PRUEBA[origen] > PESO_DE_LA_PRUEBA[previo];

    this.props.datosNegocio = {
      ...actuales,
      rutVerificadoEl: mejora ? cuando : actuales.rutVerificadoEl,
      rutVerificadoPor: mejora ? origen : previo,
      // La razón social del SII se completa apenas alguna consulta la trae, sin
      // importar qué prueba ganó: el dato sirve igual.
      razonSocialSii: razonSocialSii ?? actuales.razonSocialSii,
    };

    // SOLO LA PRIMERA VEZ se avisa. Después el RUT ya estaba confirmado y una
    // prueba mejor no es noticia para nadie que no sea nosotros.
    if (previo === null) {
      this.record(
        new RutConfirmado(this.id.toString(), actuales.rut, origen, razonSocialSii ?? null),
      );
    }
  }

  /**
   * Los datos del local que van en el ticket. Ausente = no se toca; vacío o
   * `null` borra ese dato.
   */
  actualizarDatosNegocio(cambios: Partial<DatosNegocio>): void {
    const limpiar = (valor: string | null | undefined) => {
      const limpio = (valor ?? '').trim();
      return limpio === '' ? null : limpio;
    };
    const actuales = this.props.datosNegocio;
    this.props.datosNegocio = {
      nombreFantasia:
        cambios.nombreFantasia !== undefined ? limpiar(cambios.nombreFantasia) : actuales.nombreFantasia,
      direccion: cambios.direccion !== undefined ? limpiar(cambios.direccion) : actuales.direccion,
      telefono: cambios.telefono !== undefined ? limpiar(cambios.telefono) : actuales.telefono,
      mensajePie: cambios.mensajePie !== undefined ? limpiar(cambios.mensajePie) : actuales.mensajePie,
      // El RUT se guarda NORMALIZADO (sin puntos y con guion), que es como lo
      // espera el SII. Quien lo escribe lo hace como quiere.
      rut: cambios.rut !== undefined ? normalizarRut(cambios.rut) : actuales.rut,
      tipoContribuyente:
        cambios.tipoContribuyente !== undefined
          ? cambios.tipoContribuyente
          : actuales.tipoContribuyente,
      razonSocial:
        cambios.razonSocial !== undefined ? limpiar(cambios.razonSocial) : actuales.razonSocial,
      giro: cambios.giro !== undefined ? limpiar(cambios.giro) : actuales.giro,
      email: cambios.email !== undefined ? limpiar(cambios.email)?.toLowerCase() ?? null : actuales.email,
      // CAMBIAR EL RUT BORRA LA CONFIRMACIÓN. Lo que el SII probó fue el RUT
      // anterior; arrastrar el sello a un número nuevo sería mentir.
      ...(cambios.rut !== undefined && normalizarRut(cambios.rut) !== actuales.rut
        ? {
            rutVerificadoEl: null,
            rutVerificadoPor: null,
            razonSocialSii: null,
            // También se olvida que preguntamos: la respuesta era sobre el
            // número anterior, y el nuevo hay que consultarlo de cero.
            rutConsultadoEl: null,
          }
        : {
            rutVerificadoEl: actuales.rutVerificadoEl,
            rutVerificadoPor: actuales.rutVerificadoPor,
            razonSocialSii: actuales.razonSocialSii,
            rutConsultadoEl: actuales.rutConsultadoEl,
          }),
    };
  }

  // ── Getters ──────────────────────────────────────────────────────────────

  get tenantId(): UniqueEntityId {
    return this.props.tenantId;
  }

  get rubro(): Rubro {
    return this.props.rubro;
  }

  get terminologia(): Readonly<Terminologia> {
    return this.props.terminologia;
  }

  get colorPrimario(): ColorHex {
    return this.props.colorPrimario;
  }

  get colorSecundario(): ColorHex {
    return this.props.colorSecundario;
  }

  /**
   * Los cuatro interruptores viejos, calculados de la lista de módulos.
   *
   * No se guardan: se arman acá cada vez. Así el que los lee (el Resumen, la
   * pantalla de Configuración, la puesta en marcha fiscal, el despacho) ve
   * siempre lo mismo que la lista, aunque los módulos hayan cambiado sin que
   * nadie vuelva a guardar la configuración.
   */
  get modulos(): Readonly<ModulosTenant> {
    return interruptoresDeModulos(this.props.modulosActivos);
  }

  get datosNegocio(): DatosNegocio {
    return this.props.datosNegocio;
  }

  get logo(): string | null {
    return this.props.logo;
  }

  get moneda(): string {
    return this.props.moneda;
  }
}
