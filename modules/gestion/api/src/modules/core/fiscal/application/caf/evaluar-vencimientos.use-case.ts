import { CafRepository } from '../../domain/repositories/caf.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { EventPublisher } from '@shared/application/event-publisher';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { BovedaDeFirmaPort } from '../../domain/ports/boveda-de-firma.port';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';

export class EvaluarVencimientosUseCase {
  constructor(
    private readonly cafs: CafRepository,
    private readonly certificados: CertificadoRepository,
    private readonly publisher: EventPublisher,
    /** Opcional: sin él se avisa el vencido siempre, como si el negocio emitiera. */
    private readonly emisionDelNegocio?: EmisionDelNegocioPort,
    /**
     * Opcional: sin ella, cualquier otro certificado vigente cuenta como "el
     * que sirve", que es como era antes.
     */
    private readonly boveda?: BovedaDeFirmaPort,
  ) {}

  async execute(hoy: Date): Promise<void> {
    const cafs = await this.cafs.listar();
    for (const caf of cafs) {
      // P2: este proceso trabaja sobre una FOTO (`listar()` sin lock) mientras
      // el mostrador sigue asignando folios, y entre CAF y CAF corren handlers
      // sincrónicos del publish — la ventana es de segundos. Guardar el
      // agregado entero desde acá pisaba `ultimo_folio_asignado` con el valor
      // viejo: el contador retrocedía y las boletas siguientes salían con
      // folios ya entregados. Por eso se persiste SOLO la columna de alerta, y
      // solo cuando el peldaño de verdad cambió — de paso desaparece la
      // escritura inútil de todas las filas en cada corrida.
      const nivelAntes = caf.ultimoNivelNotificado;
      caf.evaluarAlertaVencimiento(hoy);
      if (caf.ultimoNivelNotificado !== nivelAntes) {
        await this.cafs.guardarAlertaVencimiento(caf);
        await this.publisher.publish(caf.pullDomainEvents());
      }
    }

    // EL CERTIFICADO VENCIDO SE AVISA CADA DÍA, pero solo cuando le cambia el
    // día al negocio: si emite (si no, no hay documento que se rechace) y si no
    // tiene otro que sí sirva (el renovado ya subido).
    //
    // "Que sirva" es que tenga su archivo (01-12-2026): una fila con solo los
    // datos escritos a mano no firma nada, y antes callaba el aviso de "venció"
    // aunque el negocio ya no pudiera emitir. Es la misma regla con que se elige
    // el certificado para firmar (`CertificadoRepository.vigente`).
    const certificados = await this.certificados.listar();
    const emite = this.emisionDelNegocio === undefined || (await this.emisionDelNegocio.estaEncendida());
    const conArchivo = new Set<CertificadoDigital>();
    for (const cert of certificados) {
      if (this.boveda === undefined || (await this.boveda.tieneFirma(cert.id.toString()))) {
        conArchivo.add(cert);
      }
    }
    for (const cert of certificados) {
      const hayOtroQueSirve = certificados.some(
        (otro) => otro !== cert && otro.diasParaVencer(hoy) > 1 && conArchivo.has(otro),
      );
      cert.evaluarAlertaVencimiento(hoy, { avisarVencido: emite && !hayOtroQueSirve });
      // Como con los CAF: se escribe solo lo avisado, y solo si hubo aviso. El
      // peldaño queda guardado y el mismo aviso no vuelve al día siguiente.
      if (cert.domainEvents.length > 0) {
        await this.certificados.guardarAlertaVencimiento(cert);
        await this.publisher.publish(cert.pullDomainEvents());
      }
    }
  }
}
