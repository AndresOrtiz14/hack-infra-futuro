import {
  EnvioAlReceptor,
  EnvioAlReceptorRepository,
} from '../../../domain/repositories/envio-al-receptor.repository';

export class InMemoryEnvioAlReceptorRepository implements EnvioAlReceptorRepository {
  readonly filas = new Map<string, EnvioAlReceptor>();
  readonly reenvios = new Map<string, { dia: string; cuantos: number }>();

  reclamar(dteId: string, documentoOrigenId: string, ahora: Date): Promise<boolean> {
    if (this.filas.has(dteId)) return Promise.resolve(false);
    this.filas.set(dteId, {
      dteId,
      documentoOrigenId,
      estado: 'pendiente',
      correo: null,
      intentos: 0,
      motivo: null,
      enviadoEn: null,
      actualizadoEn: ahora,
    });
    return Promise.resolve(true);
  }

  anotar(envio: EnvioAlReceptor): Promise<void> {
    this.filas.set(envio.dteId, { ...envio });
    return Promise.resolve();
  }

  delDocumento(dteId: string): Promise<EnvioAlReceptor | null> {
    const fila = this.filas.get(dteId);
    return Promise.resolve(fila ? { ...fila } : null);
  }

  contarReenvio(dteId: string, dia: string, tope: number): Promise<boolean> {
    if (!this.filas.has(dteId)) return Promise.resolve(false);
    const previo = this.reenvios.get(dteId);
    const cuantos = previo?.dia === dia ? previo.cuantos : 0;
    if (cuantos >= tope) return Promise.resolve(false);
    this.reenvios.set(dteId, { dia, cuantos: cuantos + 1 });
    return Promise.resolve(true);
  }
}
