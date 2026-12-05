import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ReportesVentasQuery } from '../persistence/typeorm/reportes-ventas.query';
import { ComisionesQuery } from '../persistence/typeorm/comisiones.query';
import { LibroVentasQuery } from '../persistence/typeorm/libro-ventas.query';
import { LibroComprasQuery } from '@modules/compras/infrastructure/persistence/typeorm/libro-compras.query';
import { DashboardAvanzadoQuery } from '../persistence/typeorm/dashboard-avanzado.query';

/**
 * Los números del negocio para el período que se pida.
 *
 * Pide el módulo de LA PANTALLA que lo muestra, no el de la pantalla de inicio.
 * Con `dashboard` para todo el controller entraba cualquiera que tuviera el
 * Resumen, que es todo el mundo: el cajero leía por la API el margen de cada
 * producto y los libros que se le mandan al contador. Reportes se vende aparte
 * (plan Pyme) y tiene su propia clave, `reportes`, que es la que pide el front
 * para dejar entrar a la pantalla.
 *
 * Cada ruta declara de dónde la llaman:
 *  - `/reportes/ventas` y `/reportes/comisiones` son la pantalla Reportes y
 *    heredan la clave del controller.
 *  - `/reportes/avanzado` lo llama el RESUMEN, pero es el Tablero avanzado
 *    (`dashboard_avanzado`, plan Pyme): con `dashboard` se lo bajaba cualquiera.
 *  - `/reportes/libros` es el módulo `libro_iva`, que se contrata por separado
 *    del de Reportes: son dos cosas distintas y el front ya las separa.
 */
@ApiTags('ventas')
@RequiereModulo('reportes')
@Controller('reportes')
export class ReportesController {
  constructor(
    private readonly reportes: ReportesVentasQuery,
    private readonly libroVentas: LibroVentasQuery,
    private readonly libroCompras: LibroComprasQuery,
    private readonly avanzado: DashboardAvanzadoQuery,
    private readonly comisionesQuery: ComisionesQuery,
  ) {}

  /**
   * El detalle que el dueño mira para DECIDIR: si vende más o menos que antes, a
   * qué hora conviene tener gente, quién vende, y a quién llamar porque dejó de
   * venir.
   *
   * Las cinco consultas van en paralelo: son independientes y encadenarlas
   * cuadruplicaría la espera de una pantalla que se mira todos los días.
   */
  /**
   * CUÁNTO LE TOCA A CADA UNO, sobre lo COBRADO.
   *
   * Va antes de cualquier `:param` por el orden de resolución de Nest.
   */
  @Get('comisiones')
  @ApiOperation({ summary: 'Comisión de cada vendedor sobre lo cobrado en el período' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  comisiones(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return [];
    }
    return this.comisionesQuery.delPeriodo(desde, hasta);
  }

  /**
   * Lo pide el RESUMEN, no la pantalla de Reportes, y es el tablero: con
   * `dashboard`, que lo tiene todo el mundo, un cajero se bajaba la
   * comparación, el ranking de vendedores y los clientes dormidos.
   *
   * Desde el 24-10-2026 el tablero es parte de Reportes: encender Reportes
   * trae sus tarjetas al Resumen, y lo ve quien tiene Reportes.
   */
  @Get('avanzado')
  @RequiereModulo('reportes')
  @ApiOperation({ summary: 'Tablero avanzado: comparación, horas, días, vendedores y clientes dormidos' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  @ApiQuery({ name: 'diasSinComprar', required: false, description: 'Por defecto 30' })
  async dashboardAvanzado(
    @Query('desde') desdeIso: string,
    @Query('hasta') hastaIso: string,
    @Query('diasSinComprar') dias?: string,
  ) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return {
        comparacion: null,
        porHora: [],
        porDiaSemana: [],
        porVendedor: [],
        clientesDormidos: [],
      };
    }
    const diasSinComprar = Number(dias ?? 30);
    const [comparacion, porHora, porDiaSemana, porVendedor, clientesDormidos] = await Promise.all([
      this.avanzado.comparacion(desde, hasta),
      this.avanzado.porHora(desde, hasta),
      this.avanzado.porDiaSemana(desde, hasta),
      this.avanzado.porVendedor(desde, hasta),
      this.avanzado.clientesDormidos(Number.isFinite(diasSinComprar) ? diasSinComprar : 30),
    ]);
    return { comparacion, porHora, porDiaSemana, porVendedor, clientesDormidos };
  }

  @Get('ventas')
  @ApiOperation({
    summary: 'Totales, ventas por día, por local, por producto y rotación por marca del período',
  })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  async ventas(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    // Un rango inválido se responde vacío en vez de reventar: la pantalla
    // manda lo que el usuario tipeó y un 500 por un día mal escrito sería
    // desproporcionado.
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return { totales: null, porDia: [], porLocal: [], porProducto: [], productosDistintos: 0, porMarca: [] };
    }
    // Las consultas van en paralelo: son independientes entre sí y encadenarlas
    // multiplicaría la espera de la pantalla.
    const [totales, porDia, porLocal, porProducto, productosDistintos, porMarca] = await Promise.all([
      this.reportes.totales(desde, hasta),
      this.reportes.porDia(desde, hasta),
      this.reportes.porLocal(desde, hasta),
      this.reportes.porProducto(desde, hasta),
      this.reportes.cuantosProductos(desde, hasta),
      this.reportes.porMarca(desde, hasta),
    ]);
    // `productosDistintos` es cuántos hay en total, no cuántos vinieron:
    // `porProducto` trae los primeros PRODUCTOS_EN_PANTALLA y la pantalla
    // necesita poder decir "de 312" en vez de cortar callada.
    return { totales, porDia, porLocal, porProducto, productosDistintos, porMarca };
  }

