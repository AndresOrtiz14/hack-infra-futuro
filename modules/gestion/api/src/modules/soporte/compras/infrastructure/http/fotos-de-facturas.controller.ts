import { Controller, Get, Header, HttpCode, Param, Patch, Post, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { CONSULTAS_PUBLICAS_POR_MINUTO, TopePorIp } from '@shared/infrastructure/nest/tope-por-ip';
import { ModuloLibre, RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  PESO_MAXIMO_DE_LA_IMAGEN,
  RecibirFotoDeFacturaUseCase,
} from '../../application/fotos/recibir-foto-de-factura.use-case';
import { FotosDeLaBandejaUseCase } from '../../application/fotos/fotos-de-la-bandeja.use-case';
import { bytesDelTexto } from './xml-del-archivo';

type Subidas = Partial<Record<'entera' | 'arriba' | 'abajo', Array<{ buffer: Buffer }>>>;

/**
 * POR DONDE LLEGAN LAS FOTOS DESDE EL CELULAR.
 *
 * Público: el QR pegado junto a la caja no trae sesión. Lo protege la llave del
 * QR, que solo deja mandar fotos a ese negocio, con tope por día y por IP. Lo
 * que llega no mueve nada hasta que alguien con sesión lo confirme.
 */
@ApiTags('compras')
@Controller('fotos-de-facturas')
export class FotosDesdeElCelularController {
  constructor(private readonly recibir: RecibirFotoDeFacturaUseCase) {}

  @Get(':llave')
  @Public()
  @ModuloLibre()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @ApiOperation({ summary: 'De qué negocio es el QR de fotos de facturas' })
  deQuienEs(@Param('llave') llave: string) {
    return this.recibir.deQuienEs(llave);
  }

  @Post(':llave')
  @Public()
  @ModuloLibre()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @HttpCode(201)
  @ApiOperation({ summary: 'Recibe la foto de una factura (la hoja entera y sus dos mitades ampliadas), en JPEG' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        entera: { type: 'string', format: 'binary' },
        arriba: { type: 'string', format: 'binary' },
        abajo: { type: 'string', format: 'binary' },
      },
    },
  })
  // El tope de multer va holgado: el mensaje en español lo da el caso de uso.
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'entera', maxCount: 1 },
        { name: 'arriba', maxCount: 1 },
        { name: 'abajo', maxCount: 1 },
      ],
      { limits: { fileSize: PESO_MAXIMO_DE_LA_IMAGEN * 2, files: 3, fields: 0 } },
    ),
  )
  recibirFoto(@Param('llave') llave: string, @UploadedFiles() subidas: Subidas = {}) {
    return this.recibir.execute(llave, {
      entera: subidas.entera?.[0]?.buffer ?? Buffer.alloc(0),
      arriba: subidas.arriba?.[0]?.buffer ?? null,
      abajo: subidas.abajo?.[0]?.buffer ?? null,
    });
  }
}

/**
 * LAS FOTOS EN COMPRAS. Se revisan con los mismos `xml/leer` y `xml/cargar`
 * que el archivo que se sube a mano: `leida` devuelve el XML armado con lo que
 * se leyó, y ese es el que se confirma.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('facturas-compra/fotos')
export class FotosDeFacturasController {
  constructor(private readonly fotos: FotosDeLaBandejaUseCase) {}

  @Get()
  @ApiOperation({ summary: 'Las fotos de facturas por revisar, y la llave del QR del negocio' })
  ver() {
    return this.fotos.ver();
  }

  @Post('llave')
  @ApiOperation({ summary: 'Cambia el QR de fotos: el anterior deja de servir' })
  cambiarLlave() {
    return this.fotos.cambiarLlave();
  }

  @Get(':id/leida')
  @ApiOperation({ summary: 'La foto leída como factura, con su XML en base64, para revisarla y confirmarla' })
  async leida(@Param('id') id: string) {
    const { xml, facturas } = await this.fotos.abrir(id);
    return { archivo: bytesDelTexto(xml).toString('base64'), facturas };
  }

  @Get(':id/imagen')
  @Header('Content-Type', 'image/jpeg')
  @Header('Cache-Control', 'private, max-age=3600')
  @ApiOperation({ summary: 'La foto de la factura, para mirarla al revisar' })
  async imagen(@Param('id') id: string) {
    return new StreamableFile(await this.fotos.imagen(id));
  }

  @Patch(':id/descartar')
  @ApiOperation({ summary: 'Saca una foto de la bandeja sin borrarla' })
  descartar(@Param('id') id: string) {
    return this.fotos.descartar(id);
  }

  @Post(':id/volver-a-leer')
  @HttpCode(202)
  @ApiOperation({ summary: 'Vuelve a leer una foto cuya lectura falló' })
  volverALeer(@Param('id') id: string) {
    return this.fotos.volverALeer(id);
  }
}
