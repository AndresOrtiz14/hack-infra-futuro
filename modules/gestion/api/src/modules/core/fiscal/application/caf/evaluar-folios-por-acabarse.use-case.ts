import { EventPublisher } from '@shared/application/event-publisher';
import { Caf } from '../../domain/entities/caf.entity';
import { AvisoDeFolios, DIAS_DE_CONSUMO_MIRADOS } from '../../domain/entities/aviso-de-folios.entity';
import { AvisoDeFoliosRepository } from '../../domain/repositories/aviso-de-folios.repository';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * AVISAR ANTES DE QUE SE ACABEN LOS FOLIOS (O5-RF3).
 *
 * Sin folios, cada venta falla al emitir, y hasta ahora nada lo anunciaba: el
 * negocio se enteraba con la boleta que no salía. Esto mira, por tipo de
 * documento, cuántos folios quedan en los CAF vigentes y a qué ritmo se usaron
 * la última semana, y avisa a los 7 días (o 50 folios) y a los 2 días (o 10).
 *
 * SOLO LEE LOS CAF. Igual que `EvaluarVencimientosUseCase`, trabaja sobre una
 * foto sin lock mientras el mostrador sigue asignando folios, así que no guarda
 * nada en `cafs`: lo avisado va a su propia tabla (`AvisoDeFoliosRepository`).
 * No habla con el SII.
 */
export class EvaluarFoliosPorAcabarseUseCase {
  constructor(
    private readonly cafs: CafRepository,
    private readonly consumo: ConsumoDeFoliosPort,
    private readonly avisos: AvisoDeFoliosRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(hoy: Date): Promise<void> {
    const vigentes = (await this.cafs.listar()).filter((caf) => !caf.estaVencido(hoy));
    if (vigentes.length === 0) {
      return;
    }
    const consumo = await this.consumo.foliosUsadosDesde(
      new Date(hoy.getTime() - DIAS_DE_CONSUMO_MIRADOS * MS_POR_DIA),
    );

    const porTipo = new Map<number, Caf[]>();
    for (const caf of vigentes) {
      porTipo.set(caf.tipoDte.codigo, [...(porTipo.get(caf.tipoDte.codigo) ?? []), caf]);
    }

    for (const [tipoDte, delTipo] of porTipo) {
      const aviso = (await this.avisos.buscar(tipoDte)) ?? AvisoDeFolios.nuevo(tipoDte);
      aviso.evaluar({
        cafIds: delTipo.map((caf) => caf.id.toString()),
        disponibles: delTipo.reduce((suma, caf) => suma + caf.foliosDisponibles(), 0),
        consumoUltimos7Dias: consumo.get(tipoDte) ?? 0,
      });
      if (aviso.domainEvents.length === 0) {
        continue;
      }
      await this.avisos.guardar(aviso);
      await this.publisher.publish(aviso.pullDomainEvents());
    }
  }
}