  /**
   * TODO lo que se vendió en el período, producto por producto y sin tope.
   *
   * Es el mismo reporte de "Lo que más se vendió", pero entero: en pantalla se
   * muestran los primeros veinte porque una tabla de 300 filas no se lee, y el
   * archivo que se baja tiene que traerlos todos. Antes bajaba los mismos
   * veinte, así que el que abría el Excel para revisar un producto que no era
   * de los más vendidos no lo encontraba nunca, y nada en la pantalla ni en el
   * archivo decía que faltaba el resto.
   *
   * Va aparte y no como un parámetro de `GET /reportes/ventas` para no rehacer
   * los totales, el día a día y la rotación por marca cada vez que alguien
   * aprieta Bajar a Excel.
   *
   * Lo acota el período, no un límite: un mes de un almacén son cientos de
   * filas de texto, no miles de ventas con sus líneas.
   */
  @Get('ventas/productos')
  @ApiOperation({ summary: 'Todo lo vendido por producto en el período, sin tope, para bajar a Excel' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  async productosDelPeriodo(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return { porProducto: [] };
    }
    return { porProducto: await this.reportes.porProducto(desde, hasta, null) };
  }

  /**
   * Los libros de compra y venta del período: lo que el contador pide todos los
   * meses.
   *
   * Los dos van juntos en una respuesta porque se piden juntos y son la misma
   * pregunta ("¿qué le mando al contador de julio?"). Incluyen los documentos
   * ANULADOS, marcados: el SII exige que el folio anulado aparezca, y un salto
   * de numeración sin explicación es un problema.
   *
   * ACEPTA `libro_iva` O `reportes`, y no `libro_iva` a secas, para no dejar
   * encerrado al que hoy hace el cierre de mes. El botón que los baja vive en
   * la pantalla Reportes y el front lo muestra mirando los módulos del NEGOCIO,
   * no los de la persona: con `libro_iva` solo, el que hoy se los manda al
   * contador —que tiene `reportes` porque sin eso no entra a esa pantalla, pero
   * no tiene por qué tener `libro_iva`— se comía un 403 apretando un botón que
   * sigue a la vista, y el cierre de mes quedaba parado.
   *
   * El agujero igual se cierra: el cajero con el Resumen y nada más ya no pasa.
   * Y el permiso fino sirve solo: otorgar `libro_iva` alcanza para bajar los
   * libros sin dar Reportes entero.
   */
  @Get('libros')
  @RequiereModulo('libro_iva', 'reportes')
  @ApiOperation({ summary: 'Libros de compra y venta del período, para el contador' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  async libros(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return { ventas: [], compras: [] };
    }
    const [ventas, compras] = await Promise.all([
      this.libroVentas.filas(desde, hasta),
      this.libroCompras.filas(desde, hasta),
    ]);
    return { ventas, compras };
  }
}
