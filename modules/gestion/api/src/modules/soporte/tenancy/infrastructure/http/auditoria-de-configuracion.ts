import { moduloDelCatalogo } from '@shared/domain/catalogo-modulos';
import type {
  ContextoDeAuditoria,
  OpcionesDeAuditar,
} from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';

/**
 * LO QUE SE CAMBIA EN CONFIGURACIÓN QUEDA EN LA BITÁCORA (19-10-2026). Cambiar
 * el RUT o apagar un módulo cambia lo que el negocio emite o vende, y no
 * quedaba rastro de quién lo hizo. Vive aparte del controller para que cada
 * endpoint lleve una línea.
 */

const DATOS_DEL_NEGOCIO: Record<string, string> = {
  nombreFantasia: 'nombre de fantasía',
  direccion: 'dirección',
  telefono: 'teléfono',
  mensajePie: 'pie del ticket',
  rut: 'RUT',
  tipoContribuyente: 'tipo de contribuyente',
  razonSocial: 'razón social',
  giro: 'giro',
  email: 'correo',
  logo: 'logo',
};

function camposDelNegocio({ body }: ContextoDeAuditoria): string[] {
  return Object.keys(body)
    .filter((k) => k in DATOS_DEL_NEGOCIO)
    .map((k) => DATOS_DEL_NEGOCIO[k]);
}

const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null);

export const AUDITAR_DATOS_DEL_NEGOCIO: OpcionesDeAuditar = {
  que: 'config.negocio',
  accion: 'editar',
  entidad: 'configuracion',
  detalle: (c) => {
    const campos = camposDelNegocio(c);
    return campos.length > 0 ? `Cambió los datos del negocio: ${campos.join(', ')}` : 'Guardó los datos del negocio';
  },
  // Lo que identifica al negocio ante el SII sí se guarda: es lo que se quiere
  // poder revisar después. El logo no (es una imagen entera).
  datos: (c) => ({
    campos: camposDelNegocio(c),
    ...(c.body.rut !== undefined ? { rut: texto(c.body.rut) } : {}),
    ...(c.body.razonSocial !== undefined ? { razonSocial: texto(c.body.razonSocial) } : {}),
    ...(c.body.email !== undefined ? { email: texto(c.body.email) } : {}),
  }),
};

function nombresDeModulos(claves: unknown): string {
  const lista = Array.isArray(claves) ? claves.filter((c): c is string => typeof c === 'string') : [];
  return lista.map((c) => moduloDelCatalogo(c)?.nombre ?? c).join(', ');
}

export const AUDITAR_MODULOS_DEFINIDOS: OpcionesDeAuditar = {
  que: 'config.modulos',
  accion: 'editar',
  entidad: 'configuracion',
  detalle: ({ body }) => `Dejó encendidos estos módulos: ${nombresDeModulos(body.claves) || 'ninguno'}`,
  datos: ({ body }) => ({ claves: Array.isArray(body.claves) ? body.claves : [] }),
};

const INTERRUPTORES: Record<string, string> = {
  stockActivo: 'control de stock',
  usaRemitos: 'guías de despacho',
  usaProduccion: 'producción',
  emiteConSii: 'emisión con el SII',
};

export const AUDITAR_MODULOS_CAMBIADOS: OpcionesDeAuditar = {
  que: 'config.modulos',
  accion: 'editar',
  entidad: 'configuracion',
  detalle: ({ body }) => {
    const partes = Object.entries(body)
      .filter(([k, v]) => k in INTERRUPTORES && typeof v === 'boolean')
      .map(([k, v]) => `${v ? 'encendió' : 'apagó'} ${INTERRUPTORES[k]}`);
    return partes.length > 0 ? `En los módulos: ${partes.join(', ')}` : 'Guardó los módulos sin cambios';
  },
  datos: ({ body }) => ({ ...body }),
};

