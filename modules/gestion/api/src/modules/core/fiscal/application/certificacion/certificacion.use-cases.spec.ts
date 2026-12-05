import { TenantContext } from '@shared/infrastructure/tenant-context';
import { InMemoryCertificacionDeBoletaRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificacion-de-boleta.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryEmisorRepository } from '../../infrastructure/persistence/in-memory/in-memory-emisor.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { AlmacenFirmaPort, CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import {
  EmitirSetDePruebas,
  EstadoDelSet,
  ReporteDelSetDePruebas,
  SetDePruebasPort,
} from '../../domain/ports/set-de-pruebas.port';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { ConsultarCertificacionUseCase, ListarCertificacionesUseCase, PreparacionParaElSet } from './consultar-certificacion.use-case';
import { MarcarPasoDeCertificacionUseCase, ResponderSistemaGratuitoUseCase } from './marcar-pasos.use-case';
import {
  CargarFoliosDePruebaUseCase,
  ConsultarEstadoDelSetUseCase,
  EmitirSetDePruebasUseCase,
  EnviarReporteDelSetUseCase,
} from './set-de-pruebas.use-case';
import { FirmaDelSiiEnLosFolios } from '../../infrastructure/sii/firma-del-sii-en-los-folios';
import { armarCafDePruebas } from '../../infrastructure/sii/caf-de-pruebas';

const NEGOCIO = '00000000-0000-4000-8000-00000000c001';
const RUT = '76086428-5';
const AHORA = new Date('2026-09-18T23:30:00Z'); // 20:30 en Chile: el día chileno sigue siendo el 18

const EMISOR: EmisorFiscal = {
  rut: RUT,
  razonSocial: 'ALMACEN LA ESQUINA SPA',
  giro: 'VENTA AL POR MENOR',
  actividadEconomica: [472101],
  direccionOrigen: 'PELANTARO 1042',
  comunaOrigen: 'TOME',
  fechaResolucion: '2014-10-21',
  numeroResolucion: 99,
  codigoSucursalSii: null,
};

function caf(idk = '100'): string {
  return (
    `<AUTORIZACION><CAF version="1.0"><DA><RE>${RUT}</RE><RS>X</RS><TD>39</TD><RNG><D>1</D><H>12</H></RNG>` +
    `<FA>2026-09-10</FA><RSAPK><M>x</M><E>Aw==</E></RSAPK><IDK>${idk}</IDK></DA></CAF></AUTORIZACION>`
  );
}

/** El SII de pruebas, de mentira: anota lo que le mandan y contesta lo que el test le diga. */
class SiiDePruebas implements SetDePruebasPort {
  emitidos: EmitirSetDePruebas[] = [];
  reportes: ReporteDelSetDePruebas[] = [];
  recibe = true;
  estado: EstadoDelSet = { estado: 'EPR', glosa: 'Envio Procesado', aceptados: 5, rechazados: 0, reparos: 0 };
  private numero = 100;

  emitir(pedido: EmitirSetDePruebas): Promise<{ trackId: string }> {
    if (!this.recibe) return Promise.reject(new Error('El SII rechazó el envío (STATUS 5)'));
    this.emitidos.push(pedido);
    return Promise.resolve({ trackId: String(++this.numero) });
  }
  consultar(): Promise<EstadoDelSet> {
    return Promise.resolve(this.estado);
  }
  enviarReporte(reporte: ReporteDelSetDePruebas): Promise<{ trackId: string }> {
    this.reportes.push(reporte);
    return Promise.resolve({ trackId: String(++this.numero) });
  }
}

class FirmaDePruebas implements AlmacenFirmaPort {
  obtenerCredenciales(): Promise<CredencialesFirma> {
    return Promise.resolve({ pfx: Buffer.from('pfx'), password: 'x', rutTitular: '11111111-1' });
  }
}

function armar() {
  const certificaciones = new InMemoryCertificacionDeBoletaRepository();
  const cafs = new InMemoryCafRepository();
  const emisores = new InMemoryEmisorRepository();
  const certificados = new InMemoryCertificadoRepository();
  const sii = new SiiDePruebas();
  const firma = new FirmaDePruebas();
  const preparacion = new PreparacionParaElSet(cafs, emisores, certificados);
  return {
    certificaciones,
    preparacion,
    emisores,
    certificados,
    sii,
    consultar: new ConsultarCertificacionUseCase(certificaciones, preparacion),
    listar: new ListarCertificacionesUseCase(certificaciones),
    marcar: new MarcarPasoDeCertificacionUseCase(certificaciones, preparacion),
    responder: new ResponderSistemaGratuitoUseCase(certificaciones, preparacion),
    cargar: new CargarFoliosDePruebaUseCase(certificaciones, emisores, preparacion),
    emitir: new EmitirSetDePruebasUseCase(certificaciones, emisores, certificados, firma, sii, preparacion),
    consultarSet: new ConsultarEstadoDelSetUseCase(certificaciones, emisores, certificados, firma, sii, preparacion),
    reporte: new EnviarReporteDelSetUseCase(certificaciones, emisores, certificados, firma, sii, preparacion),
  };
}

