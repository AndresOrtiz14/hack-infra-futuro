import { http } from './client'
import { rutaQueNoExiste } from './error-con-detalle'
import type { CertificadoGuardado } from '../lib/certificado'
import type { CambioDePedidoAutomatico, PedidoAutomatico } from '../lib/pedido-automatico-de-folios'

export type { CertificadoGuardado, CambioDePedidoAutomatico, PedidoAutomatico }

/** Folios disponibles por tipo de documento, agregados sobre todos los CAF. */
export interface ResumenFolios {
  tipoDte: number
  tipoNombre: string
  foliosDisponibles: number
  /** ISO. El CAF que vence primero de ese tipo. */
  vencimientoMasProximo: string | null
}

export interface CertificadoInput {
  /** Con guion y sin puntos, como lo pide el backend. */
  rutContribuyente: string
  serie: string
  /** ISO 8601. */
  notValidAfter: string
}

/** Lo que el sistema leyó del archivo del certificado. */
export interface CertificadoLeido {
  id: string
  rutTitular: string
  nombreTitular: string | null
  serie: string
  validoHasta: string
  autoridad: string | null
  /** Días de vigencia que le quedan. Negativo si ya venció. */
  diasParaVencer: number
  /** La organización que la autoridad puso en el certificado, si puso alguna. */
  organizacion: string | null
  /**
   * `true` cuando el certificado está a nombre del MISMO RUT del negocio, o sea
   * cuando el negocio factura con RUT de persona. En una empresa lo normal es
   * que sea `false`: firma el representante legal, con su propio RUT.
   */
  esElRutDelNegocio: boolean
}

export const fiscalApi = {
  folios: () => http.get<ResumenFolios[]>('/fiscal/folios'),
  /**
   * Le pide folios al SII con el certificado del negocio y deja el CAF cargado.
   *
   * NO SE DESHACE: el SII asigna el rango al confirmar. Si el SII no los
   * entrega, el servidor contesta con el motivo que el SII escribió en su página
   * (un documento que el negocio no tiene autorizado, la verificación de
   * actividades que le falta), y ese es el mensaje que hay que mostrar.
   */
  pedirFolios: (tipoDte: number, cantidad: number) =>
    http.post<{ id: string }>('/fiscal/cafs', { tipoDte, cantidad }),
  /**
   * Carga un XML de CAF descargado del SII para un tipo de documento.
   *
   * Los folios de otro RUT el servidor los rechaza (`CAF_DE_OTRO_RUT`). Uno
   * anterior los guardaba igual y contestaba `rutNoCoincide: true`.
   */
  cargarCaf: (xml: string, tipoDte: number) =>
    http.post<{ success: boolean; rutNoCoincide?: boolean; rutEmisor?: string | null }>('/fiscal/cafs/cargar', {
      xml,
      tipoDte,
    }),
  /**
   * Registra SOLO los metadatos del certificado (RUT, serie, vencimiento).
   * El archivo .pfx no pasa por acá, así que esto NO habilita a firmar: para
   * emitir hay que subir el archivo con `leerCertificado`.
   */
  registrarCertificado: (input: CertificadoInput) =>
    http.post<{ id: string }>('/fiscal/certificados', input),
  /**
   * Sube el archivo del certificado y saca de adentro el RUT, la serie y la
   * vigencia.
   *
   * El archivo y su contraseña QUEDAN GUARDADOS, cifrados y por negocio: el SII
   * pide la firma del comerciante en cada documento, y SimpleAPI no la almacena
   * por nosotros. La llave que los abre no está en la base de datos.
   */
  leerCertificado: (pfxBase64: string, password: string, reemplazarAunqueVenzaAntes = false) =>
    http.post<CertificadoLeido>('/fiscal/certificados/leer', {
      pfxBase64,
      password,
      // Solo cuando el comerciante lo confirmó: un servidor anterior no lo conoce.
      ...(reemplazarAunqueVenzaAntes ? { reemplazarAunqueVenzaAntes: true } : {}),
    }),
  /**
   * El certificado que este negocio YA tiene cargado.
   *
   * Sin esto la pantalla solo sabía subir, nunca preguntar, así que arrancaba
   * vacía aunque el certificado estuviera guardado y funcionando. El dueño
   * concluía que no había quedado y lo subía de nuevo.
   *
   * No trae el archivo ni su contraseña: solo lo justo para reconocerlo y saber
   * hasta cuándo sirve. Puede venir `undefined` y no `null` cuando no hay
   * ninguno, porque un cuerpo vacío no se parsea como JSON.
   */
  certificado: () => http.get<CertificadoGuardado | null>('/fiscal/certificados'),
  /**
   * El pedido automático de folios de cada documento: si está encendido,
   * cuántos pide, cada cuánto revisa y cómo le fue la última vez.
   *
   * `null` cuando el servidor todavía no tiene la ruta (un 404 sin código):
   * la pantalla puede salir antes que el backend, y ahí la sección no se
   * muestra en vez de mostrar un error.
   */
  pedidoAutomatico: () =>
    http
      .get<{ pedidos: PedidoAutomatico[] }>('/fiscal/folios/pedido-automatico')
      .then((r) => r?.pedidos ?? [])
      .catch((e: unknown) => {
        if (rutaQueNoExiste(e)) return null
        throw e
      }),
  /**
   * Enciende, apaga o cambia el pedido automático de un documento. Volver a
   * guardar uno detenido lo destraba. Solo administradores.
   */
  guardarPedidoAutomatico: (tipoDte: number, cambio: CambioDePedidoAutomatico) =>
    http.put<PedidoAutomatico>(`/fiscal/folios/pedido-automatico/${tipoDte}`, cambio),
}

/** Los tipos de DTE que usa el plan Inicial, para el selector al cargar un CAF. */
export const TIPOS_DTE: { codigo: number; nombre: string }[] = [
  { codigo: 39, nombre: 'Boleta electrónica' },
  { codigo: 41, nombre: 'Boleta exenta' },
  { codigo: 33, nombre: 'Factura electrónica' },
  { codigo: 34, nombre: 'Factura exenta' },
  { codigo: 52, nombre: 'Guía de despacho' },
  { codigo: 61, nombre: 'Nota de crédito' },
  { codigo: 56, nombre: 'Nota de débito' },
]
