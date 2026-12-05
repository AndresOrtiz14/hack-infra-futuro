import { Controller, Get, GoneException, Post, Body, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SolicitarCafUseCase } from '../../application/caf/solicitar-caf.use-case';
import { RegistrarCertificadoUseCase } from '../../application/certificado/registrar-certificado.use-case';
import { ConsultarFoliosUseCase } from '../../application/caf/consultar-folios.use-case';
import { CargarCafManualUseCase } from '../../application/caf/cargar-caf-manual.use-case';
import { SolicitarCafDto } from './dto/solicitar-caf.dto';
import { CargarCafManualDto } from './dto/cargar-caf-manual.dto';
import { LeerCertificadoDto } from './dto/leer-certificado.dto';
import { RegistrarCertificadoDesdeArchivoUseCase } from '../../application/certificado/registrar-certificado-desde-archivo.use-case';
import { ConsultarCertificadoUseCase } from '../../application/certificado/consultar-certificado.use-case';
import { RegistrarCertificadoDto } from './dto/registrar-certificado.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, cantidad, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';

/**
 * Mirar (el certificado cargado, los folios) es de cualquiera con Configuración
 * o Fiscal. CAMBIAR es de un administrador: subir otro certificado cambia con
 * qué firma de quién salen los documentos, y pedir o cargar folios es un
 * trámite ante el SII a nombre del negocio que no se deshace. Con el módulo
 * bastaba, así que un empleado al que se le dio Configuración para cambiar los
 * colores podía reemplazar la firma del dueño.
 */
@ApiTags('fiscal')
@RequiereModulo('config', 'fiscal')
@Controller('fiscal')
export class FiscalAdminController {
  constructor(
    private readonly solicitarCaf: SolicitarCafUseCase,
    private readonly registrarCertificado: RegistrarCertificadoUseCase,
    private readonly consultarFolios: ConsultarFoliosUseCase,
    private readonly cargarCafManual: CargarCafManualUseCase,
    private readonly certificadoDesdeArchivo: RegistrarCertificadoDesdeArchivoUseCase,
    private readonly consultarCertificado: ConsultarCertificadoUseCase,
  ) {}

  /**
   * El certificado que este negocio ya tiene, para poder mostrarlo.
   *
   * Sin esto la pantalla solo sabía subir, nunca preguntar, así que arrancaba
   * vacía aunque el certificado estuviera guardado y andando. El dueño concluía
   * que no había quedado y lo volvía a subir.
   *
   * No devuelve el archivo ni su contraseña: solo lo que él necesita para
   * reconocerlo y saber hasta cuándo le sirve.
   */
  @Get('certificados')
  @ApiOperation({ summary: 'El certificado digital cargado, sin el archivo ni su contraseña' })
  async verCertificado() {
    return this.consultarCertificado.execute();
  }

  @Post('cafs')
  @UseGuards(AdminGuard)
  // Re-auditoría del 19-10: pedir, cargar folios y cambiar el certificado son
  // trámites a nombre del negocio que no quedaban en la bitácora. Solo el
  // decorador: el caso de uso y el diálogo con el SII no cambian.
  @Auditar({
    que: 'sii.folios-pedidos',
    accion: 'fiscal',
    entidad: 'caf',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')) || null,
    detalle: ({ body }) => `Pidió ${cantidad(body.cantidad)} folios al SII para el documento ${cantidad(body.tipoDte)}`,
    datos: ({ body }) => ({ tipoDte: body.tipoDte ?? null, cantidad: body.cantidad ?? null }),
  })
  @ApiOperation({ summary: 'Solicitar un nuevo CAF al SII' })
  async pedirCaf(@Body() body: SolicitarCafDto) {
    return { id: await this.solicitarCaf.execute({ tipoDteCodigo: body.tipoDte, cantidad: body.cantidad }) };
  }

