import { BadRequestException, Controller, Get, Query, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ReportesVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import { DashboardAvanzadoQuery } from '@modules/ventas/infrastructure/persistence/typeorm/dashboard-avanzado.query';
import { LibroVentasQuery, type FilaLibroVentas } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';
import { finDelDiaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { finDelDiaDelNegocio, inicioDelDiaDelNegocio } from '@shared/domain/dia-del-negocio';
import { FinDelDiaDelNegocio } from '@shared/infrastructure/nest/fin-del-dia-del-negocio';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { DocumentosDelPeriodoQuery } from '../persistence/documentos-del-periodo.query';
import { DatosDelExcel, excelDeVentas, nombreDelExcel } from '../excel/excel-de-ventas';
import { LoQueQuedoQuery } from '../persistence/lo-que-quedo.query';
import { loQueQuedo } from '../../application/lo-que-quedo';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const UN_DIA = 24 * 60 * 60 * 1000;
/** Un año y un día: lo que un dueño baja de una vez. Más que eso es otro tipo de pedido. */
const DIAS_MAXIMOS = 367;

/** El día 'AAAA-MM-DD' que queda `dias` más allá (o más acá). */
function correr(dia: string, dias: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + dias * UN_DIA).toISOString().slice(0, 10);
}

/**
 * LAS VENTAS EN EXCEL, CON GRÁFICOS (19-10-2026). Dos archivos, cada uno con
 * el módulo de la pantalla desde donde se baja:
 *
 * - `/informes/ventas.xlsx` (Ventas): el resumen contra el período anterior,
 *   por día, los medios de pago, la hoja para el contador (boletas, facturas y
 *   notas con su neto, exento e IVA, y el IVA débito del período), las notas
 *   una por una y cada venta. La hoja para el contador va también en el plan
 *   Inicio: es lo que necesita para el F29 sin el libro, que es del plan Pyme.
 * - `/informes/reportes.xlsx` (Reportes, plan Pyme): eso y además productos con
 *   lo que dejan, vendedores, horas, días de la semana, locales y marcas.
 *
 * Los días van como DÍAS CHILENOS ('AAAA-MM-DD'), no como instantes: el
 * servidor corre en UTC y una fecha sin zona corre el período tres o cuatro
 * horas (el error que tiene hoy Reportes). Los números salen de las mismas
 * consultas que la pantalla de Reportes y el Resumen avanzado, así el archivo
 * dice lo mismo que la pantalla. Respeta el local activo (`X-Sucursal`).
 */
@ApiTags('informes')
@Controller('informes')
export class InformesController {
  constructor(
    /** Lo que quedó y los gastos, solo para el de Reportes. */
    private readonly resultado: LoQueQuedoQuery,
    private readonly reportes: ReportesVentasQuery,
    private readonly avanzado: DashboardAvanzadoQuery,
    private readonly documentos: DocumentosDelPeriodoQuery,
    private readonly libro: LibroVentasQuery,
    /** A qué hora termina el día del negocio: corta las ventas, no el libro. */
    private readonly finDelDia: FinDelDiaDelNegocio,
  ) {}

  @Get('ventas.xlsx')
  // UN AÑO DE VENTAS DE UNA VEZ no es para el perfil "Vender y cobrar" (que
  // tiene `ventas`, pero no el Resumen a propósito): es de quien mira los
  // números del negocio, el Resumen o Reportes (19-10-2026).
  @RequiereModulo('dashboard', 'reportes')
  @ApiOperation({ summary: 'Las ventas del período en Excel, con gráficos' })
  @ApiQuery({ name: 'desde', description: 'Día chileno AAAA-MM-DD' })
  @ApiQuery({ name: 'hasta', description: 'Día chileno AAAA-MM-DD' })
  async ventas(@Query('desde') desde: string, @Query('hasta') hasta: string): Promise<StreamableFile> {
    return this.archivo(await this.datos(desde, hasta, false));
  }

  @Get('reportes.xlsx')
  @RequiereModulo('reportes')
  @ApiOperation({ summary: 'Todo Reportes en Excel, con gráficos' })
  @ApiQuery({ name: 'desde', description: 'Día chileno AAAA-MM-DD' })
  @ApiQuery({ name: 'hasta', description: 'Día chileno AAAA-MM-DD' })
  async completo(@Query('desde') desde: string, @Query('hasta') hasta: string): Promise<StreamableFile> {
    return this.archivo(await this.datos(desde, hasta, true));
  }

  private archivo(datos: DatosDelExcel): StreamableFile {
    return new StreamableFile(excelDeVentas(datos, new Date()), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${nombreDelExcel(datos)}"`,
    });
  }

  private async datos(desdeDia: string, hastaDia: string, completo: boolean): Promise<DatosDelExcel> {
    if (!DIA.test(desdeDia ?? '') || !DIA.test(hastaDia ?? '') || desdeDia > hastaDia) {
      throw new BadRequestException('Elige el período: desde y hasta como AAAA-MM-DD, desde antes que hasta.');
    }
    const dias = Math.round((Date.parse(`${hastaDia}T12:00:00Z`) - Date.parse(`${desdeDia}T12:00:00Z`)) / UN_DIA) + 1;
    if (dias > DIAS_MAXIMOS) throw new BadRequestException('Baja hasta un año de una vez.');
    // Las ventas van por el día del negocio (con su hora de término: la noche
    // del viernes que sigue hasta las 2 es del viernes). El libro para el
    // contador NO: el SII lo pide por la fecha de emisión, día del calendario.
    const hora = await this.finDelDia.hora();
    const desde = inicioDelDiaDelNegocio(desdeDia, hora);
    const hasta = finDelDiaDelNegocio(hastaDia, hora);
    // El período anterior, del mismo largo, justo antes.
    const anteriorHasta = correr(desdeDia, -1);
    const anteriorDesde = correr(desdeDia, -dias);
    const desdeLibro = inicioDelDiaChileno(desdeDia);
    const hastaLibro = finDelDiaChileno(hastaDia);
    const [nombres, totales, anterior, porDia, porMedio, documentos, libro, foliosAnulados, libroDelNegocio] = await Promise.all([
      this.documentos.nombres(),
      this.reportes.totales(desde, hasta),
      this.reportes.totales(inicioDelDiaDelNegocio(anteriorDesde, hora), finDelDiaDelNegocio(anteriorHasta, hora)),
      this.reportes.porDia(desde, hasta),
      this.documentos.porMedio(desde, hasta),
      this.documentos.documentos(desde, hasta),
      this.libro.filas(desdeLibro, hastaLibro),
      this.documentos.foliosAnulados(desdeDia, hastaDia),
      this.libroDelNegocio(desdeLibro, hastaLibro),
    ]);
    const datos: DatosDelExcel = { ...nombres, desde: desdeDia, hasta: hastaDia, anteriorDesde, anteriorHasta, totales, anterior, porDia, porMedio, documentos, libro, foliosAnulados, libroDelNegocio };
    if (!completo) return datos;
    const [porHora, porDiaSemana, porVendedor, porLocal, productos, marcas] = await Promise.all([
      this.avanzado.porHora(desde, hasta),
      this.avanzado.porDiaSemana(desde, hasta),
      this.avanzado.porVendedor(desde, hasta),
      this.reportes.porLocal(desde, hasta),
      this.documentos.productos(desde, hasta),
      this.reportes.porMarca(desde, hasta),
    ]);
    const [partes, detalleDeGastos] = await Promise.all([
      this.resultado.partes(desde, hasta, desdeDia, hastaDia),
      this.resultado.gastos(desdeDia, hastaDia),
    ]);
    return {
      ...datos,
      completo: { porHora, porDiaSemana, porVendedor, porLocal, productos, marcas },
      loQueQuedo: { ...loQueQuedo(partes), detalleDeGastos },
    };
  }

  /**
   * El libro de todos los locales, para el IVA débito de la hoja del contador
   * cuando se mira uno (el IVA se declara por RUT). `undefined` si ya se mira
   * el negocio entero; `null` si quien baja está atado a su local.
   */
  private async libroDelNegocio(desde: Date, hasta: Date): Promise<FilaLibroVentas[] | null | undefined> {
    if (SucursalContext.filtro() === null) return undefined;
    if (!SucursalContext.puedeVerTodos()) return null;
    return SucursalContext.run({ tipo: 'consolidado' }, () => this.libro.filas(desde, hasta));
  }
}
