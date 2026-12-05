import { Controller, Post, Body, Param, NotFoundException, BadRequestException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsultarVeredictosPendientesUseCase } from '../../application/dte/consultar-veredictos-pendientes.use-case';
import { EnviarSobresPendientesUseCase } from '../../application/dte/enviar-sobres-pendientes.use-case';
import { EvaluarVencimientosUseCase } from '../../application/caf/evaluar-vencimientos.use-case';
import { ReconsultarSobreUseCase } from '../../application/dte/reconsultar-sobre.use-case';
import { ResolverSobreEnDudaUseCase } from '../../application/dte/resolver-sobre-en-duda.use-case';
import { NumeroDeSeguimientoRequeridoException } from '../../fiscal.exceptions';
import { ReemitirDteUseCase } from '../../application/dte/reemitir-dte.use-case';
import { ResponderIntercambioService } from '../intercambio/responder-intercambio.service';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';

@ApiTags('fiscal-procesos')
@RequiereModulo('fiscal')
@Controller('fiscal/procesos')
export class FiscalProcesosController {
  constructor(
    private readonly consultarVeredictos: ConsultarVeredictosPendientesUseCase,
    private readonly enviarSobres: EnviarSobresPendientesUseCase,
    private readonly evaluarVencimientos: EvaluarVencimientosUseCase,
    private readonly reconsultarSobre: ReconsultarSobreUseCase,
    private readonly resolverSobreEnDuda: ResolverSobreEnDudaUseCase,
    private readonly reemitirDte: ReemitirDteUseCase,
    private readonly responderIntercambio: ResponderIntercambioService,
  ) {}

  /**
   * Saltar folio y reemitir (6.3): folio nuevo para un documento rechazado,
   * folio viejo al registro de anulados del RCOF. Es acción humana a
   * propósito: reenviar sin corregir es quemar otro folio. Uno aceptado, con
   * o sin reparos, responde 409 `DTE_ACEPTADO_NO_SE_REEMITE`: ya vale ante el
   * SII y se corrige con una nota de crédito (F4.9 del 01-12).
   */
  @Post('dte/:id/reemitir')
  // Quema un folio y anula otro ante el SII: solo un administrador (19-10-2026).
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Reemite un DTE rechazado, con folio nuevo (el anterior queda anulado). Uno aceptado, con o sin reparos, da 409' })
  async reemitir(@Param('id') id: string) {
    const resultado = await this.reemitirDte.execute(id);
    if (resultado === null) {
      throw new NotFoundException(`No existe el DTE ${id}`);
    }
    return resultado;
  }

  /**
   * Lee la casilla de intercambio y contesta lo que llegó.
   *
   * Se dispara a mano a propósito, como el resto de los procesos fiscales: lo
   * que hace es mandar correos a nombre del comerciante, y eso no se prende
   * solo hasta que la casilla esté probada de punta a punta.
   */
  @Post('intercambio')
  // Contesta y firma a nombre del negocio: solo un administrador (F5.6, 03-12-2026).
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lee la casilla de intercambio, guarda los DTE recibidos y contesta los acuses (solo administrador)' })
  async intercambio() {
    return this.responderIntercambio.ejecutar();
  }

  @Post('enviar-sobres')
  @ApiOperation({ summary: 'Arma y envía sobres con los DTE timbrados pendientes del tenant (Track G2: batching real)' })
  async sobres() {
    return this.enviarSobres.execute();
  }

  @Post('consultar-veredictos')
  @ApiOperation({ summary: 'Consulta veredictos de los sobres enviados cuya próxima consulta ya venció' })
  async veredictos() {
    const cantidad = await this.consultarVeredictos.execute();
    return { veredictosResueltos: cantidad };
  }

