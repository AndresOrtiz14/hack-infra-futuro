import { Injectable, Logger } from '@nestjs/common';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';

@Injectable()
export class EmisorEnvAdapter implements DatosEmisorPort {
  private readonly logger = new Logger(EmisorEnvAdapter.name);

  async obtenerEmisor(): Promise<EmisorFiscal> {
    const rut = process.env.EMISOR_RUT;
    const razonSocial = process.env.EMISOR_RAZON_SOCIAL;
    const giro = process.env.EMISOR_GIRO;
    const acteco = process.env.EMISOR_ACTECO;
    const direccion = process.env.EMISOR_DIRECCION;
    const comuna = process.env.EMISOR_COMUNA;
    // La fecha y el número de la resolución que autoriza a emitir DTE viajan en
    // la Carátula del sobre; el SII la valida y rechaza el sobre ENTERO si no
    // calza (rechazo tardío y críptico, muy después de emitir). Por eso son
    // obligatorias igual que el resto de los datos del emisor — incluso en
    // certificación hay que setearlas explícitamente (ahí sí se usa '0'/0 por
    // convención, pero el valor debe venir seteado, no quedar por defecto).
    const fechaResolucion = process.env.EMISOR_FECHA_RESOLUCION;
    const numeroResolucionRaw = process.env.EMISOR_NUMERO_RESOLUCION;

    const faltantes: string[] = [];
    if (!rut) faltantes.push('EMISOR_RUT');
    if (!razonSocial) faltantes.push('EMISOR_RAZON_SOCIAL');
    if (!giro) faltantes.push('EMISOR_GIRO');
    if (!acteco) faltantes.push('EMISOR_ACTECO');
    if (!direccion) faltantes.push('EMISOR_DIRECCION');
    if (!comuna) faltantes.push('EMISOR_COMUNA');
    if (!fechaResolucion) faltantes.push('EMISOR_FECHA_RESOLUCION');
    if (!numeroResolucionRaw) faltantes.push('EMISOR_NUMERO_RESOLUCION');

    if (faltantes.length > 0) {
      const mensaje = `Configuración de emisor incompleta: faltan las variables de entorno ${faltantes.join(', ')}`;
      this.logger.error(mensaje);
      throw new Error(mensaje);
    }

    if (fechaResolucion !== '0' && !/^\d{4}-\d{2}-\d{2}$/.test(fechaResolucion as string)) {
      this.logger.error('El formato de EMISOR_FECHA_RESOLUCION debe ser YYYY-MM-DD');
      throw new Error('EMISOR_FECHA_RESOLUCION inválida (debe ser YYYY-MM-DD)');
    }

    const numeroResolucion = parseInt(numeroResolucionRaw as string, 10);
    if (!Number.isInteger(numeroResolucion) || numeroResolucion < 0) {
      this.logger.error('El formato de EMISOR_NUMERO_RESOLUCION debe ser un entero ≥ 0');
      throw new Error('EMISOR_NUMERO_RESOLUCION inválida (debe ser un entero ≥ 0)');
    }

    const actividadEconomica = (acteco as string).split(',').map(a => parseInt(a.trim(), 10));

    // Los `!` de abajo son seguros: cualquier variable ausente ya hizo throw
    // en la validación de `faltantes` más arriba (TS no sigue esa narrowing
    // porque pasa por un array intermedio, no por un `if` directo sobre cada variable).
    return {
      rut: rut!,
      razonSocial: razonSocial!,
      giro: giro!,
      actividadEconomica,
      // Un emisor por variables de entorno es de instalación de un solo local:
      // no hay sucursal que declararle al SII.
      codigoSucursalSii: null,
      direccionOrigen: direccion!,
      comunaOrigen: comuna!,
      fechaResolucion: fechaResolucion!,
      numeroResolucion,
    };
  }
}
