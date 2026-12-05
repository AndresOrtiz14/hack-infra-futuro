import type { CodigoRubro } from './value-objects/rubro.vo';
import {
  conDependencias,
  moduloDelCatalogo,
  ORDEN_PLANES,
  planAlcanza,
  sinDependientes,
  type ClaveModulo,
  type PlanMinimo,
} from '@shared/domain/catalogo-modulos';

/**
 * LAS PREGUNTAS DEL ALTA (24-10-2026, aprobadas por el dueño).
 *
 * Hasta acá el rubro encendía una lista fija de módulos, y esa lista decía dos
 * mentiras: que toda botillería fía y que ningún almacén toma encargos. Ahora
 * el que se registra elige su tipo de negocio y contesta preguntas cortas, de
 * Sí o No, sobre lo que HACE. Cada respuesta enciende o apaga módulos, y el
 * tipo de negocio solo deja marcadas las respuestas más comunes.
 *
 * Son DATOS, como el catálogo: cambiar una pregunta o lo que enciende es
 * cambiar esta lista. El front las pide al servidor (`GET
 * /tenants/preguntas-del-alta`) en vez de tener su propia copia, para que lo
 * que la pantalla dice que se enciende sea lo mismo que se enciende.
 *
 * La pregunta del tipo de negocio (la 0) y la de cargar productos (la 17) no
 * están acá porque no encienden módulos: la primera elige el rubro y la otra
 * solo decide a qué pantalla se entra después.
 */
export const CLAVES_PREGUNTA = [
  'emite',
  'stock',
  'vencimientos',
  'caja',
  'fiado',
  'facturaANegocios',
  'gastos',
  'contador',
  'promociones',
  'recargas',
  'envases',
  'produce',
  'encargos',
  'pedidos',
  'guias',
  'variosLocales',
] as const;

export type ClavePregunta = (typeof CLAVES_PREGUNTA)[number];

/** Lo que contestó: Sí (`true`) o No (`false`) a cada pregunta. */
export type RespuestasDelAlta = Record<ClavePregunta, boolean>;

export interface PreguntaDelAlta {
  clave: ClavePregunta;
  /** Como la lee el comerciante, en una línea. */
  texto: string;
  /** Una aclaración corta, cuando la pregunta sola se presta a dudas. */
  ayuda?: string;
  /** Los módulos que enciende el Sí. */
  modulos: readonly ClaveModulo[];
  /**
   * Solo se pregunta si a esta otra le dijo que Sí. Preguntar por los
   * vencimientos al que no quiere llevar stock es preguntar por algo que no va
   * a poder usar.
   */
  soloSi?: ClavePregunta;
  /** Cómo se llaman los botones, cuando no son Sí y No. */
  opciones?: { si: string; no: string };
}

