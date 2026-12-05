import { Injectable, Logger } from '@nestjs/common';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { Caf } from '../../domain/entities/caf.entity';

/**
 * Doble de `EmisorDtePort` para demo/tests (Track G2: opera por sobre, igual
 * que el adapter real). Por defecto todo sobre consulta 'aceptado';
 * `FISCAL_SIMULADOR_VEREDICTO=rechazado` rechaza todo, y `simularVeredicto` /
 * `simularVeredictoMixto` fuerzan un resultado puntual por trackId.
 */
@Injectable()
export class MockSimpleApiEmisorDteAdapter implements EmisorDtePort {
  private readonly logger = new Logger(MockSimpleApiEmisorDteAdapter.name);

  // Estado simulado por trackId (del sobre) y por documento
  private veredictosSobreSimulados = new Map<string, EstadoConsultaSobre>();
  private veredictosDteSimulados = new Map<string, EstadoConsulta>();
  private secuencia = 0;

  async generarDte(dte: DocumentoTributario, caf: Caf, firma: CredencialesFirma): Promise<string> {
    return `<xml>DTE Simulado - Tipo ${dte.tipoDte.codigo} - Folio ${dte.folio?.valor}</xml>`;
  }

  async enviarSobre(
    documentos: DocumentoParaSobre[],
    esBoleta: boolean,
    firma: CredencialesFirma,
  ): Promise<{ trackId: TrackId }> {
    const trackIdStr = `SIM-${Date.now()}-${++this.secuencia}`;
    this.logger.log(
      `Sobre simulado enviado (${esBoleta ? 'EnvioBOLETA' : 'EnvioDTE'}, ${documentos.length} DTEs). TrackId: ${trackIdStr}`,
    );
    return { trackId: TrackId.crear(trackIdStr) };
  }

  async consultarEstadoSobre(sobre: ReferenciaSobre, firma: CredencialesFirma): Promise<EstadoConsultaSobre> {
    const forzado = this.veredictosSobreSimulados.get(sobre.trackId.valor);
    if (forzado) {
      this.logger.log(`Consultando sobre simulado ${sobre.trackId.valor}. Veredicto forzado: ${forzado.codigo}`);
      return forzado;
    }

    const simuladorVeredicto = process.env.FISCAL_SIMULADOR_VEREDICTO || 'aceptado';
    this.logger.log(`Consultando sobre simulado ${sobre.trackId.valor}. Veredicto default: ${simuladorVeredicto}`);

    if (simuladorVeredicto === 'rechazado') {
      return { codigo: 'rechazado', aceptados: 0, rechazados: 1, reparos: 0, glosa: 'Rechazo simulado para pruebas' };
    }
    if (simuladorVeredicto === 'en_proceso') {
      return { codigo: 'en_proceso', aceptados: 0, rechazados: 0, reparos: 0, glosa: 'En proceso (simulado)' };
    }
    return { codigo: 'aceptado', aceptados: 1, rechazados: 0, reparos: 0, glosa: 'Aceptado (simulado)' };
  }

  async consultarEstadoDte(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta> {
    const forzado = this.veredictosDteSimulados.get(dte.id.toString());
    if (forzado) {
      return forzado;
    }
    return { codigo: 'aceptado', glosa: 'Aceptado (simulado)' };
  }

  async obtenerPdf(dte: DocumentoTributario, firma: CredencialesFirma): Promise<Buffer> {
    throw new Error('Operacion no disponible en modo simulado');
  }

  /** Fuerza el veredicto (parejo) del sobre con ese trackId. */
  simularVeredicto(trackId: string, estado: 'aceptado' | 'rechazado' | 'en_proceso'): void {
    const contadores =
      estado === 'aceptado'
        ? { aceptados: 1, rechazados: 0, reparos: 0 }
        : estado === 'rechazado'
          ? { aceptados: 0, rechazados: 1, reparos: 0 }
          : { aceptados: 0, rechazados: 0, reparos: 0 };
    this.veredictosSobreSimulados.set(trackId, { codigo: estado, ...contadores, glosa: `Simulado ${estado}` });
  }

  /** Fuerza un veredicto MIXTO en el sobre; el detalle por documento se fuerza con `simularVeredictoDte`. */
  simularVeredictoMixto(trackId: string, contadores: { aceptados: number; rechazados: number; reparos: number }): void {
    this.veredictosSobreSimulados.set(trackId, { codigo: 'mixto', ...contadores, glosa: 'Simulado mixto' });
  }

  /** Fuerza el veredicto individual de un documento (para el camino mixto). */
  simularVeredictoDte(dteId: string, estado: 'aceptado' | 'aceptado_con_reparos' | 'rechazado' | 'en_proceso'): void {
    this.veredictosDteSimulados.set(dteId, { codigo: estado, glosa: `Simulado ${estado}` });
  }
}
