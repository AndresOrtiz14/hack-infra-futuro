import { http } from './client'

export interface Cliente {
  id: string
  nombre: string
  rut: string | null
  esConsumidorFinal: boolean
  activo: boolean
  /** Contacto: para llamarlo o mandarle el documento. */
  direccion: string | null
  telefono: string | null
  email: string | null
  /** Datos de la factura. `direccionFiscal` es la que sale impresa, distinta de la de contacto. */
  razonSocial: string
  giro: string | null
  direccionFiscal: string | null
  comuna: string | null
  ciudad: string | null
  notas: string
  /** Hasta cuánto se le fía. `null` = sin tope. */
  topeFiado?: number | null
  /** Donde recibe sus facturas electrónicas. Un servidor anterior no lo manda. */
  correoIntercambio?: string | null
}

export interface Contacto {
  direccion?: string | null
  telefono?: string | null
  email?: string | null
}

export interface RegistrarClienteInput {
  nombre: string
  rut?: string | null
  contacto?: Contacto | null
  notas?: string
  /** Los datos de factura en el mismo paso del alta. Un servidor de antes los ignora. */
  razonSocial?: string
  giro?: string
  direccion?: string
  comuna?: string
  ciudad?: string
}

export interface DatosFiscales {
  rut: string
  razonSocial: string
  giro: string
  direccion: string
  comuna: string
  ciudad: string | null
}

/**
 * Corrección de la ficha. Lo que no viene, no se toca; `null` borra el dato.
 * Es la diferencia entre corregir el giro y borrarle al cliente la razón social
 * y la dirección de la factura.
 */
export interface CorregirClienteInput {
  nombre?: string
  rut?: string | null
  notas?: string
  contacto?: {
    direccion?: string | null
    telefono?: string | null
    email?: string | null
  }
  razonSocial?: string | null
  giro?: string | null
  /** La dirección FISCAL. */
  direccion?: string | null
  comuna?: string | null
  ciudad?: string | null
  /** Donde recibe sus facturas electrónicas. `null` lo borra. */
  correoIntercambio?: string | null
}

export interface ResumenImportacionClientes {
  creados: number
  actualizados: number
  errores: number
  filas: Array<{
    fila: number
    resultado: 'creado' | 'actualizado' | 'error'
    nombre: string
    motivo?: string
  }>
}

/**
 * Una fila para `POST /clientes/importar`, tal cual vino de la planilla. Lo
 * vacío no viaja: es un campo ausente, nunca un texto vacío. El nombre va
 * siempre, porque el servidor lo exige en cada fila.
 */
export interface FilaDeClienteParaImportar {
  nombre: string
  rut?: string
  email?: string
  telefono?: string
  direccion?: string
  razonSocial?: string
  giro?: string
  comuna?: string
  ciudad?: string
}

const RUTA_IMPORTAR_CLIENTES = '/clientes/importar'

export const clientesApi = {
  /** Hasta cuánto se le fía. `null` saca el tope; 0 es "a este no se le fía". */
  /** Pide la clave de un administrador: el tope es lo único que frena una venta a crédito. */
  fijarTopeFiado: (id: string, tope: number | null, clave?: string) =>
    http.patch(`/clientes/${id}/tope-fiado`, { tope, ...(clave ? { clave } : {}) }),
  /** Carga la cartera completa. Una fila mala no voltea el archivo. */
  importar: (filas: FilaDeClienteParaImportar[]) =>
    http.post<ResumenImportacionClientes>(RUTA_IMPORTAR_CLIENTES, { filas }),
  /** La vista previa: la misma respuesta que `importar`, sin escribir nada. */
  simularImportacion: (filas: FilaDeClienteParaImportar[]) =>
    http.post<ResumenImportacionClientes>(`${RUTA_IMPORTAR_CLIENTES}?simular=true`, { filas }),
  listar: (soloActivos = false) =>
    http.get<Cliente[]>(`/clientes${soloActivos ? '?activos=true' : ''}`),
  crear: (input: RegistrarClienteInput) => http.post<{ id: string }>('/clientes', input),
  sembrarConsumidorFinal: () =>
    http.post<{ id: string; creado: boolean }>('/clientes/consumidor-final'),
  /**
   * La corrección completa, en una sola llamada. Los endpoints por campo de
   * abajo siguen para usos puntuales; el formulario usa este porque llamarlos
   * en paralelo hacía que el último pisara lo que escribieron los otros.
   */
  corregir: (id: string, cambios: CorregirClienteInput) => http.patch(`/clientes/${id}`, cambios),
  renombrar: (id: string, nuevoNombre: string) =>
    http.patch(`/clientes/${id}/nombre`, { nuevoNombre }),
  asignarRut: (id: string, rut: string | null) => http.patch(`/clientes/${id}/rut`, { rut }),
  editarContacto: (id: string, contacto: Contacto | null) =>
    http.patch(`/clientes/${id}/contacto`, { contacto }),
  /** Null si el cliente aún no tiene los datos de factura completos (el GET da 409). */
  datosFiscales: async (id: string): Promise<DatosFiscales | null> => {
    try {
      return await http.get<DatosFiscales>(`/clientes/${id}/datos-fiscales`)
    } catch {
      return null
    }
  },
  actualizarDatosFiscales: (id: string, datos: Partial<Omit<DatosFiscales, 'rut'>>) =>
    http.patch(`/clientes/${id}/datos-fiscales`, datos),
  desactivar: (id: string) => http.del(`/clientes/${id}`),
  reactivar: (id: string) => http.post(`/clientes/${id}/reactivar`),
}
