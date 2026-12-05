import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './public.decorator';
import { SALUD_POR_MINUTO, TopePorIp } from './tope-por-ip';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { SaludFiscal, SaludFiscalQuery } from './salud-fiscal.query';

/**
 * ESTOY VIVO.
 *
 * Lo consulta la plataforma donde corre el servicio (Railway) para saber si el
 * despliegue nuevo levantó bien. Mientras esto no responda, la plataforma NO le
 * manda tráfico y deja andando la versión anterior: es lo que evita que un
 * despliegue roto saque el sistema de servicio.
 *
 * A propósito NO consulta la base de datos. Las migraciones corren antes de
 * levantar y pueden tardar; si el chequeo dependiera de la base, un despliegue
 * lento se vería como uno fallado. Que la base responda es otro problema, y se
 * nota en el primer pedido real.
 *
 * Queda FUERA del prefijo `/api` (ver `main.ts`) porque no es parte de la API
 * del producto: es infraestructura.
 */
@ApiExcludeController()
@Controller('salud')
export class SaludController {
  constructor(private readonly saludFiscal: SaludFiscalQuery) {}

  @Get()
  @Public()
  @TopePorIp(SALUD_POR_MINUTO)
  estado(): { ok: boolean; desde: string } {
    return { ok: true, desde: new Date().toISOString() };
  }

  /**
   * SI EL CIRCUITO FISCAL DE ESTE NEGOCIO ESTÁ SANO.
   *
   * Contesta con números las preguntas que antes había que responder entrando a
   * la base a mano: cuántos documentos llevan más de una hora timbrados sin
   * salir, cuántos sobres esperan veredicto hace más de dos días, si el outbox
   * se está acumulando y si corrió el reporte diario de anoche.
   *
   * NO es `@Public()` como el healthcheck de arriba: son datos del negocio.
   * Va con `AdminGuard` y sobre el tenant de la sesión.
   */
  @Get('fiscal')
  // Lo gatea el AdminGuard de abajo, no un módulo: mirar si el circuito está
  // sano es del dueño, no una pantalla que se contrate aparte. Hay que decirlo
  // en voz alta porque `ModuloGuard` deniega por defecto, y sin esto la ruta
  // respondería 403 a todo el mundo, admin incluido.
  @ModuloLibre()
  @UseGuards(AdminGuard)
  fiscal(): Promise<SaludFiscal> {
    return this.saludFiscal.consultar();
  }
}