  /**
   * LA SALIDA DEL SOBRE EN DUDA. Un sobre que quedó 'enviando' pudo haber
   * llegado al SII: el sistema no lo reenvía solo y retiene sus documentos.
   * Acá alguien, después de preguntarle al SII, dice qué pasó — `llego: true`
   * con el número de seguimiento, o `llego: false` para que esos folios viajen
   * en un sobre nuevo.
   *
   * Y LA DEL ENVÍO EN REVISIÓN (F5.5): un sobre 'sin_respuesta' con lo que dijo
   * el SII (106, VOF). `llego: true`, sin número (ya tiene el suyo), lo vuelve
   * a consultar; `llego: false` devuelve sus documentos a la cola con su mismo
   * folio. Responde además `documentosALaCola` y `documentosRechazados`. Un
   * 'sin_respuesta' sin glosa responde 409 `TRANSICION_SOBRE_INVALIDA`.
   */
  @Post('sobres/:id/resolver-envio')
  // Desde el 19-10 lo usa el botón "Revisar con el SII" del administrador:
  // decir que llegó o que no cambia qué folios viajan, así que es del dueño y
  // queda en la bitácora.
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'venta.envio-revisado',
    accion: 'fiscal',
    entidad: 'venta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) =>
      body.llego === true
        ? body.trackId
          ? `Revisó con el SII un envío sin respuesta: llegó (seguimiento ${texto(body.trackId)})`
          : 'Revisó con el SII un envío en revisión: llegó, se vuelve a consultar'
        : 'Revisó con el SII un envío sin respuesta: no llegó, sus folios vuelven a salir',
    datos: ({ body }) => ({ llego: body.llego === true, trackId: body.llego === true ? texto(body.trackId) : null }),
  })
  @ApiOperation({ summary: "Resuelve un sobre atascado en 'enviando': llegó al SII (con su track) o no llegó (solo administrador)" })
  async resolverEnvio(
    @Param('id') id: string,
    @Body('llego') llego: boolean,
    @Body('trackId') trackId: string | undefined,
    @Body('motivo') motivo: string | undefined,
  ) {
    let resultado;
    try {
      resultado = await this.resolverSobreEnDuda.resolver(id, llego === true ? { llego: true, trackId } : { llego: false, motivo });
    } catch (error) {
      if (error instanceof NumeroDeSeguimientoRequeridoException) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
    if (resultado === null) {
      throw new NotFoundException(`No existe el sobre ${id}`);
    }
    const { sobre } = resultado;
    return {
      sobreId: sobre.id.toString(),
      estado: sobre.estado,
      trackId: sobre.trackId?.valor ?? null,
      documentosALaCola: resultado.aLaCola,
      documentosRechazados: resultado.rechazados,
    };
  }

  /**
   * "VOLVER A CONSULTAR" (F4.4 del 01-12). Reabre un sobre 'sin_respuesta'
   * (unas 48 consultas sin veredicto del SII) para que el cron de veredictos
   * lo consulte en su próxima vuelta, con el tope de consultas en cero. Los
   * sobres que lo necesitan los lista `GET /fiscal/boletas/envios-sin-respuesta`.
   *
   * Sin cuerpo. Responde `{ sobreId, estado: 'enviado', proximaConsultaEn }`;
   * si ya estaba 'enviado' (doble toque) responde lo mismo sin cambiar nada.
   * 404 si el sobre no existe; 409 `TRANSICION_SOBRE_INVALIDA` si ya tiene
   * veredicto o no salió. Solo un administrador, como el resto de lo que se
   * hace con los envíos al SII.
   */
  @Post('sobres/:id/reconsultar')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: "Reabre un sobre 'sin_respuesta' para que el cron de veredictos lo vuelva a consultar (solo administrador)" })
  async reconsultar(@Param('id') id: string) {
    const sobre = await this.reconsultarSobre.execute(id);
    if (sobre === null) {
      throw new NotFoundException(`No existe el sobre ${id}`);
    }
    return { sobreId: sobre.id.toString(), estado: sobre.estado, proximaConsultaEn: sobre.proximaConsultaEn };
  }

  /**
   * Lo mismo que hace el cron cada día, a mano. CON LA HORA DEL SERVIDOR y
   * solo un administrador (hallazgo F1.8 del ciclo fiscal del 01-12): antes
   * tomaba la fecha que mandara quien llamaba, y una fecha futura marcaba
   * como avisados los vencimientos de verdad (el aviso real ya no salía) y
   * le mandaba al dueño correos de vencimientos que no existían. Un `hoy` en
   * el cuerpo se ignora.
   */
  @Post('evaluar-vencimientos')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Evalúa vencimientos de CAF y certificados, con la fecha de hoy' })
  async vencimientos() {
    await this.evaluarVencimientos.execute(new Date());
    return { completado: true };
  }
}
