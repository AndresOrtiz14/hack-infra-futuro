import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { FiscalNoEstaListoException } from '../../tenancy.exceptions';

/**
 * LA EMISIÓN NO SE ENCIENDE SIN CON QUÉ EMITIR.
 *
 * Encender `fiscal` sin emisor, certificado vigente o folios dejaba cada venta
 * fallando al emitir. Por eso, si el cambio deja `fiscal` encendido y antes no
 * lo estaba, se le pregunta a fiscal qué falta y se rechaza con la lista.
 *
 * SOLO SE VALIDA EL ENCENDIDO, y es a propósito: guardar la lista de módulos
 * con `fiscal` ya encendido no vuelve a preguntar. Un negocio que ya emite
 * (don Claudio, el primero) no puede quedar sin poder tocar sus otros módulos
 * porque se le venció algo: eso lo avisan los vencimientos, no este interruptor.
 *
 * Se llama DESPUÉS de aplicar el cambio al agregado y ANTES de guardar: así
 * mira el resultado real (el plan o una dependencia apagada pueden haberlo
 * dejado apagado) y, si rechaza, no quedó nada escrito.
 */
export async function exigirQueFiscalEsteListo(
  estabaEncendido: boolean,
  configuracion: ConfiguracionTenant,
  tenantId: string,
  preparacion: PreparacionFiscalPort,
): Promise<void> {
  if (estabaEncendido || !configuracion.tieneModulo('fiscal')) {
    return;
  }
  const faltantes = await preparacion.faltantes(tenantId);
  if (faltantes.length > 0) {
    throw new FiscalNoEstaListoException(faltantes);
  }
}
