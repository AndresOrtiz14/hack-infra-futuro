import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEvent } from '@shared/domain/domain-event';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { CorreoDelReceptorPort, CorreosDelReceptor } from '../../domain/ports/correo-del-receptor.port';
import { PaqueteParaElReceptor, PaqueteParaElReceptorPort } from '../../domain/ports/paquete-para-el-receptor.port';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryEnvioAlReceptorRepository } from '../../infrastructure/persistence/in-memory/in-memory-envio-al-receptor.repository';
import {
  armarFacturaDePruebas,
  documentoAceptadoDePruebas,
  RECEPTOR_DE_PRUEBAS,
} from '../../infrastructure/sii/factura-de-pruebas';
import {
  CorreoDeIntercambioInvalidoException,
  DemasiadosReenviosAlClienteException,
  DocumentoSinEnvioAlClienteException,
  DocumentoTodaviaNoAceptadoException,
} from '../../fiscal.exceptions';
import { EnviarDteAlReceptorUseCase, FALTA_EL_CORREO, REENVIOS_POR_DIA } from './enviar-dte-al-receptor.use-case';

/** El doble de correo, como en las demás pruebas: anota lo que habría salido, no manda nada. */
class CorreoAnotado extends CorreoPort {
  enviados: CorreoASalir[] = [];
  falla = false;
  estaConfigurado(): boolean {
    return true;
  }
  enviar(correo: CorreoASalir): Promise<void> {
    if (this.falla) return Promise.reject(new Error('el servicio de correo respondió 500'));
    this.enviados.push(correo);
    return Promise.resolve();
  }
}

class FichaDeClientes extends CorreoDelReceptorPort {
  constructor(public correos: CorreosDelReceptor | null) {
    super();
  }
  guardados: { rut: string; correo: string }[] = [];
  buscar(): Promise<CorreosDelReceptor | null> {
    return Promise.resolve(this.correos);
  }
  guardarIntercambio(rut: string, correo: string): Promise<boolean> {
    this.guardados.push({ rut, correo });
    this.correos = { intercambio: correo, contacto: this.correos?.contacto ?? null };
    return Promise.resolve(true);
  }
}

class PaqueteFijo extends PaqueteParaElReceptorPort {
  armar(): Promise<PaqueteParaElReceptor> {
    return Promise.resolve({
      xml: { nombre: 'EnvioDTE_76192083-9_33_10.xml', contenido: Buffer.from('<EnvioDTE/>'), tipo: 'application/xml' },
      pdf: { nombre: 'DTE_33_10.pdf', contenido: Buffer.from('%PDF-'), tipo: 'application/pdf' },
    });
  }
}

class PublicadorAnotado extends EventPublisher {
  eventos: DomainEvent[] = [];
  publish(events: ReadonlyArray<DomainEvent>): Promise<void> {
    this.eventos.push(...events);
    return Promise.resolve();
  }
}

const TENANT = '11111111-1111-4111-8111-111111111111';
const AHORA = new Date(2026, 9, 19, 12, 10, 0);
const ORIGEN = '00000000-0000-4000-8000-0000000000aa';

