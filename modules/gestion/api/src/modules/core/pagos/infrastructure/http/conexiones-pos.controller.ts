import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ListarConexionesUseCase } from '../../application/conexiones/listar-conexiones.use-case';
import { ProveedoresParaConectarUseCase } from '../../application/conexiones/proveedores-para-conectar.use-case';
import { AutorizarConexionUseCase } from '../../application/conexiones/autorizar-conexion.use-case';
import { ConectarPegandoCredencialUseCase } from '../../application/conexiones/conectar-pegando-credencial.use-case';
import { DesconectarConexionUseCase } from '../../application/conexiones/desconectar-conexion.use-case';
import { ListarMaquinasDisponiblesUseCase } from '../../application/maquinas/listar-maquinas-disponibles.use-case';
import { PasarAModoIntegradoUseCase } from '../../application/maquinas/pasar-a-modo-integrado.use-case';
import { ConectarPorElAgenteUseCase } from '../../application/conexiones/conectar-por-el-agente.use-case';
import {
  RegistrarAgenteDelLocalUseCase,
  VerAgenteDelLocalUseCase,
} from '../../application/agente/registrar-agente-del-local.use-case';
import { AgenteDelLocalDto } from './dto/por-el-agente.dto';
import { ConectarTuuDto } from './dto/conectar-tuu.dto';
import { ConectarPegandoCredencialDto } from './dto/conectar-pegando-credencial.dto';
import { origenDelPedido } from './origen-del-pedido';

/**
 * CONECTAR LAS CUENTAS DEL NEGOCIO EN CADA PROVEEDOR (M2). Solo administradores:
 * con esto se decide con qué cuenta se le cobra a los clientes.
 */
@ApiTags('pagos')
// La gatea el AdminGuard de abajo, no un módulo.
@ModuloLibre()
@UseGuards(AdminGuard)
@Controller('pagos-pos')
export class ConexionesPosController {
  constructor(
    private readonly listar: ListarConexionesUseCase,
    private readonly proveedores: ProveedoresParaConectarUseCase,
    private readonly autorizar: AutorizarConexionUseCase,
    private readonly conectarPegandoCredencial: ConectarPegandoCredencialUseCase,
    private readonly desconectar: DesconectarConexionUseCase,
    private readonly maquinasDisponibles: ListarMaquinasDisponiblesUseCase,
    private readonly pasarAModoIntegrado: PasarAModoIntegradoUseCase,
    private readonly conectarPorElAgente: ConectarPorElAgenteUseCase,
    private readonly registrarAgente: RegistrarAgenteDelLocalUseCase,
    private readonly verAgente: VerAgenteDelLocalUseCase,
  ) {}

  @Get('proveedores')
  @ApiOperation({ summary: 'Qué proveedores se pueden conectar en este despliegue y cómo' })
  proveedoresParaConectar() {
    return this.proveedores.execute();
  }

  @Get('conexiones')
  @ApiOperation({ summary: 'Las cuentas del negocio en cada proveedor (sin credenciales)' })
  listarConexiones() {
    return this.listar.execute();
  }

  @Post('conexiones/tuu')
  @ApiOperation({ summary: 'Conecta TUU con la API key del comercio (se guarda cifrada)' })
  conectarTuu(@Body() dto: ConectarTuuDto) {
    return this.conectarPegandoCredencial.execute({ proveedor: 'tuu', credencial: dto.apiKey });
  }

  /**
   * La otra puerta: el dueño pega la credencial de SU cuenta, sin pasar por el
   * botón. Vale para TUU y para Mercado Pago. La de TUU de arriba se queda
   * porque el front viejo la usa.
   */
  @Post('conexiones/:proveedor/credencial')
  @ApiOperation({ summary: 'Conecta pegando la credencial de la cuenta del dueño (se comprueba y se guarda cifrada)' })
  conectarPegandoLaCredencial(@Param('proveedor') proveedor: string, @Body() dto: ConectarPegandoCredencialDto) {
    return this.conectarPegandoCredencial.execute({ proveedor, credencial: dto.credencial });
  }

  /** Getnet o Transbank, de un toque: se hablan por el agente del computador de la caja (29-10-2026). */
  @Post('conexiones/:proveedor/por-el-agente')
  @ApiOperation({
    summary: 'Conecta Getnet o Transbank, que cobran por el agente del local: sin credencial',
  })
  conectarLaQueCobraPorElAgente(@Param('proveedor') proveedor: string) {
    return this.conectarPorElAgente.execute({ proveedor });
  }

  /** El agente registrado en el local de la sesión: si ya puede firmar cobros. */
  @Get('agente')
  @ApiOperation({ summary: 'El agente del computador de la caja registrado en este local, o null' })
  async agenteDelLocal() {
    return {
      agente: await this.verAgente.execute(SucursalContext.paraEscribir('ver el agente del local')),
    };
  }

  /** La pantalla del administrador lo manda al emparejar el computador de la caja con el agente. */
  @Put('agente')
  @ApiOperation({
    summary: 'Registra la llave pública con que el agente del local firma los cobros',
  })
  registrarElAgente(@Body() dto: AgenteDelLocalDto) {
    return this.registrarAgente.execute(
      {
        sucursalId: SucursalContext.paraEscribir('registrar el agente del local'),
        llaveCobros: dto.llaveCobros,
        agenteId: dto.agenteId,
        guardadoPor: UsuarioContext.actual(),
      },
      new Date(),
    );
  }

  @Post('conexiones/:proveedor/autorizar')
  @HttpCode(200)
  @ApiOperation({ summary: 'La dirección para conectar con un botón (OAuth); vuelve al origen del pedido' })
  autorizarConexion(@Param('proveedor') proveedor: string, @Req() req: Request) {
    return this.autorizar.execute({ proveedor, origen: origenDelPedido(req) });
  }

  @Delete('conexiones/:id')
  @ApiOperation({ summary: 'Desconecta: borra la credencial y apaga sus máquinas' })
  desconectarConexion(@Param('id') id: string) {
    return this.desconectar.execute({ conexionId: id });
  }

  @Get('conexiones/:id/maquinas-disponibles')
  @ApiOperation({ summary: 'Las máquinas de la cuenta en el proveedor (Mercado Pago); TUU no deja listar' })
  listarMaquinasDisponibles(@Param('id') id: string) {
    return this.maquinasDisponibles.execute({ conexionId: id });
  }

  @Post('conexiones/:id/maquinas/:serial/modo-integrado')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pasa la máquina a modo integrado (Mercado Pago); después hay que reiniciarla' })
  modoIntegrado(@Param('id') id: string, @Param('serial') serial: string) {
    return this.pasarAModoIntegrado.execute({ conexionId: id, serial });
  }
}
