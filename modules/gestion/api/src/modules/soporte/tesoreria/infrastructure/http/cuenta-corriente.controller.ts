import { Body, Controller, Get, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';
import { ClaveIncorrectaException } from '../../tesoreria.exceptions';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ConsultarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/consultar-cuenta-corriente.use-case';
import { ListarDeudoresUseCase } from '../../application/cuenta-corriente/listar-deudores.use-case';
import { AbonarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/abonar-cuenta-corriente.use-case';
import {
  AbonarCuentaCorrienteDto,
  CargoManualDto,
  AnularPagoDeFiadoDto,
  CobrarLaLibretaDto,
} from './dto/abonar-cuenta-corriente.dto';
import { AnularPagoDeFiadoUseCase } from '../../application/cuenta-corriente/anular-pago-de-fiado.use-case';
import { CobrarLaLibretaUseCase } from '../../application/cuenta-corriente/cobrar-la-libreta.use-case';
import { CargarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';

import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { TopeSoloEnLaRebajaGuard, esRebajaDeFiado, pagoDeFiadoPideClave } from './tope-solo-en-la-rebaja.guard';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/** Mismo tope que las otras claves de supervisor de tesorería (`cuenta.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/** El pago que NO mete plata a ninguna caja: baja la deuda sin que entre nada. */
const esRebaja = esRebajaDeFiado;

/**
 * Endpoints de las cuentas corrientes de clientes (Cuentas por Cobrar) del
 * tenant activo (lo resuelve el AuthContextMiddleware).
 *
 * Hallazgo de auditoría ("cuenta corriente de clientes sin endpoint de
 * consulta"): `CrearCuentaCorrienteClienteUseCase`, `CargarCuentaCorrienteUseCase`,
 * `AbonarCuentaCorrienteUseCase` y `ConsultarCuentaCorrienteUseCase` ya
 * estaban en `tesoreria.module.ts`, pero ningún controller los exponía — los
 * dos primeros los siguen usando SOLO los event handlers (`cliente.creado`,
 * `comprobante.emitido`, etc.), no hace falta exponerlos por HTTP; acá se
 * expone la consulta (para saber cuánto debe un cliente) y el abono manual
 * (origen `'ajuste'`, para correcciones que no vienen de un evento).
 */
@ApiTags('tesoreria')
// Solo Fiado (#79, 29-11-2026). Con `tesoreria` al lado, el permiso de Caja
// abría la libreta entera (rebajar, anular pagos, cargar deudas) a quien no
// tenía Fiado, y apagar Fiado en el negocio no cerraba nada mientras Caja
// siguiera encendida. Quien cobra la libreta tiene Fiado: sigue cobrando.
@RequiereModulo('cuenta_corriente')
@Controller('cuentas-corrientes')
export class CuentaCorrienteController {
  constructor(
    private readonly consultar: ConsultarCuentaCorrienteUseCase,
    private readonly listarDeudores: ListarDeudoresUseCase,
    private readonly abonar: AbonarCuentaCorrienteUseCase,
    private readonly cobrarLibreta: CobrarLaLibretaUseCase,
    private readonly cargar: CargarCuentaCorrienteUseCase,
    private readonly clientes: ClienteRepository,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly anularPago: AnularPagoDeFiadoUseCase,
  ) {}

  /**
   * BAJAR O SUBIR UNA DEUDA SIN PLATA DE POR MEDIO PIDE LA CLAVE DE UN ADMIN.
   * Perdonar deuda ("la plata no entra a la caja") o anotar una deuda de antes
   * eran un toque para cualquiera con Fiado: el cajero podía borrarle la cuenta
   * a un vecino, o cargarle una inventada, sin dejar rastro. El cliente se busca
   * primero, para que un id inventado no sirva para adivinar claves.
   */
  private async exigirClaveDeAdmin(clienteId: string, clave: string | undefined): Promise<void> {
    if ((await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId))) === null) {
      throw new NotFoundException('No encontramos ese cliente.');
    }
    if (!clave || !(await this.identidad.confirmar(clave))) {
      throw new ClaveIncorrectaException();
    }
  }

  /** La cuenta del cliente, con su nombre para la bitácora. */
  private async cuentaConNombre(clienteId: string) {
    const cuenta = await this.consultar.execute({ clienteId });
    if (cuenta == null) {
      throw new NotFoundException('Este cliente todavía no tiene fiado anotado.');
    }
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    return { ...cuenta, nombreCliente: cliente?.nombre ?? null };
  }

  /**
   * Quién debe y cuánto. Va ANTES de `:clienteId` a propósito: Nest resuelve
   * por orden y `/cuentas-corrientes/deudores` entraría por la ruta con
   * parámetro, buscando un cliente llamado "deudores".
   */
  @Get('deudores')
  @ApiOperation({ summary: 'Clientes con saldo distinto de cero y el total por cobrar' })
  listarLosQueDeben() {
    // Parado en un local, los que se fiaron ahí (24-10-2026).
    return this.listarDeudores.execute({ sucursalId: SucursalContext.filtro() }, new Date());
  }

  @Get(':clienteId')
  @ApiOperation({ summary: 'Consulta la cuenta corriente de un cliente: saldo deudor y kardex de movimientos' })
  async consultarCuentaCorriente(@Param('clienteId') clienteId: string) {
    const cuenta = await this.consultar.execute({ clienteId }, new Date());
    if (cuenta == null) {
      throw new NotFoundException('Este cliente todavía no tiene fiado anotado.');
    }
    return cuenta;
  }

  /**
   * COBRAR LA LIBRETA: baja la deuda Y mete la plata a la caja, de una.
   *
   * Antes esto eran dos actos y la pantalla se lo confesaba al comerciante:
   * "esto no entra a la caja, anótalo también en Caja". El que se olvidaba de
   * la segunda mitad cerraba con plata de más y dejaba de creerle al arqueo.
   */
  @PermitidoParaVender()
  @Post(':clienteId/pagos')
  // Lo que pide la clave de un administrador (la rebaja, la transferencia, la
  // cuenta elegida a mano) lleva el mismo tope por IP que las otras claves de
  // supervisor. El pago en efectivo o con tarjeta no cuenta.
  @UseGuards(TopeSoloEnLaRebajaGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Cobra la libreta: baja la deuda del cliente y la plata entra a la cuenta del medio. Pide la clave de un admin si no entra plata (rebaja), si es por transferencia o cheque, o si la cuenta viene elegida a mano',
  })
  // Va a la bitácora lo que pidió la clave. El efectivo y la tarjeta no: ya
  // quedan en la caja y en el depósito de la máquina, donde se cotejan.
  @Auditar({
    que: ({ body }) => (esRebaja(body) ? 'fiado.rebaja' : 'fiado.pago-con-clave'),
    accion: 'otro',
    entidad: 'cliente',
    objetoId: ({ params }) => params.clienteId,
    si: ({ body }) => pagoDeFiadoPideClave(body),
    detalle: ({ body, respuesta }) => {
      const quien = texto(campo(respuesta, 'nombreCliente')) || 'un cliente';
      if (esRebaja(body)) {
        return `Rebajó ${pesos(body.monto)} de la deuda de ${quien} sin que entrara plata a la caja (clave de administrador)`;
      }
      const como = texto(body.cuentaId) ? 'a una cuenta elegida a mano' : `por ${texto(body.medioPago) || 'un medio sin nombre'}`;
      return `Anotó un pago de fiado de ${pesos(body.monto)} de ${quien} ${como} (clave de administrador)`;
    },
    datos: ({ body }) =>
      esRebaja(body)
        ? { monto: body.monto }
        : { monto: body.monto, medioPago: texto(body.medioPago) || null, cuentaId: texto(body.cuentaId) || null },
    claveUnica: ({ params, body }) =>
      body.claveIdempotencia
        ? `${esRebaja(body) ? 'fiado.rebaja' : 'fiado.pago-con-clave'}:${params.clienteId}:${texto(body.claveIdempotencia)}`
        : null,
  })
  async cobrarLaLibreta(@Param('clienteId') clienteId: string, @Body() dto: CobrarLaLibretaDto) {
    if (pagoDeFiadoPideClave(dto as unknown as Record<string, unknown>)) {
      await this.exigirClaveDeAdmin(clienteId, dto.clave);
    }
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    await this.cobrarLibreta.execute({
      clienteId,
      monto: dto.monto,
      cuentaId: dto.cuentaId ?? null,
      medioPago: dto.medioPago,
      nombreCliente: cliente?.nombre ?? null,
      // La clave del intento la pone la pantalla: el doble toque con la misma
      // clave es EL MISMO pago, no dos.
      claveIdempotencia: dto.claveIdempotencia,
      aceptaSaldoAFavor: dto.aceptaSaldoAFavor,
    });
    return this.cuentaConNombre(clienteId);
  }

  /**
   * ANULAR UN PAGO MAL ANOTADO (03-11-2026): la deuda vuelve y, si el pago
   * entró a una caja, la plata sale de esa caja, en un paso. Pide la clave de
   * un administrador, igual que rebajar: sin ella, el cajero podría devolverle
   * la deuda a un vecino que sí pagó.
   */
  @Post(':clienteId/pagos/anulacion')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula un pago de fiado: vuelve la deuda y saca la plata de la caja donde entró. Pide la clave de un admin' })
  @Auditar({
    que: 'fiado.pago-anulado',
    accion: 'anular',
    entidad: 'cliente',
    objetoId: ({ params }) => params.clienteId,
    detalle: ({ respuesta }) =>
      `Anuló un pago de fiado de ${texto(campo(respuesta, 'nombreCliente')) || 'un cliente'} (clave de administrador)`,
    datos: ({ body }) => ({ referenciaId: body.referenciaId }),
    claveUnica: ({ params, body }) => `fiado.pago-anulado:${params.clienteId}:${texto(body.referenciaId)}`,
  })
  async anularUnPago(@Param('clienteId') clienteId: string, @Body() dto: AnularPagoDeFiadoDto) {
    await this.exigirClaveDeAdmin(clienteId, dto.clave);
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    await this.anularPago.execute({ clienteId, referenciaId: dto.referenciaId, nombreCliente: cliente?.nombre ?? null });
    return this.cuentaConNombre(clienteId);
  }

  /**
   * La deuda que ya venía del cuaderno.
   *
   * Sin esto, estrenar el sistema obligaba a elegir entre dos mentiras: perder
   * lo que el barrio ya debe, o inventar ventas que nunca pasaron por el
   * mostrador —que además ensuciarían los reportes y el libro del SII—.
   */
  @Post(':clienteId/cargos')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Carga una deuda anterior al sistema (la del cuaderno). Pide la clave de un admin' })
  @Auditar({
    que: 'fiado.deuda-anterior',
    accion: 'otro',
    entidad: 'cliente',
    objetoId: ({ params }) => params.clienteId,
    detalle: ({ body, respuesta }) =>
      `Anotó ${pesos(body.monto)} de deuda de antes a ${texto(campo(respuesta, 'nombreCliente')) || 'un cliente'} (clave de administrador)`,
    datos: ({ body }) => ({ monto: body.monto }),
    claveUnica: ({ params, body }) =>
      body.claveIdempotencia ? `fiado.deuda-anterior:${params.clienteId}:${texto(body.claveIdempotencia)}` : null,
  })
  async cargarDeudaVieja(@Param('clienteId') clienteId: string, @Body() dto: CargoManualDto) {
    await this.exigirClaveDeAdmin(clienteId, dto.clave);
    await this.cargar.execute({
      clienteId,
      monto: dto.monto,
      origen: 'ajuste',
      // La clave del intento manda: repetirla no carga la deuda dos veces
      // (mismo patrón que el abono manual de abajo). Sin clave se genera una,
      // que protege del reintento del outbox pero no del doble toque.
      referenciaId: dto.claveIdempotencia ?? UniqueEntityId.crear().toString(),
    });
    return this.cuentaConNombre(clienteId);
  }

  @PermitidoParaVender()

  @Post(':clienteId/abonos')
  @ApiOperation({
    summary: 'Registra un abono manual en la cuenta corriente del cliente (reduce su deuda) y devuelve el saldo actualizado',
  })
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @Auditar({
    que: 'fiado.rebaja',
    accion: 'otro',
    entidad: 'cliente',
    objetoId: ({ params }) => params.clienteId,
    detalle: ({ body, respuesta }) =>
      `Rebajó ${pesos(body.monto)} de la deuda de ${texto(campo(respuesta, 'nombreCliente')) || 'un cliente'} sin que entrara plata a la caja (clave de administrador)`,
    datos: ({ body }) => ({ monto: body.monto }),
    claveUnica: ({ params, body }) =>
      body.referenciaId ? `fiado.rebaja:${params.clienteId}:${texto(body.referenciaId)}` : null,
  })
  async abonarManual(@Param('clienteId') clienteId: string, @Body() dto: AbonarCuentaCorrienteDto) {
    await this.exigirClaveDeAdmin(clienteId, dto.clave);
    await this.abonar.execute({
      clienteId,
      monto: dto.monto,
      origen: 'ajuste',
      referenciaId: dto.referenciaId ?? UniqueEntityId.crear().toString(),
    });
    return this.cuentaConNombre(clienteId);
  }
}