describe('Mandarle al cliente su factura', () => {
  const factura = armarFacturaDePruebas();

  function armar(opciones: { correos?: CorreosDelReceptor | null; estado?: EstadoDte; tipo?: TipoDte; rut?: string } = {}) {
    const documentos = new InMemoryDocumentoTributarioRepository();
    const envios = new InMemoryEnvioAlReceptorRepository();
    const ficha = new FichaDeClientes(
      opciones.correos === undefined ? { intercambio: 'dte@delsur.cl', contacto: 'compras@delsur.cl' } : opciones.correos,
    );
    const correo = new CorreoAnotado();
    const publicador = new PublicadorAnotado();
    const base = opciones.tipo ? armarFacturaDePruebas({ tipoDte: opciones.tipo }) : factura;
    const documento = documentoAceptadoDePruebas(base, {
      estado: opciones.estado,
      datos: opciones.rut ? { receptor: { ...RECEPTOR_DE_PRUEBAS, rut: opciones.rut } } : undefined,
    });
    const casoDeUso = new EnviarDteAlReceptorUseCase(
      documentos,
      envios,
      ficha,
      new PaqueteFijo(),
      correo,
      publicador,
      () => AHORA,
    );
    return { documentos, envios, ficha, correo, publicador, documento, casoDeUso };
  }

  const enTenant = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);

  it('al aceptarla el SII sale sola a la casilla de intercambio, con el XML y el PDF', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo, envios } = armar();
      await documentos.guardar(documento);

      const envio = await casoDeUso.alAceptarse(documento.id.toString());

      expect(envio?.estado).toBe('enviado');
      expect(correo.enviados).toHaveLength(1);
      expect(correo.enviados[0].para).toBe('dte@delsur.cl');
      expect(correo.enviados[0].asunto).toBe('MINIMARKET DE PRUEBA SPA: factura electrónica N° 10');
      expect(correo.enviados[0].adjuntos?.map((a) => a.nombre)).toEqual(['EnvioDTE_76192083-9_33_10.xml', 'DTE_33_10.pdf']);
      expect((await envios.delDocumento(documento.id.toString()))?.enviadoEn).toEqual(AHORA);
    }));

  it('NO SALE DOS VECES: el evento llega por dos caminos y el segundo no manda nada', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar();
      await documentos.guardar(documento);

      await casoDeUso.alAceptarse(documento.id.toString());
      const segundo = await casoDeUso.alAceptarse(documento.id.toString());

      expect(segundo).toBeNull();
      expect(correo.enviados).toHaveLength(1);
    }));

  it('sin casilla de intercambio sale al correo de contacto', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ correos: { intercambio: null, contacto: 'compras@delsur.cl' } });
      await documentos.guardar(documento);

      await casoDeUso.alAceptarse(documento.id.toString());

      expect(correo.enviados[0].para).toBe('compras@delsur.cl');
    }));

  it('sin ningún correo no sale, y la venta lo dice', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ correos: { intercambio: null, contacto: null } });
      await documentos.guardar(documento);

      await casoDeUso.alAceptarse(documento.id.toString());
      const estado = await casoDeUso.consultar(ORIGEN);

      expect(correo.enviados).toHaveLength(0);
      expect(estado).toMatchObject({ corresponde: true, estado: 'sin_correo', motivo: FALTA_EL_CORREO, correoSugerido: null });
    }));

  it('con el correo escrito en la venta, sale y queda en la ficha del cliente', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo, ficha } = armar({ correos: { intercambio: null, contacto: null } });
      await documentos.guardar(documento);
      await casoDeUso.alAceptarse(documento.id.toString());

      const estado = await casoDeUso.reenviar(ORIGEN, { correo: ' DTE@DelSur.cl ' });

      expect(estado).toMatchObject({ estado: 'enviado', correo: 'dte@delsur.cl', intentos: 2 });
      expect(correo.enviados.map((c) => c.para)).toEqual(['dte@delsur.cl']);
      expect(ficha.guardados).toEqual([{ rut: RECEPTOR_DE_PRUEBAS.rut, correo: 'dte@delsur.cl' }]);
    }));

  it('reenviar a mano sí vuelve a mandarlo, y la bitácora sabe que fue a mano', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo, publicador } = armar();
      await documentos.guardar(documento);
      await casoDeUso.alAceptarse(documento.id.toString());

      await casoDeUso.reenviar(ORIGEN);

      expect(correo.enviados).toHaveLength(2);
      expect(publicador.eventos.map((e) => [e.eventName, (e as unknown as { manual: boolean }).manual])).toEqual([
        ['dte.enviado-al-receptor', false],
        ['dte.enviado-al-receptor', true],
      ]);
    }));

  it('si el servicio de correo falla, queda anotado como fallo y no se publica nada', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo, publicador } = armar();
      correo.falla = true;
      await documentos.guardar(documento);

      const envio = await casoDeUso.alAceptarse(documento.id.toString());

      expect(envio?.estado).toBe('fallo');
      expect(envio?.motivo).toContain('el servicio de correo respondió 500');
      expect(publicador.eventos).toHaveLength(0);
    }));

  it('la nota de crédito a una empresa también sale', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ tipo: TipoDte.NOTA_CREDITO });
      await documentos.guardar(documento);

      await casoDeUso.alAceptarse(documento.id.toString());

      expect(correo.enviados).toHaveLength(1);
    }));

  it('la boleta no se manda: se entrega en papel', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ tipo: TipoDte.BOLETA });
      await documentos.guardar(documento);

      expect(await casoDeUso.alAceptarse(documento.id.toString())).toBeNull();
      await expect(casoDeUso.reenviar(ORIGEN)).rejects.toThrow(DocumentoSinEnvioAlClienteException);
      expect((await casoDeUso.consultar(ORIGEN))?.corresponde).toBe(false);
      expect(correo.enviados).toHaveLength(0);
    }));

  it('lo del consumidor final no se manda', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ rut: '66666666-6' });
      await documentos.guardar(documento);

      expect(await casoDeUso.alAceptarse(documento.id.toString())).toBeNull();
      expect(correo.enviados).toHaveLength(0);
    }));

  it('mientras el SII no la acepte no sale, ni sola ni a mano', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso, correo } = armar({ estado: EstadoDte.ENVIADO });
      await documentos.guardar(documento);

      expect(await casoDeUso.alAceptarse(documento.id.toString())).toBeNull();
      await expect(casoDeUso.reenviar(ORIGEN)).rejects.toThrow(DocumentoTodaviaNoAceptadoException);
      expect(correo.enviados).toHaveLength(0);
    }));

  it('un correo mal escrito se rechaza con un mensaje que dice cómo es', () =>
    enTenant(async () => {
      const { documentos, documento, casoDeUso } = armar();
      await documentos.guardar(documento);

      await expect(casoDeUso.reenviar(ORIGEN, { correo: 'dte arroba delsur' })).rejects.toThrow(
        CorreoDeIntercambioInvalidoException,
      );
    }));

  describe('el tope de reenvíos (F16 del 12-11, hallazgo F5.12 del ciclo fiscal)', () => {
    it('el sexto reenvío del mismo día no sale y dice por qué', () =>
      enTenant(async () => {
        const { documentos, documento, casoDeUso, correo, ficha } = armar();
        await documentos.guardar(documento);

        for (let i = 0; i < REENVIOS_POR_DIA; i++) await casoDeUso.reenviar(ORIGEN);
        await expect(casoDeUso.reenviar(ORIGEN, { correo: 'otro@delsur.cl' })).rejects.toThrow(
          DemasiadosReenviosAlClienteException,
        );

        expect(correo.enviados).toHaveLength(REENVIOS_POR_DIA);
        // El clic que se pasó no deja el correo nuevo en la ficha.
        expect(ficha.guardados).toEqual([]);
      }));

    it('al día siguiente (en Chile) se puede volver a mandar', () =>
      enTenant(async () => {
        const { documentos, envios, documento, casoDeUso, ficha, correo, publicador } = armar();
        await documentos.guardar(documento);
        for (let i = 0; i < REENVIOS_POR_DIA; i++) await casoDeUso.reenviar(ORIGEN);

        const manana = new EnviarDteAlReceptorUseCase(
          documentos,
          envios,
          ficha,
          new PaqueteFijo(),
          correo,
          publicador,
          () => new Date(AHORA.getTime() + 24 * 60 * 60 * 1000),
        );
        await manana.reenviar(ORIGEN);

        expect(correo.enviados).toHaveLength(REENVIOS_POR_DIA + 1);
      }));

    it('el envío automático al aceptarse no gasta reenvíos', () =>
      enTenant(async () => {
        const { documentos, documento, casoDeUso, correo } = armar();
        await documentos.guardar(documento);
        await casoDeUso.alAceptarse(documento.id.toString());

        for (let i = 0; i < REENVIOS_POR_DIA; i++) await casoDeUso.reenviar(ORIGEN);

        expect(correo.enviados).toHaveLength(REENVIOS_POR_DIA + 1);
      }));
  });
});