export const PREGUNTAS_DEL_ALTA: readonly PreguntaDelAlta[] = [
  {
    clave: 'emite',
    texto: '¿Vas a emitir tus boletas y facturas desde HiGestio?',
    ayuda: 'Si dices que no, sigues con tu sistema de siempre y HiGestio solo anota la venta.',
    modulos: ['fiscal', 'notas_credito'],
  },
  {
    clave: 'stock',
    texto: '¿Quieres saber cuánto te queda de cada producto?',
    ayuda: 'También anota lo que se pierde y te deja cambiar el precio de muchos productos de una.',
    modulos: ['inventario'],
  },
  {
    clave: 'vencimientos',
    texto: '¿Se te vencen productos, como lácteos o cecinas?',
    ayuda: 'Te avisa antes de que se pierdan.',
    modulos: ['vencimientos'],
    soloSi: 'stock',
  },
  {
    clave: 'caja',
    texto: '¿Cuadras la caja al cerrar el día?',
    modulos: ['tesoreria'],
  },
  {
    clave: 'fiado',
    texto: '¿Le fías a tus clientes?',
    modulos: ['clientes', 'cuenta_corriente'],
  },
  {
    clave: 'facturaANegocios',
    texto: '¿Le vendes con factura a otros negocios?',
    ayuda: 'Guarda sus datos para facturar, y no los escribes cada vez.',
    modulos: ['clientes'],
  },
  {
    clave: 'gastos',
    texto: '¿Anotas lo que gastas y lo que le compras a tus proveedores?',
    modulos: ['gastos'],
  },
  {
    clave: 'contador',
    texto: '¿Le pasas los libros de compra y venta a un contador?',
    modulos: ['libro_iva'],
  },
  {
    clave: 'promociones',
    texto: '¿Haces ofertas, como "llevando 3, $1.000" o combos?',
    modulos: ['promociones'],
  },
  {
    clave: 'recargas',
    texto: '¿Cobras recargas de celular, Bip! o cuentas de luz y agua?',
    modulos: ['servicios_terceros'],
  },
  {
    clave: 'envases',
    texto: '¿Cobras el envase cuando el cliente no trae el casco?',
    modulos: ['envases_retornables'],
  },
  {
    clave: 'produce',
    texto: '¿Haces lo que vendes, como pan, tortas o comida?',
    modulos: ['produccion', 'recetas'],
  },
  {
    clave: 'encargos',
    texto: '¿Tomas encargos con abono, como una torta para el sábado?',
    modulos: ['encargos'],
  },
  {
    clave: 'pedidos',
    texto: '¿Tomas pedidos por teléfono o WhatsApp y los vas a dejar?',
    modulos: ['pedidos'],
  },
  {
    clave: 'guias',
    texto: '¿La mercadería sale antes de que la factures?',
    ayuda: 'Por ejemplo, la cargas al camión y facturas a fin de mes.',
    modulos: ['remitos'],
  },
  {
    clave: 'variosLocales',
    texto: '¿Cuántos locales tienes?',
    modulos: ['traspasos'],
    opciones: { si: 'Más de uno', no: 'Uno' },
  },
];

const POR_CLAVE = new Map(PREGUNTAS_DEL_ALTA.map((p) => [p.clave, p]));

/**
 * LOS MÓDULOS QUE VIENEN SIEMPRE, sin pregunta: vender, el Resumen y la
 * Configuración son el sistema mismo, y los Reportes y la Bitácora vienen con
 * el plan Pyme (el techo del plan los saca del Inicio).
 */
export const MODULOS_SIEMPRE: readonly ClaveModulo[] = ['ventas', 'dashboard', 'config', 'reportes', 'auditoria'];

/**
 * LOS TIPOS DE NEGOCIO DE LA PRIMERA PREGUNTA. Son los cuatro rubros más
 * "Otro", que NO es un rubro nuevo: se guarda como almacén (el más general)
 * pero con sus propias respuestas marcadas, las de alguien de quien no se sabe
 * nada.
 */
export const TIPOS_DE_NEGOCIO = ['almacen', 'botilleria', 'panaderia', 'distribuidora', 'otro'] as const;
export type TipoDeNegocio = (typeof TIPOS_DE_NEGOCIO)[number];

/** Lo que cada tipo deja marcado: `true` Sí, `false` No, `null` no se le pregunta. */
type Marcadas = Record<ClavePregunta, boolean | null>;

export interface TipoDeNegocioDelAlta {
  codigo: TipoDeNegocio;
  nombre: string;
  /** Con qué rubro se guarda. */
  rubro: CodigoRubro;
  /**
   * Las respuestas que vienen marcadas. `null` es "no se pregunta": lo que ese
   * rubro casi nunca hace. Queda en No y se enciende después si quiere.
   */
  marcadas: Marcadas;
}

