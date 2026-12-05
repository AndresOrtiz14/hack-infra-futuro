import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { BovedaDeFirmaPort } from '../../domain/ports/boveda-de-firma.port';

/**
 * QUÉ CERTIFICADO TIENE ESTE NEGOCIO.
 *
 * La pantalla de Configuración solo sabía SUBIR el certificado, nunca
 * preguntar por él. Así que aunque el negocio lo tuviera cargado hacía meses,
 * la tarjeta arrancaba vacía, como si no hubiera ninguno. Pasó con un cliente
 * real: tenía su certificado guardado y funcionando, y la pantalla no lo
 * mostraba. Lo natural es volver a subirlo, y cada subida dejaba otra fila.
 *
 * NO SE DEVUELVE NADA DEL ARCHIVO. Ni el `.pfx`, ni su contraseña, ni un trozo.
 * Lo que hay adentro es la firma del comerciante, con la que se emiten
 * documentos tributarios a su nombre: no sale por la API ni siquiera hacia él.
 * Lo que se devuelve es lo que él necesita para reconocerlo (de qué RUT es,
 * hasta cuándo sirve, qué número de serie tiene) y si quedó completo.
 */
export interface CertificadoGuardado {
  /** De quién es la firma. En una empresa suele ser el representante legal. */
  rutContribuyente: string;
  /** El número que le puso la autoridad certificadora. Sirve para distinguir dos. */
  serie: string;
  notValidAfter: string;
  /** Negativo si ya venció. Es el número que decide qué dice la pantalla. */
  diasParaVencer: number;
  /**
   * Si el archivo cifrado está guardado. Puede ser `false` con el certificado
   * "cargado": pasa cuando se registró antes de que existiera la bóveda, o
   * cuando la subida se cortó a la mitad. Sin esto se puede emitir tanto como
   * sin certificado, y hay que poder decirlo.
   */
  tieneFirma: boolean;
}

export class ConsultarCertificadoUseCase {
  constructor(
    private readonly certificados: CertificadoRepository,
    private readonly boveda: BovedaDeFirmaPort,
  ) {}

  async execute(hoy: Date = new Date()): Promise<CertificadoGuardado | null> {
    // `listar` y no `vigente`: un certificado VENCIDO es exactamente el que hay
    // que mostrar. Si lo escondiéramos, la pantalla quedaría igual de vacía que
    // antes justo en el momento en que el negocio necesita saber que tiene que
    // renovarlo.
    const certificados = await this.certificados.listar();
    if (certificados.length === 0) {
      return null;
    }

    // SE MUESTRA EL MISMO QUE FIRMA (01-12-2026). Antes se mostraba el que
    // vence más lejos aunque no tuviera archivo (una fila escrita a mano), y
    // para firmar se usaba otro: la pantalla decía una cosa y el envío al SII
    // hacía otra. Ahora es la regla de `CertificadoRepository.vigente`: entre
    // los vigentes, primero los que tienen su archivo y entre esos el que vence
    // más lejos. Si ninguno está vigente, el vencido del que hay que hablar,
    // también prefiriendo el que tiene archivo.
    const candidatos = await Promise.all(
      [...certificados]
        .sort((a, b) => b.notValidAfter.getTime() - a.notValidAfter.getTime())
        .map(async (certificado) => ({
          certificado,
          tieneFirma: await this.boveda.tieneFirma(certificado.id.toString()),
        })),
    );
    const vigentes = candidatos.filter((c) => c.certificado.estaVigente(hoy));
    const elQueCuenta =
      vigentes.find((c) => c.tieneFirma) ?? vigentes[0] ?? candidatos.find((c) => c.tieneFirma) ?? candidatos[0];
    const { certificado, tieneFirma } = elQueCuenta;

    return {
      rutContribuyente: certificado.rutContribuyente.valor,
      serie: certificado.serie,
      notValidAfter: certificado.notValidAfter.toISOString(),
      diasParaVencer: certificado.diasParaVencer(hoy),
      tieneFirma,
    };
  }
}
