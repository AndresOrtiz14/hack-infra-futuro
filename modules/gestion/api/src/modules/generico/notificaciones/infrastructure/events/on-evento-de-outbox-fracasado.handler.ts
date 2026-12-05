import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';

interface EventoDeOutboxFracasadoDTO extends DomainEvent {
  eventoOriginal: string;
  motivo: string;
  intentos: number;
  /** El `code` del error de negocio; no viene en los avisos de antes ni cuando el proceso se cayó. */
  codigo?: string | null;
}

/**
 * Escucha `outbox.evento-fracasado` (el buzón se rindió con una fila: agotó el
 * tope de intentos o el handler declaró el error definitivo) y lo convierte en
 * campana. Es el cierre del incidente del 23-08: 15 cobros reintentando en
 * silencio contra una cuenta apagada. El fracaso existía, pero solo en una
 * columna que nadie abre.
 *
 * Tipo `sistema` a propósito: el dueño no tiene que saber qué es un outbox;
 * el título dice qué quedó sin terminar y el mensaje qué hacer (ver
 * `avisoDeTareaFracasada`). El motivo técnico no va en la campana: sigue en la
 * fila del buzón, que es donde lo busca el programador.
 * La referencia es la FILA del buzón MÁS el número de intento: el índice
 * único de avisos deduplica por día, así que sin el intento en la referencia
 * el re-fracaso de una fila reencolada el mismo día se comía la campana que
 * este handler promete. Con el intento adentro, cada rendición suena.
 */
@Injectable()
export class OnEventoDeOutboxFracasadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnEventoDeOutboxFracasadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('outbox.evento-fracasado', (evento) =>
      this.manejar(evento as EventoDeOutboxFracasadoDTO),
    );
  }

  private async manejar(evento: EventoDeOutboxFracasadoDTO): Promise<void> {
    const referenciaId = `${evento.aggregateId}:intento-${evento.intentos}`;
    const yaExiste = await this.notificaciones.existeReciente(
      'sistema',
      referenciaId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(
        `Aviso de fracaso ya emitido recientemente (fila ${evento.aggregateId}); se omite duplicado.`,
      );
      return;
    }
    const { titulo, mensaje } = avisoDeTareaFracasada(
      evento.motivo,
      evento.intentos,
      evento.codigo ?? null,
      evento.eventoOriginal,
    );
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'sistema',
      titulo,
      mensaje,
      referenciaId,
    });
  }
}

/** El nombre del papel por su código del SII, en singular y con mayúscula: abre el título. */
const PAPEL_POR_CODIGO: Record<string, string> = {
  '33': 'Una factura',
  '34': 'Una factura exenta',
  '39': 'Una boleta',
  '41': 'Una boleta exenta',
  '52': 'Una guía de despacho',
  '56': 'Una nota de débito',
  '61': 'Una nota de crédito',
};

/** Las notas no dicen su DTE en el motivo, pero sí en el evento que no salió. */
const PAPEL_POR_EVENTO: Record<string, string> = {
  'nota-credito.emitida': 'Una nota de crédito',
  'nota-debito.emitida': 'Una nota de débito',
};

function papelDelMotivo(motivo: string, eventoOriginal?: string): string {
  const codigo = /DTE\s*(\d{2})/i.exec(motivo)?.[1];
  return (
    (codigo && PAPEL_POR_CODIGO[codigo]) ||
    (eventoOriginal !== undefined && PAPEL_POR_EVENTO[eventoOriginal]) ||
    'Un documento'
  );
}

const CORREO_DE_SOPORTE = 'contacto@higestio.com';

/** Los códigos de "no quedan folios con qué emitir": se arregla cargando folios. */
const SIN_FOLIOS = new Set(['SIN_CAF_VIGENTE', 'CAF_AGOTADO', 'CAF_VENCIDO', 'FALTAN_FOLIOS_PARA_EMITIR']);

/** Los códigos del certificado digital que falta, venció o no se puede leer. */
const SIN_CERTIFICADO = new Set(['CERTIFICADO_VENCIDO', 'CERTIFICADO_NO_DISPONIBLE', 'CERTIFICADO_NO_LEGIBLE']);

type Aviso = { titulo: string; mensaje: string };

function sinFolios(papel: string): Aviso {
  return {
    titulo: `${papel} no salió al SII: se acabaron los folios`,
    mensaje:
      // DECÍA "PARA QUE LAS PRÓXIMAS VENTAS SALGAN", y el comerciante leía que
      // esta se había perdido. No: se emite desde Mis ventas apenas hay folios.
      'La venta quedó guardada y cobrada, pero sin su documento electrónico. ' +
      'Carga folios nuevos y después emítela en Mis ventas con "Emitir la boleta ahora": ' +
      'no se pierde. Las ventas que vengan saldrán solas con su documento.',
  };
}

function sinCertificado(papel: string): Aviso {
  return {
    titulo: `${papel} no salió al SII: revisa el certificado digital`,
    mensaje:
      'La venta quedó guardada y cobrada, pero sin su documento electrónico: ' +
      'el certificado digital no está subido o venció. Súbelo de nuevo.',
  };
}