const enNegocio = <T>(trabajo: () => Promise<T>) => TenantContext.run(NEGOCIO, trabajo);

async function conTodoParaEmitir(t: ReturnType<typeof armar>): Promise<void> {
  await enNegocio(async () => {
    await t.emisores.guardar(EMISOR);
    await t.certificados.guardar(
      CertificadoDigital.crear({
        rutContribuyente: Rut.crear('11111111-1'),
        serie: 'S1',
        notValidAfter: new Date('2027-09-18T00:00:00Z'),
      }),
    );
    await t.marcar.execute('postulado', { dia: '2026-09-10' }, AHORA);
    await t.marcar.execute('set_pedido', {}, AHORA);
    await t.cargar.execute(caf(), AHORA);
  });
}

describe('La certificación guiada de boleta', () => {
  it('un negocio que nunca empezó ve el primer paso y lo que le falta para el set', async () => {
    const t = armar();
    const lectura = await enNegocio(() => t.consultar.execute(AHORA));
    expect(lectura).toMatchObject({ empezada: false, pasoActual: 'postulado', yaAutorizado: false });
    expect(lectura.faltaParaElSet).toEqual(['los datos del emisor', 'el certificado digital vigente']);
  });

  it('los folios de PRODUCCIÓN no se aceptan como de prueba', async () => {
    const t = armar();
    await enNegocio(async () => {
      await t.emisores.guardar(EMISOR);
      await t.marcar.execute('postulado', { dia: '2026-09-10' }, AHORA);
      await expect(t.cargar.execute(caf('300'), AHORA)).rejects.toThrow('PRODUCCIÓN');
    });
  });

  /**
   * LOS FOLIOS DE PRUEBA TAMBIÉN TIENEN QUE VENIR FIRMADOS POR EL SII (hallazgo
   * F1.11 del ciclo fiscal del 01-12, F11 del 12-11), con su llave de pruebas
   * (100), la misma revisión que la carga de folios. Antes solo se miraban las
   * etiquetas: un archivo armado con la forma del SII entraba.
   */
  describe('emitiendo de verdad, los folios de prueba se revisan con la llave 100 del SII', () => {
    const RUT_GESTIO = '78467868-7';
    /** El nodo `<CAF>` de un archivo REAL de pruebas de GESTIO SPA (ver firma-del-sii-en-los-folios.spec). */
    const REAL =
      '<AUTORIZACION><CAF version="1.0">\n<DA>\n<RE>78467868-7</RE>\n<RS>GESTIO SPA</RS>\n<TD>39</TD>\n' +
      '<RNG><D>1</D><H>20</H></RNG>\n<FA>2026-09-10</FA>\n' +
      '<RSAPK><M>yFnJHzqccMxuGIY4okqAs1ZleLd909edqYImm68zlLEiXPWXlXm1ZfQFgL9ehkToNhpfcdAXLzNey9+NGwjz8w==</M><E>Aw==</E></RSAPK>\n' +
      '<IDK>100</IDK>\n</DA>\n' +
      '<FRMA algoritmo="SHA1withRSA">b4SwK2UW7kpI5zLOJopbNfoMLAM7NmrdReHarjeViBtPAZctjMAdGNg1t3hdPc3Z+cFsEOc/fKkkl+AVojKcWQ==</FRMA>\n' +
      '</CAF></AUTORIZACION>';

    async function cargarConFirma(xml: string) {
      const t = armar();
      const cargar = new CargarFoliosDePruebaUseCase(
        t.certificaciones,
        t.emisores,
        t.preparacion,
        new FirmaDelSiiEnLosFolios(),
      );
      return enNegocio(async () => {
        await t.emisores.guardar({ ...EMISOR, rut: RUT_GESTIO });
        await t.marcar.execute('postulado', { dia: '2026-09-10' }, AHORA);
        return cargar.execute(xml, AHORA);
      });
    }

    it('el archivo real del SII entra', async () => {
      await expect(cargarConFirma(REAL)).resolves.toBeDefined();
    });

    it('uno con la forma del SII pero sin su firma no entra', async () => {
      const armado = armarCafDePruebas({ rutEmisor: RUT_GESTIO, razonSocial: 'GESTIO SPA', tipoDte: 39 }).xml;
      await expect(cargarConFirma(armado)).rejects.toThrow('no trae la firma del SII');
    });

    it('tocado adentro de lo firmado no entra, y lo de afuera no se lee', async () => {
      await expect(cargarConFirma(REAL.replace('<H>20</H>', '<H>2000</H>'))).rejects.toThrow('no trae la firma del SII');
      const conRangoFalso = REAL.replace('<AUTORIZACION>', '<AUTORIZACION><RNG><D>1</D><H>2000</H></RNG>');
      const lectura = await cargarConFirma(conRangoFalso);
      expect(lectura.foliosDePrueba).toMatchObject({ desde: 1, hasta: 20 });
    });
  });

  it('emite el set con el emisor, la fecha de postulación y el día chileno', async () => {
    const t = armar();
    await conTodoParaEmitir(t);

    const lectura = await enNegocio(() => t.emitir.execute(AHORA));

    expect(t.sii.emitidos).toHaveLength(1);
    expect(t.sii.emitidos[0]).toMatchObject({
      fechaResolucion: '2026-09-10',
      dia: '2026-09-18',
      primerFolio: 1,
      firma: { rutTitular: '11111111-1' },
    });
    expect(t.sii.emitidos[0].emisor.rut).toBe(RUT);
    expect(t.sii.emitidos[0].cafXml).toContain('<IDK>100</IDK>');
    expect(lectura.envios).toHaveLength(1);
    expect(lectura.foliosDePrueba?.libres).toBe(7);
  });

  it('SI EL SII NO RECIBE EL SOBRE, no se anota nada y los folios no se queman', async () => {
    const t = armar();
    await conTodoParaEmitir(t);
    t.sii.recibe = false;

    await expect(enNegocio(() => t.emitir.execute(AHORA))).rejects.toThrow('STATUS 5');

    const lectura = await enNegocio(() => t.consultar.execute(AHORA));
    expect(lectura.envios).toHaveLength(0);
    expect(lectura.foliosDePrueba?.libres).toBe(12);
  });

  it('sin certificado no llega a hablarle al SII, y dice qué falta', async () => {
    const t = armar();
    await enNegocio(async () => {
      await t.emisores.guardar(EMISOR);
      await t.marcar.execute('postulado', { dia: '2026-09-10' }, AHORA);
      await t.marcar.execute('set_pedido', {}, AHORA);
      await t.cargar.execute(caf(), AHORA);
      await expect(t.emitir.execute(AHORA)).rejects.toThrow('el certificado digital vigente');
    });
    expect(t.sii.emitidos).toHaveLength(0);
  });

  it('recorre el camino del set: emitir, consultar, reportar y pedir la revisión', async () => {
    const t = armar();
    await conTodoParaEmitir(t);

    await enNegocio(() => t.emitir.execute(AHORA));
    const consultado = await enNegocio(() => t.consultarSet.execute(AHORA));
    expect(consultado.envioAceptado?.estado).toBe('EPR');
    expect(consultado.pasoActual).toBe('set_emitido'); // falta el reporte

    const reportado = await enNegocio(() => t.reporte.execute(AHORA));
    expect(t.sii.reportes[0]).toMatchObject({ dia: '2026-09-18', emitidos: [1, 2, 3, 4, 5], anulados: [], secuencia: 1 });
    expect(reportado.pasoActual).toBe('revision_pedida');

    const pedida = await enNegocio(() => t.marcar.execute('revision_pedida', {}, AHORA));
    expect(pedida.pasoActual).toBe('set_aprobado');
  });

  it('el reporte declara anulados los folios del intento que salió malo', async () => {
    const t = armar();
    await conTodoParaEmitir(t);

    await enNegocio(() => t.emitir.execute(AHORA));
    t.sii.estado = { estado: 'RCH', glosa: 'Rechazado', aceptados: 0, rechazados: 5, reparos: 0 };
    await enNegocio(() => t.consultarSet.execute(AHORA));
    await expect(enNegocio(() => t.reporte.execute(AHORA))).rejects.toThrow('acepte las cinco boletas');

    await enNegocio(() => t.emitir.execute(AHORA));
    t.sii.estado = { estado: 'EPR', glosa: 'Envio Procesado', aceptados: 5, rechazados: 0, reparos: 0 };
    await enNegocio(() => t.consultarSet.execute(AHORA));
    await enNegocio(() => t.reporte.execute(AHORA));

    expect(t.sii.emitidos.map((e) => e.primerFolio)).toEqual([1, 6]);
    expect(t.sii.reportes[0]).toMatchObject({ emitidos: [6, 7, 8, 9, 10], anulados: [1, 2, 3, 4, 5] });
  });

  it('el que ya emite boletas de producción figura como autorizado', async () => {
    const t = armar();
    const cafs = new InMemoryCafRepository();
    const preparacion = new PreparacionParaElSet(cafs, t.emisores, t.certificados);
    jest.spyOn(cafs, 'listar').mockResolvedValue([
      { tipoDte: { codigo: 39 }, ambiente: { equals: () => true } } as never,
    ]);
    const lectura = await enNegocio(() => new ConsultarCertificacionUseCase(t.certificaciones, preparacion).execute(AHORA));
    expect(lectura.yaAutorizado).toBe(true);
  });

  it('la consola ve las certificaciones de todos y la cuenta rumbo a los diez', async () => {
    const t = armar();
    await enNegocio(() => t.marcar.execute('postulado', { dia: '2026-09-10' }, AHORA));
    t.certificaciones.negociosQueEmitenBoletas = 1;

    const todas = await t.listar.execute();

    expect(todas.negociosQueEmitenBoletas).toBe(1);
    expect(todas.certificaciones).toEqual([expect.objectContaining({ negocioId: NEGOCIO, pasoActual: 'set_pedido' })]);
  });
});