export const TIPOS_DEL_ALTA: Readonly<Record<TipoDeNegocio, TipoDeNegocioDelAlta>> = {
  almacen: {
    codigo: 'almacen',
    nombre: 'Almacén, minimarket o verdulería',
    rubro: 'almacen',
    marcadas: {
      emite: true,
      stock: true,
      vencimientos: true,
      caja: true,
      fiado: true,
      facturaANegocios: false,
      gastos: true,
      contador: true,
      promociones: true,
      recargas: false,
      envases: null,
      produce: null,
      encargos: false,
      pedidos: false,
      guias: false,
      variosLocales: false,
    },
  },
  botilleria: {
    codigo: 'botilleria',
    nombre: 'Botillería',
    rubro: 'botilleria',
    marcadas: {
      emite: true,
      stock: true,
      vencimientos: false,
      caja: true,
      fiado: false,
      facturaANegocios: false,
      gastos: true,
      contador: true,
      promociones: true,
      recargas: false,
      envases: true,
      produce: null,
      encargos: null,
      pedidos: true,
      guias: false,
      variosLocales: false,
    },
  },
  panaderia: {
    codigo: 'panaderia',
    nombre: 'Panadería',
    rubro: 'panaderia',
    marcadas: {
      emite: true,
      stock: true,
      vencimientos: false,
      caja: true,
      fiado: false,
      facturaANegocios: true,
      gastos: true,
      contador: true,
      promociones: false,
      recargas: false,
      envases: null,
      produce: true,
      encargos: true,
      pedidos: true,
      guias: true,
      variosLocales: false,
    },
  },
  distribuidora: {
    codigo: 'distribuidora',
    nombre: 'Mayorista o distribuidora',
    rubro: 'distribuidora',
    marcadas: {
      emite: true,
      stock: true,
      vencimientos: true,
      caja: true,
      fiado: true,
      facturaANegocios: true,
      gastos: true,
      contador: true,
      promociones: false,
      recargas: false,
      envases: true,
      produce: null,
      encargos: null,
      pedidos: true,
      guias: true,
      variosLocales: false,
    },
  },
  otro: {
    codigo: 'otro',
    nombre: 'Otro',
    rubro: 'almacen',
    marcadas: {
      emite: true,
      stock: false,
      vencimientos: false,
      caja: true,
      fiado: false,
      facturaANegocios: false,
      gastos: true,
      contador: true,
      promociones: false,
      recargas: false,
      envases: false,
      produce: false,
      encargos: false,
      pedidos: false,
      guias: false,
      variosLocales: false,
    },
  },
};

/** Las respuestas marcadas de un tipo, con lo que no se pregunta en No. */
export function respuestasMarcadas(tipo: TipoDeNegocio): RespuestasDelAlta {
  const marcadas = TIPOS_DEL_ALTA[tipo].marcadas;
  const respuestas = {} as RespuestasDelAlta;
  for (const clave of CLAVES_PREGUNTA) respuestas[clave] = marcadas[clave] === true;
  return respuestas;
}

/**
 * LAS RESPUESTAS COMPLETAS, a partir de lo que llegó.
 *
 * Lo que no vino (un front que no hizo alguna pregunta) sale de lo marcado del
 * rubro, que es lo que la pantalla le habría dejado puesto. Una clave que no
 * existe, o un valor que no es Sí ni No, se descarta en silencio: la API es
 * pública y un dato raro no puede dejar a nadie sin poder registrarse.
 *
 * Y la que depende de otra queda en No si la otra es No: sin stock no hay
 * vencimientos que avisar, diga lo que diga.
 */
export function completarRespuestas(rubro: CodigoRubro, llegaron: unknown): RespuestasDelAlta {
  const respuestas = respuestasMarcadas(rubro);
  if (llegaron !== null && typeof llegaron === 'object' && !Array.isArray(llegaron)) {
    for (const [clave, valor] of Object.entries(llegaron as Record<string, unknown>)) {
      if (POR_CLAVE.has(clave as ClavePregunta) && typeof valor === 'boolean') {
        respuestas[clave as ClavePregunta] = valor;
      }
    }
  }
  for (const pregunta of PREGUNTAS_DEL_ALTA) {
    if (pregunta.soloSi !== undefined && !respuestas[pregunta.soloSi]) respuestas[pregunta.clave] = false;
  }
  return respuestas;
}

/** El plan más chico que alcanza para TODO lo que enciende una pregunta. */
export function planDeLaPregunta(pregunta: PreguntaDelAlta): PlanMinimo {
  let plan: PlanMinimo = 'inicio';
  for (const clave of pregunta.modulos) {
    const minimo = moduloDelCatalogo(clave)?.planMinimo ?? 'inicio';
    if (ORDEN_PLANES.indexOf(minimo) > ORDEN_PLANES.indexOf(plan)) plan = minimo;
  }
  return plan;
}