/**
 * QUÉ HACER, POR EL CÓDIGO DEL ERROR (R1.6 del repaso fiscal, 02-12-2026).
 * `null` si el código no es de los que el aviso sabe explicar.
 */
function avisoPorCodigo(codigo: string, papel: string): Aviso | null {
  if (SIN_FOLIOS.has(codigo)) return sinFolios(papel);
  if (SIN_CERTIFICADO.has(codigo)) return sinCertificado(papel);
  switch (codigo) {
    // La nota corrige un documento que el SII todavía no acepta: sin su folio
    // aceptado no hay a qué referirla. Antes decía "se acabaron los folios".
    case 'REFERENCIA_DTE_NO_RESUELTA':
      return {
        titulo: `${papel} no salió al SII: el documento que corrige no está aceptado`,
        mensaje:
          'La nota quedó guardada, pero no puede salir hasta que el SII acepte el documento que corrige, ' +
          'y dejamos de esperarlo. Revisa ese documento en Mis ventas: cuando el SII lo acepte, ' +
          `escríbenos a ${CORREO_DE_SOPORTE} y emitimos la nota contigo.`,
      };
    // El folio con que la caja imprimió la boleta no se puede usar. Antes
    // decía "se acabaron los folios", y cargar folios no lo arregla. Solo la
    // boleta lleva folio de la caja.
    case 'FOLIO_DE_LA_CAJA_NO_VALE':
      return {
        titulo: 'Una boleta de la caja no salió al SII: su folio no se puede usar',
        mensaje:
          'La venta quedó guardada y cobrada, pero el folio con que la caja imprimió la boleta no es de esa caja ' +
          `o ya lo usó otra venta. Escríbenos a ${CORREO_DE_SOPORTE} con la hora de la venta y lo revisamos contigo.`,
      };
    // Hoy, en el camino de la emisión, solo la factura con más de 4
    // actividades económicas (F3.2 del ciclo fiscal). Antes decía "Algo no se
    // terminó de guardar".
    case 'DATOS_EMISOR_INVALIDOS':
      return {
        titulo: `${papel} no salió al SII: revisa los datos de tu negocio`,
        mensaje:
          'La venta quedó guardada y cobrada, pero sin su documento electrónico: el SII acepta hasta 4 ' +
          'actividades económicas. Elige las principales de tu negocio en Configuración, pestaña SII, ' +
          'y después emítela en Mis ventas: no se pierde.',
      };
    case 'EMISOR_NO_CONFIGURADO':
      return {
        titulo: `${papel} no salió al SII: faltan los datos de tu negocio`,
        mensaje:
          'La venta quedó guardada y cobrada, pero sin su documento electrónico. Completa el RUT, la razón ' +
          'social, el giro y la dirección en Configuración, pestaña SII, y después emítela en Mis ventas.',
      };
    default:
      return null;
  }
}

/**
 * LA TAREA QUE FALLÓ, EN PALABRAS DEL NEGOCIO.
 *
 * Antes la campana decía `El sistema intentó completar "comprobante.emitido"
 * 10 veces y no pudo: No hay un CAF vigente para el tipo de DTE 39 Revisa la
 * causa y reinténtalo desde la bandeja de tareas fracasadas.` En la auditoría
 * del 16-10 fue de lo peor del sistema: tres palabras que el comerciante no
 * conoce (CAF, DTE, comprobante.emitido) y una bandeja que no está en su menú.
 *
 * Es la misma traducción que hace el front (`src/lib/aviso-en-palabras.ts`)
 * con los avisos viejos ya guardados. Los títulos de folios y de certificado
 * los reconoce el front por su final ("no salió al SII: se acabaron los
 * folios", "no salió al SII: revisa el certificado digital") para ponerles el
 * botón de a dónde ir: si se cambian acá, hay que cambiarlos allá.
 */
export function avisoDeTareaFracasada(
  motivo: string,
  intentos: number,
  /**
   * El `code` del error (R1.6, 02-12-2026). Si viene, MANDA: el texto del
   * motivo ya no se mira. Solo sin código (el proceso se cayó sin anotar el
   * error, o un error que no es de negocio) se adivina por el texto, como antes.
   */
  codigo: string | null = null,
  eventoOriginal?: string,
): Aviso {
  const papel = papelDelMotivo(motivo, eventoOriginal);
  const generico: Aviso = {
    titulo: 'Algo no se terminó de guardar',
    mensaje:
      `El sistema lo intentó ${intentos} ${intentos === 1 ? 'vez' : 'veces'} y no pudo. ` +
      `Si vuelve a pasar, escríbenos a ${CORREO_DE_SOPORTE} y lo revisamos contigo.`,
  };
  if (codigo !== null) return avisoPorCodigo(codigo, papel) ?? generico;
  if (/\bCAF\b|folio/i.test(motivo)) return sinFolios(papel);
  if (/certificado/i.test(motivo)) return sinCertificado(papel);
  return generico;
}
