import { timingSafeEqual } from 'node:crypto';
import { Controller, Get, Headers, Header, ServiceUnavailableException, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import {
  ListarNegociosDeLaPlataformaUseCase,
  NegocioEnLaConsola,
} from '../../application/plataforma/listar-negocios-de-la-plataforma.use-case';

/** Con menos que esto, la llave se podría adivinar probando. */
const LARGO_MINIMO_DE_LA_LLAVE = 32;

/** Lo que ve el CRM de cada negocio: nada de tarjetas, cobros ni ventas una por una. */
export type NegocioParaElCrm = Pick<
  NegocioEnLaConsola,
  | 'id'
  | 'nombre'
  | 'rubro'
  | 'estado'
  | 'creadoEl'
  | 'pruebaHasta'
  | 'pagadoHasta'
  | 'productos'
  | 'ventas'
  | 'ultimaVenta'
  | 'correoDueno'
  | 'correoConfirmado'
>;

/**
 * LO QUE EL CRM DE HIGESTIO LEE DE CADA NEGOCIO: quién se registró y si lo está
 * usando, para ofrecerle ayuda a quien se quedó a medio camino.
 *
 * Cruza negocios a propósito, como la consola, y por eso es una sola ruta, de
 * solo lectura y con los datos justos. Es pública porque el CRM es otro sistema
 * y no trae sesión: lo que la protege es la llave compartida (`CRM_LLAVE`). Sin
 * la variable, o con una corta, responde 503 y no entrega nada.
 *
 * No usa `PlataformaGuard`: ese le abre a una persona TODA la consola (pagos,
 * suspensiones). Una llave guardada en otro servidor solo tiene que poder leer.
 */
@ApiTags('crm')
@Controller('crm')
export class NegociosParaElCrmController {
  constructor(private readonly listarNegocios: ListarNegociosDeLaPlataformaUseCase) {}

  @Get('negocios')
  @Public()
  @ModuloLibre()
  // Con el tope del módulo (10 por minuto por IP), como toda ruta pública: el CRM lee una vez por hora y así nadie
  // puede probar llaves sin parar.
  @UseGuards(ThrottlerGuard)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Los negocios registrados y cuánto usan HiGestio (lo lee el CRM, con su llave)' })
  async negocios(@Headers('x-llave-del-crm') llave: string | undefined): Promise<NegocioParaElCrm[]> {
    const esperada = process.env.CRM_LLAVE ?? '';
    if (esperada.length < LARGO_MINIMO_DE_LA_LLAVE) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'CRM_SIN_CONFIGURAR',
        message: 'La lectura para el CRM no está encendida.',
      });
    }
    if (!mismaLlave(llave, esperada)) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'LLAVE_DEL_CRM_INVALIDA',
        message: 'La llave no es la del CRM.',
      });
    }
    return (await this.listarNegocios.execute()).map((n) => ({
      id: n.id,
      nombre: n.nombre,
      rubro: n.rubro,
      estado: n.estado,
      creadoEl: n.creadoEl,
      pruebaHasta: n.pruebaHasta,
      pagadoHasta: n.pagadoHasta,
      productos: n.productos,
      ventas: n.ventas,
      ultimaVenta: n.ultimaVenta,
      correoDueno: n.correoDueno,
      correoConfirmado: n.correoConfirmado,
    }));
  }
}

function mismaLlave(llave: string | undefined, esperada: string): boolean {
  const a = Buffer.from(llave ?? '');
  const b = Buffer.from(esperada);
  return a.length === b.length && timingSafeEqual(a, b);
}