/**
 * LOS MÓDULOS QUE ENCIENDEN LAS RESPUESTAS, recortados por el plan.
 *
 * Lo que es de un plan más grande NO se enciende (decisión del dueño: se le
 * avisa "esto viene en el plan Pyme" y queda apagado). Por eso el recorte va
 * ANTES de sumar las dependencias: los Pedidos de un negocio en Inicio no
 * pueden dejarle encendidos los Clientes que solo estaban ahí por ellos. Y se
 * vuelve a recortar después, por si una dependencia fuera de un plan más
 * grande que el módulo que la pide.
 *
 * `fiscal` NO se enciende acá aunque diga que emite: encender la emisión sin
 * certificado ni folios deja cada venta fallando al emitir, y por eso la
 * Configuración no deja (`exigirQueFiscalEsteListo`). Se enciende en el último
 * paso de la pestaña SII, que es a donde el que dijo Sí entra apenas se
 * registra.
 */
export function modulosDeLasRespuestas(respuestas: RespuestasDelAlta, plan: string): string[] {
  const alcanza = (clave: string) => {
    const modulo = moduloDelCatalogo(clave);
    return modulo !== null && planAlcanza(plan, modulo.planMinimo);
  };
  const pedidos: string[] = [...MODULOS_SIEMPRE];
  for (const pregunta of PREGUNTAS_DEL_ALTA) {
    if (respuestas[pregunta.clave]) pedidos.push(...pregunta.modulos);
  }
  const sinFiscal = pedidos.filter((clave) => clave !== 'fiscal');
  return sinDependientes(conDependencias(sinFiscal.filter(alcanza)).filter(alcanza));
}

/**
 * LO QUE EL FRONT NECESITA PARA HACER LAS PREGUNTAS: las preguntas, los tipos
 * de negocio con lo que dejan marcado, y el nombre, el plan y las dependencias
 * de cada módulo que se nombra, para poder decir antes de crear el negocio qué
 * queda encendido y qué viene en el plan Pyme.
 */
export function preguntasParaElFront() {
  const nombrados = new Set<string>(MODULOS_SIEMPRE);
  for (const pregunta of PREGUNTAS_DEL_ALTA) pregunta.modulos.forEach((clave) => nombrados.add(clave));
  // Y las dependencias, que se encienden solas.
  for (const clave of [...nombrados]) moduloDelCatalogo(clave)?.requiere.forEach((r) => nombrados.add(r));
  const modulos: Record<string, { nombre: string; planMinimo: PlanMinimo; requiere: string[] }> = {};
  for (const clave of nombrados) {
    const modulo = moduloDelCatalogo(clave);
    if (modulo !== null) {
      modulos[clave] = { nombre: modulo.nombre, planMinimo: modulo.planMinimo, requiere: [...modulo.requiere] };
    }
  }
  return {
    preguntas: PREGUNTAS_DEL_ALTA.map((p) => ({
      clave: p.clave,
      texto: p.texto,
      ayuda: p.ayuda ?? null,
      modulos: [...p.modulos],
      soloSi: p.soloSi ?? null,
      opciones: p.opciones ?? null,
      planMinimo: planDeLaPregunta(p),
    })),
    tipos: TIPOS_DE_NEGOCIO.map((codigo) => {
      const tipo = TIPOS_DEL_ALTA[codigo];
      return {
        codigo,
        nombre: tipo.nombre,
        rubro: tipo.rubro,
        marcadas: respuestasMarcadas(codigo),
        noSePregunta: CLAVES_PREGUNTA.filter((clave) => tipo.marcadas[clave] === null),
      };
    }),
    siempre: [...MODULOS_SIEMPRE],
    modulos,
    /**
     * Lo que se dice de los módulos que no se encienden al tiro aunque la
     * respuesta sea Sí. Hoy uno solo: la emisión, que espera el certificado y
     * los folios.
     */
    seEnciendenDespues: {
      fiscal: 'Se enciende cuando cargues tu certificado digital y tus folios, que es lo que sigue.',
    } as Record<string, string>,
  };
}