  /**
   * Además de cargar los folios, el archivo CONFIRMA LA IDENTIDAD del negocio:
   * viene firmado por el SII y dice para qué RUT se emitió. Por eso la
   * respuesta trae `rutNoCoincide`: si el archivo es de otra empresa hay que
   * avisarlo, porque con folios ajenos los documentos salen rechazados.
   */
  @Post('cafs/cargar')
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'sii.folios-cargados',
    accion: 'fiscal',
    entidad: 'caf',
    // El XML no va a la bitácora: es el archivo entero.
    detalle: ({ body }) => `Cargó a mano un archivo de folios para el documento ${cantidad(body.tipoDte)}`,
    datos: ({ body, respuesta }) => ({ tipoDte: body.tipoDte ?? null, rutEmisor: campo(respuesta, 'rutEmisor') ?? null }),
  })
  @ApiOperation({ summary: 'Cargar un XML CAF de contingencia o sandbox descargado manualmente' })
  async cargarCafManualEndpoint(@Body() body: CargarCafManualDto) {
    // El reloj entra acá, no adentro de la regla: el vencimiento se prueba en el tiempo.
    const resultado = await this.cargarCafManual.execute(body.xml, body.tipoDte, new Date());
    return { success: true, ...resultado };
  }

  /**
   * EL CERTIFICADO SE LEE, NO SE TIPEA.
   *
   * Para emitir al SII hay que tener sí o sí un certificado digital. Antes
   * había que abrirlo y copiar a mano su RUT, su número de serie (veinte
   * dígitos hexadecimales) y su fecha de vencimiento. Ahora sube el archivo con
   * su contraseña y esos tres datos salen de adentro.
   *
   * De paso confirma la identidad del negocio cuando el RUT del certificado es
   * el suyo: lo puso una autoridad certificadora acreditada, y para abrirlo
   * hizo falta la contraseña. Si es de otra persona (en una empresa, el
   * representante legal) se registra igual, sin confirmar nada.
   *
   * El archivo y la contraseña SÍ se guardan, cifrados, en la fila del
   * certificado: hacen falta para firmar cada documento.
   */
  @Post('certificados/leer')
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'sii.certificado',
    accion: 'fiscal',
    entidad: 'certificado',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')) || null,
    // Ni el archivo ni la contraseña: solo de quién es y hasta cuándo sirve.
    detalle: ({ respuesta }) =>
      `Cargó el certificado digital de ${texto(campo(respuesta, 'nombreTitular')) || texto(campo(respuesta, 'rutTitular'))}`,
    datos: ({ respuesta }) => ({
      rutTitular: campo(respuesta, 'rutTitular') ?? null,
      serie: campo(respuesta, 'serie') ?? null,
      validoHasta: campo(respuesta, 'validoHasta') ?? null,
    }),
  })
  @ApiOperation({ summary: 'Sube el .pfx y saca de adentro el RUT, la serie y la vigencia' })
  async leerCertificado(@Body() body: LeerCertificadoDto) {
    return this.certificadoDesdeArchivo.execute({
      pfx: Buffer.from(body.pfxBase64, 'base64'),
      password: body.password,
      reemplazarAunqueVenzaAntes: body.reemplazarAunqueVenzaAntes,
    });
  }

  @Get('folios')
  @ApiOperation({ summary: 'Consultar folios disponibles por tipo de DTE' })
  async verFolios() {
    return this.consultarFolios.execute();
  }

  @Post('certificados')
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'sii.certificado',
    accion: 'fiscal',
    entidad: 'certificado',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')) || null,
    detalle: ({ body }) => `Registró a mano el certificado digital de ${texto(body.rutContribuyente)}`,
    datos: ({ body }) => ({
      rutTitular: body.rutContribuyente ?? null,
      serie: body.serie ?? null,
      validoHasta: body.notValidAfter ?? null,
    }),
  })
  @ApiOperation({
    summary: 'Registrar un certificado escribiendo sus datos (solo en simulado; emitiendo de verdad responde 410)',
  })
  async guardarCertificado(@Body() body: RegistrarCertificadoDto) {
    // SE RETIRA AL EMITIR DE VERDAD (01-12-2026). Guarda una fila con datos
    // escritos a mano y sin archivo, que no firma nada pero se mostraba en
    // pantalla como "el certificado" y callaba el aviso de vencido. La pantalla
    // ya no lo usa: carga el archivo (`POST certificados/leer`). Queda en
    // simulado porque las pruebas de recorrido lo usan para emitir sin un .pfx.
    if (process.env.FISCAL_MODO === 'simpleapi' || process.env.FISCAL_MODO === 'propio') {
      throw new GoneException({
        statusCode: 410,
        code: 'CERTIFICADO_SE_CARGA_CON_EL_ARCHIVO',
        message:
          'El certificado ya no se registra escribiendo sus datos. Sube el archivo .pfx con su contraseña en Configuración, pestaña SII.',
      });
    }
    return {
      id: await this.registrarCertificado.execute({
        rutContribuyente: body.rutContribuyente,
        serie: body.serie,
        notValidAfter: body.notValidAfter,
        reemplazarAunqueVenzaAntes: body.reemplazarAunqueVenzaAntes,
      }),
    };
  }
}
