import { CafRepository } from '../../domain/repositories/caf.repository';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import {
  actividadesEconomicasCaben,
  EstadoCertificado,
  FaltanteParaEmitir,
  emisorEstaCompleto,
  estadoDelCertificado,
  faltantesParaEmitir,
  resolucionEsDePrueba,
} from '../../domain/preparacion-fiscal';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { ConsultarCertificadoUseCase } from '../certificado/consultar-certificado.use-case';

export interface PreparacionFiscal {
  emisorCompleto: boolean;
  certificado: EstadoCertificado;
  /**
   * Folios que todavía se pueden usar, por tipo de documento (`{ "39": 60 }`).
   * Solo cuentan los de un CAF que no venció. Un tipo con CAF cargado pero sin
   * nada usable aparece en 0: "tenías y se te acabaron" no es "nunca cargaste".
   */
  folios: Record<number, number>;
  listoParaEmitir: boolean;
  faltantes: FaltanteParaEmitir[];
  /**
   * Solo viene, y en `true`, cuando se emite de verdad y la resolución del SII
   * quedó en 0 (la de pruebas). Es el porqué de que falte el emisor aunque
   * todos sus datos estén escritos, para que la pantalla lo diga.
   */
  resolucionDePrueba?: true;
  /**
   * Solo viene, y en `true`, cuando el emisor tiene más de 4 códigos de
   * actividad económica o uno de más de 6 cifras: el SII rechaza así todas las
   * facturas, notas y guías. Es el porqué de que falte el emisor, para que la
   * pantalla pida elegir los principales.
   */
  actividadEconomicaInvalida?: true;
}

/**
 * QUÉ LE FALTA A ESTE NEGOCIO PARA EMITIR.
 *
 * No había una respuesta en un solo lugar: `/emisor`, `/fiscal/certificados` y
 * `/fiscal/folios` contestan cada uno lo suyo, y `/salud/fiscal` mira si el
 * circuito que YA emite está sano, no si se puede empezar. Esto junta las tres
 * lecturas que ya existen y no las repite: el certificado sale de
 * `ConsultarCertificadoUseCase` (el mismo que muestra la pantalla) y los folios
 * del mismo `CafRepository.listar()` que usa `/fiscal/folios`, pero contando
 * solo los que se pueden usar hoy.
 *
 * Solo lee. No habla con el SII.
 */
export class ConsultarPreparacionFiscalUseCase {
  constructor(
    private readonly emisores: EmisorRepository,
    private readonly certificado: ConsultarCertificadoUseCase,
    private readonly cafs: CafRepository,
    /** Opcional: sin él se mira como certificación, que es como era antes. */
    private readonly ambiente?: AmbienteDeEmisionPort,
  ) {}

  async execute(hoy: Date): Promise<PreparacionFiscal> {
    const emisor = await this.emisores.buscar();
    const enProduccion = this.ambiente?.actual().esProduccion() ?? false;
    const emisorCompleto = emisorEstaCompleto(emisor, enProduccion);
    const resolucionDePrueba = enProduccion && emisor !== null && resolucionEsDePrueba(emisor);
    const actividadEconomicaInvalida =
      emisor !== null && emisor.actividadEconomica.length > 0 && !actividadesEconomicasCaben(emisor.actividadEconomica);
    const certificado = estadoDelCertificado(await this.certificado.execute(hoy));

    const folios: Record<number, number> = {};
    for (const caf of await this.cafs.listar()) {
      const tipo = caf.tipoDte.codigo;
      folios[tipo] = (folios[tipo] ?? 0) + (caf.estaVencido(hoy) ? 0 : caf.foliosDisponibles());
    }

    const faltantes = faltantesParaEmitir({ emisorCompleto, certificado, folios });
    return {
      emisorCompleto,
      certificado,
      folios,
      listoParaEmitir: faltantes.length === 0,
      faltantes,
      ...(resolucionDePrueba ? { resolucionDePrueba: true as const } : {}),
      ...(actividadEconomicaInvalida ? { actividadEconomicaInvalida: true as const } : {}),
    };
  }
}
