import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ImportarClientesUseCase } from '../../application/importar-clientes.use-case';
import { ImportarClientesDto } from './dto/importar-clientes.dto';
import { RegistrarClienteUseCase } from '../../application/registrar-cliente.use-case';
import { ResolverContraparteUseCase } from '../../application/resolver-contraparte.use-case';
import { SembrarConsumidorFinalUseCase } from '../../application/sembrar-consumidor-final.use-case';
import { ListarClientesUseCase } from '../../application/listar-clientes.use-case';
import { ConsultarClienteUseCase } from '../../application/consultar-cliente.use-case';
import { AsignarRutClienteUseCase } from '../../application/asignar-rut-cliente.use-case';
import { RenombrarClienteUseCase } from '../../application/renombrar-cliente.use-case';
import { ActualizarNotasClienteUseCase } from '../../application/actualizar-notas-cliente.use-case';
import { EditarContactoClienteUseCase } from '../../application/editar-contacto-cliente.use-case';
import { FijarTopeFiadoUseCase } from '../../application/fijar-tope-fiado.use-case';
import { FijarTopeFiadoDto } from './dto/fijar-tope-fiado.dto';
import { DesactivarClienteUseCase } from '../../application/desactivar-cliente.use-case';
import { ReactivarClienteUseCase } from '../../application/reactivar-cliente.use-case';
import { ConsultarDatosFiscalesClienteUseCase } from '../../application/consultar-datos-fiscales-cliente.use-case';
import { ActualizarDatosFiscalesClienteUseCase } from '../../application/actualizar-datos-fiscales-cliente.use-case';
import { CorregirClienteUseCase } from '../../application/corregir-cliente.use-case';
import { RegistrarClienteDto } from './dto/registrar-cliente.dto';
import { AsignarRutClienteDto } from './dto/asignar-rut-cliente.dto';
import { RenombrarClienteDto } from './dto/renombrar-cliente.dto';
import { ActualizarNotasClienteDto } from './dto/actualizar-notas-cliente.dto';
import { EditarContactoClienteDto } from './dto/editar-contacto-cliente.dto';
import { ActualizarDatosFiscalesClienteDto } from './dto/actualizar-datos-fiscales-cliente.dto';
import { CorregirClienteDto } from './dto/corregir-cliente.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * Endpoints de la cartera de clientes del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('clientes')
@RequiereModulo('clientes')
@Controller('clientes')
export class ClienteController {
  constructor(
    private readonly registrar: RegistrarClienteUseCase,
    private readonly importar: ImportarClientesUseCase,
    private readonly resolverContraparte: ResolverContraparteUseCase,
    private readonly sembrarConsumidorFinal: SembrarConsumidorFinalUseCase,
    private readonly listar: ListarClientesUseCase,
    private readonly consultar: ConsultarClienteUseCase,
    private readonly asignarRut: AsignarRutClienteUseCase,
    private readonly renombrar: RenombrarClienteUseCase,
    private readonly actualizarNotas: ActualizarNotasClienteUseCase,
    private readonly editarContacto: EditarContactoClienteUseCase,
    private readonly fijarTope: FijarTopeFiadoUseCase,
    private readonly desactivar: DesactivarClienteUseCase,
    private readonly reactivar: ReactivarClienteUseCase,
    private readonly consultarDatosFiscales: ConsultarDatosFiscalesClienteUseCase,
    private readonly actualizarDatosFiscales: ActualizarDatosFiscalesClienteUseCase,
    private readonly corregir: CorregirClienteUseCase,
  ) {}

  @Get('contraparte')
  @RequiereModulo('clientes', 'ventas')
  @ApiOperation({
    summary: 'Resuelve la contraparte de una venta: por RUT o el Consumidor Final',
  })
  resolver(@Query('rut') rut?: string) {
    return this.resolverContraparte.execute({ rut: rut ?? null });
  }

