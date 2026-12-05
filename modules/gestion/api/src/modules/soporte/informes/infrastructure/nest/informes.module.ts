import { Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ReportesVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import { DashboardAvanzadoQuery } from '@modules/ventas/infrastructure/persistence/typeorm/dashboard-avanzado.query';
import { LibroVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';
import { DocumentosDelPeriodoQuery } from '../persistence/documentos-del-periodo.query';
import { InformesController } from '../http/informes.controller';
import { LoQueQuedoController } from '../http/lo-que-quedo.controller';
import { LoQueQuedoQuery } from '../persistence/lo-que-quedo.query';
import { FiscalModule } from '@modules/fiscal/infrastructure/nest/fiscal.module';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';

/**
 * LOS INFORMES QUE SE BAJAN (19-10-2026): las ventas en Excel con gráficos.
 *
 * Es un módulo aparte de ventas a propósito: `core/ventas` es zona prohibida,
 * y esto solo LEE. Usa las mismas consultas de Reportes y del Resumen avanzado
 * (armadas acá con su `DataSource`, sin tocar el módulo de ventas) para que el
 * archivo diga lo mismo que la pantalla.
 */
@Module({
  // Solo por el ambiente del SII en que se emite: los libros cuentan lo de ese.
  imports: [FiscalModule],
  controllers: [InformesController, LoQueQuedoController],
  providers: [
    // Ventas netas menos costo menos gastos: el Resumen y Reportes (19-10-2026).
    LoQueQuedoQuery,
    DocumentosDelPeriodoQuery,
    { provide: ReportesVentasQuery, useFactory: (ds: DataSource) => new ReportesVentasQuery(ds), inject: [DataSource] },
    { provide: DashboardAvanzadoQuery, useFactory: (ds: DataSource) => new DashboardAvanzadoQuery(ds), inject: [DataSource] },
    // El libro de ventas, para la hoja "Para el contador": la misma cuenta que el libro que baja el plan Pyme.
    {
      provide: LibroVentasQuery,
      useFactory: (ds: DataSource, ambiente: AmbienteDeEmisionPort) => new LibroVentasQuery(ds, ambiente),
      inject: [DataSource, AmbienteDeEmisionPort],
    },
  ],
})
export class InformesModule {}
