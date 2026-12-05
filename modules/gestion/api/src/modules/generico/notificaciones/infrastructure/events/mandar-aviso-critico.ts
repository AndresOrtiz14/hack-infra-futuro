import { Logger } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { AvisoCritico, correoDeAvisoCritico } from '../../application/aviso-critico-por-correo';

/**
 * Manda el aviso crítico al correo del dueño, si el negocio tiene uno. Se llama
 * SOLO cuando la notificación se creó en esta entrega (no en la repetida del
 * buzón), y un fallo queda en el log: el aviso sigue en la campana y no se
 * reintenta, para no mandarle el mismo correo dos veces.
 */
export async function mandarAvisoCritico(
  logger: Logger,
  dueno: DuenoDelNegocioPort | undefined,
  correo: CorreoPort | undefined,
  aviso: AvisoCritico,
): Promise<void> {
  if (dueno === undefined || correo === undefined) return;
  try {
    const destino = await dueno.buscar();
    if (destino === null) {
      logger.warn(`El negocio ${TenantContext.currentTenantId()} no tiene correo: "${aviso.titulo}" quedó solo en la campana.`);
      return;
    }
    await correo.enviar(correoDeAvisoCritico(destino, aviso));
  } catch (error) {
    logger.error(
      `No se pudo mandar por correo "${aviso.titulo}" del negocio ${TenantContext.currentTenantId()}: ${
        error instanceof Error ? error.message : 'error desconocido'
      }`,
    );
  }
}