  /**
   * La lee la pantalla de Clientes, el POS al elegir a quién le vendo, Pedidos
   * al tomar el pedido y Rutas al armar la hoja del día.
   *
   * Pedidos y Rutas están nombradas acá desde que cada una pide su propia clave:
   * sin esto, el que reparte ve "Cliente" en cada parada en vez del nombre, y el
   * que toma pedidos no puede elegir a quién.
   */
  @Get()
  @RequiereModulo('clientes', 'ventas', 'pedidos')
  @ApiOperation({ summary: 'Lista la cartera de clientes del tenant' })
  @ApiQuery({ name: 'activos', required: false, description: "Si es 'true', filtra solo los clientes activos" })
  listarClientes(@Query('activos') activos?: string) {
    return this.listar.execute({ soloActivos: activos === 'true' });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta un cliente por id' })
  consultarCliente(@Param('id') id: string) {
    return this.consultar.execute(id);
  }

  /**
   * La cartera completa de una: la otra mitad del gancho de migración.
   *
   * Va antes de cualquier `:id` por el orden de resolución de Nest, y responde
   * 200 aunque haya filas con error: el archivo se procesó, y lo que falló
   * viene detallado.
   *
   * La llama la pantalla Clientes (la carga desde planilla y su vista previa),
   * así que pide la clave de la clase, `clientes`, y no las que se sumaron a
   * `GET /clientes` para LEER la cartera desde el mostrador, Pedidos o Rutas.
   */
  @Post('importar')
  @ApiOperation({ summary: 'Carga una lista de clientes; devuelve qué pasó con cada fila' })
  @ApiQuery({ name: 'simular', required: false, description: "'true' responde lo mismo sin escribir nada (la vista previa)" })
  importarClientes(@Body() dto: ImportarClientesDto, @Query('simular') simular?: string) {
    return this.importar.execute(dto.filas, { simular: simular === 'true' });
  }

  @PermitidoParaVender()

  @Post()
  @RequiereModulo('clientes', 'ventas')
  @ApiOperation({ summary: 'Registra un cliente en la cartera del tenant' })
  registrarCliente(@Body() dto: RegistrarClienteDto) {
    return this.registrar.execute({ ...dto });
  }

  @PermitidoParaVender()

  @Post('consumidor-final')
  @RequiereModulo('clientes', 'ventas')
  @ApiOperation({ summary: 'Siembra el Consumidor Final del tenant (idempotente)' })
  sembrarFinal() {
    return this.sembrarConsumidorFinal.execute();
  }

  /**
   * La corrección completa de la ficha, en una sola llamada.
   *
   * Los `PATCH` por campo de abajo siguen existiendo para usos puntuales, pero
   * el formulario usa este: llamándolos en paralelo, cada uno lee-modifica-
   * guarda el cliente entero y el último en terminar pisa a los demás.
   */
  @Patch(':id')
  @ApiOperation({ summary: 'Corrige la ficha del cliente: nombre, RUT, contacto, datos de factura y notas' })
  corregirCliente(@Param('id') id: string, @Body() dto: CorregirClienteDto) {
    return this.corregir.execute({ id, ...dto });
  }

  @Patch(':id/rut')
  @ApiOperation({ summary: 'Asigna o quita el RUT de un cliente' })
  asignarRutCliente(@Param('id') id: string, @Body() dto: AsignarRutClienteDto) {
    return this.asignarRut.execute({ id, rut: dto.rut });
  }

  @Patch(':id/nombre')
  @ApiOperation({ summary: 'Renombra un cliente' })
  renombrarCliente(@Param('id') id: string, @Body() dto: RenombrarClienteDto) {
    return this.renombrar.execute({ id, nuevoNombre: dto.nuevoNombre });
  }

  @Patch(':id/notas')
  @ApiOperation({ summary: 'Actualiza las notas de un cliente' })
  actualizarNotasCliente(@Param('id') id: string, @Body() dto: ActualizarNotasClienteDto) {
    return this.actualizarNotas.execute({ id, notas: dto.notas });
  }

  /**
   * HASTA CUÁNTO SE LE FÍA.
   *
   * "Ya te debe mucho" es la conversación de todas las semanas. Con el tope
   * cargado, el sistema frena la venta a crédito que lo pasa y dice cuánto debe
   * y cuánto era el tope, para poder tenerla con el dato adelante.
   */
  @Patch(':id/tope-fiado')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: tope(10), ttl: 60_000 } })
  @ApiOperation({ summary: 'Fija hasta cuánto se le fía a un cliente (null lo saca). Pide la clave de un admin' })
  @Auditar({
    que: 'fiado.tope',
    accion: 'editar',
    entidad: 'cliente',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => {
      const nombre = texto(campo(respuesta, 'nombre')) || 'un cliente';
      const enPalabras = (v: unknown) => (typeof v === 'number' ? pesos(v) : 'sin tope');
      return `Cambió el tope de fiado de ${nombre}: de ${enPalabras(campo(respuesta, 'topeAnterior'))} a ${enPalabras(campo(respuesta, 'topeNuevo'))}`;
    },
    datos: ({ respuesta }) => ({
      topeAnterior: campo(respuesta, 'topeAnterior') ?? null,
      topeNuevo: campo(respuesta, 'topeNuevo') ?? null,
    }),
  })
  fijarTopeFiadoCliente(@Param('id') id: string, @Body() dto: FijarTopeFiadoDto) {
    return this.fijarTope.execute({ id, tope: dto.tope ?? null, clave: dto.clave });
  }

  @Patch(':id/contacto')
  @ApiOperation({ summary: 'Edita los datos de contacto de un cliente' })
  editarContactoCliente(@Param('id') id: string, @Body() dto: EditarContactoClienteDto) {
    return this.editarContacto.execute({ id, contacto: dto.contacto });
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Desactiva un cliente (el Consumidor Final no se desactiva)' })
  desactivarCliente(@Param('id') id: string) {
    return this.desactivar.execute({ id });
  }

  @Post(':id/reactivar')
  @ApiOperation({ summary: 'Reactiva un cliente desactivado' })
  reactivarCliente(@Param('id') id: string) {
    return this.reactivar.execute({ id });
  }

  @Get(':id/datos-fiscales')
  @RequiereModulo('clientes', 'ventas')
  @ApiOperation({ summary: 'Consulta los datos fiscales de un cliente' })
  consultarDatosFiscalesCliente(@Param('id') id: string) {
    return this.consultarDatosFiscales.execute(id);
  }

  @PermitidoParaVender()

  @Patch(':id/datos-fiscales')
  @ApiOperation({ summary: 'Actualiza los datos fiscales de un cliente' })
  actualizarDatosFiscalesCliente(@Param('id') id: string, @Body() dto: ActualizarDatosFiscalesClienteDto) {
    return this.actualizarDatosFiscales.execute(id, dto);
  }
}
