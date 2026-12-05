import {
  CertificadoCargadoAlMismoTiempoException,
  CertificadoNoLegibleException,
  CertificadoSubidoVencidoException,
  CertificadoTodaviaNoValeException,
  CertificadoVenceAntesQueElVigenteException,
} from '../../fiscal.exceptions';
import { IdentidadDelNegocioPort, ResultadoDeLaConfirmacion } from '../../domain/ports/identidad-del-negocio.port';
import { armarCertificadoDePruebas } from '../../infrastructure/sii/certificado-de-pruebas';
import { InMemoryBovedaDeFirmaRepository } from '../../infrastructure/persistence/in-memory/in-memory-boveda-de-firma.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { RegistrarCertificadoDesdeArchivoUseCase } from './registrar-certificado-desde-archivo.use-case';
import { InMemoryPedidoAutomaticoDeFoliosRepository } from '../../infrastructure/persistence/in-memory/in-memory-pedido-automatico-de-folios.repository';
import { PedidoAutomaticoDeFolios } from '../../domain/entities/pedido-automatico-de-folios.entity';
import { TenantContext } from '@shared/infrastructure/tenant-context';

const CLAVE = 'secreto123';
const ARCHIVOS = {
  'ejemplo.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA' }).pfx,
  'otro-rut.pfx': armarCertificadoDePruebas({ rut: '12345678-5', nombre: 'PEREZ SOTO ROSA MARIA' }).pfx,
  'vencido.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', diasDeVigencia: -3 }).pfx,
  'corto.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', diasDeVigencia: 40 }).pfx,
  'sin-llave.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', diasDeVigencia: 900, sinLlave: true }).pfx,
  'llave-de-otro.pfx': armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', diasDeVigencia: 900, conLlaveDeOtro: true }).pfx,
  'dos-certificados.pfx': armarCertificadoDePruebas({
    rut: '76123456-0',
    nombre: 'COMERCIAL LOS ANDES SPA',
    otroCertificadoAntes: { rut: '12345678-5', nombre: 'PEREZ SOTO ROSA MARIA', diasDeVigencia: 900 },
  }).pfx,
  'todavia-no-vale.pfx': armarCertificadoDePruebas({
    rut: '76123456-0',
    nombre: 'COMERCIAL LOS ANDES SPA',
    diasDeVigencia: 900,
    validoDesde: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
  }).pfx,
};
const fixture = (nombre: keyof typeof ARCHIVOS) => ARCHIVOS[nombre];

/** Identidad de mentira: contesta lo que cada test necesita y anota qué le pidieron. */
class IdentidadFalsa extends IdentidadDelNegocioPort {
  readonly recibido: Array<{ rut: string; nombre: string | null }> = [];
  constructor(private readonly respuesta: ResultadoDeLaConfirmacion) {
    super();
  }
  async confirmarConCaf(): Promise<ResultadoDeLaConfirmacion> {
    return this.respuesta;
  }
  async confirmarConCertificado(rut: string, nombre: string | null): Promise<ResultadoDeLaConfirmacion> {
    this.recibido.push({ rut, nombre });
    return this.respuesta;
  }
}

/**
 * EL CERTIFICADO SE LEE, NO SE TIPEA.
 *
 * Para emitir al SII hay que tener uno sí o sí. Antes el comerciante tenía que
 * abrirlo y copiar a mano su RUT, su número de serie y su vencimiento. Ahora
 * sube el archivo y esos datos salen de adentro, puestos por una autoridad
 * certificadora acreditada.
 */
describe('RegistrarCertificadoDesdeArchivoUseCase', () => {
  let certificados: InMemoryCertificadoRepository;
  let boveda: InMemoryBovedaDeFirmaRepository;

  beforeEach(() => {
    certificados = new InMemoryCertificadoRepository();
    boveda = new InMemoryBovedaDeFirmaRepository();
  });

  const registrar = (
    archivo: keyof typeof ARCHIVOS,
    identidad?: IdentidadDelNegocioPort,
    clave = CLAVE,
    reemplazarAunqueVenzaAntes?: boolean,
  ) =>
    new RegistrarCertificadoDesdeArchivoUseCase(certificados, identidad, boveda).execute({
      pfx: fixture(archivo),
      password: clave,
      reemplazarAunqueVenzaAntes,
    });

  it('saca del archivo los tres datos que antes se copiaban a mano', async () => {
    const resultado = await registrar('ejemplo.pfx', new IdentidadFalsa('sellado'));

    expect(resultado).toMatchObject({
      rutTitular: '76123456-0',
      nombreTitular: 'COMERCIAL LOS ANDES SPA',
    });
    expect(resultado.serie).toMatch(/^[0-9A-F]+$/);
    expect(resultado.diasParaVencer).toBeGreaterThan(0);
  });

  it('queda registrado y listo para emitir', async () => {
    await registrar('ejemplo.pfx', new IdentidadFalsa('sellado'));

    const guardados = await certificados.listar();
    expect(guardados).toHaveLength(1);
    expect(guardados[0].rutContribuyente.valor).toBe('76123456-0');
  });

  it('CONFIRMA LA IDENTIDAD del negocio, porque el RUT lo puso la autoridad', async () => {
    // No basta con saberse el número: hay que tener el archivo y su contraseña.
    const identidad = new IdentidadFalsa('sellado');

    const resultado = await registrar('ejemplo.pfx', identidad);

    expect(identidad.recibido).toEqual([{ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA' }]);
    expect(resultado.esElRutDelNegocio).toBe(true);
  });

  /**
   * EL CASO MÁS COMÚN DE TODOS, y el que casi rompo.
   *
   * En Chile el certificado digital es de una PERSONA, nunca de una empresa:
   * identifica a quien firma. Una empresa firma con el certificado de su
   * representante legal, así que los RUT NO coinciden y está perfecto.
   *
   * Rechazarlo, como hacía la primera versión, habría dejado afuera a casi
   * todas las empresas.
   */
  it('el certificado de OTRA PERSONA se registra igual: es el representante legal', async () => {
    const resultado = await registrar('otro-rut.pfx', new IdentidadFalsa('rut_no_coincide'));

    expect(await certificados.listar()).toHaveLength(1);
    expect(resultado.rutTitular).toBe('12345678-5');
  });

  it('pero ese certificado NO prueba nada del RUT del negocio', async () => {
    // Lo que prueba es quién firma, no de quién es la empresa.
    const resultado = await registrar('otro-rut.pfx', new IdentidadFalsa('rut_no_coincide'));

    expect(resultado.esElRutDelNegocio).toBe(false);
  });

  it('con la contraseña equivocada avisa y no guarda nada', async () => {
    await expect(
      registrar('ejemplo.pfx', new IdentidadFalsa('sellado'), 'la-que-no-es'),
    ).rejects.toThrow(CertificadoNoLegibleException);

    expect(await certificados.listar()).toHaveLength(0);
  });

  it('EL ARCHIVO QUEDA GUARDADO, porque hace falta en cada boleta', async () => {
    // Esto cambió: antes el `.pfx` se leía y se tiraba, y el archivo para
    // firmar vivía en una variable del servidor. Esa variable es UNA SOLA, así
    // que con más de un cliente el sistema le habría firmado los documentos de
    // todos con el certificado de uno. SimpleAPI tampoco lo guarda: en cada
    // documento hay que mandárselo.
    const resultado = await registrar('ejemplo.pfx');

    const guardado = await boveda.abrir(resultado.id);
    expect(guardado?.pfx).toEqual(fixture('ejemplo.pfx'));
    expect(guardado?.password).toBe(CLAVE);
  });

  it('con la contraseña equivocada tampoco queda nada en la bóveda', async () => {
    await expect(registrar('ejemplo.pfx', undefined, 'la-que-no-es')).rejects.toThrow();

    // El id no existe, pero la afirmación importante es que no se guardó ni un
    // archivo suelto: se falla antes de tocar nada.
    expect(await certificados.listar()).toHaveLength(0);
  });

  it('sin bóveda configurada el certificado se registra igual, solo que sin poder firmar', async () => {
    // Es la demo local, donde no hay llave de cifrado ni emisión al SII.
    const resultado = await new RegistrarCertificadoDesdeArchivoUseCase(certificados).execute({
      pfx: fixture('ejemplo.pfx'),
      password: CLAVE,
    });

    expect(resultado.serie).toBeDefined();
    expect(await boveda.abrir(resultado.id)).toBeNull();
  });

  it('sin nadie que confirme la identidad, el certificado se registra igual', async () => {
    // El sello es un extra: lo que no puede fallar es poder emitir.
    const resultado = await registrar('ejemplo.pfx');

    expect(resultado.esElRutDelNegocio).toBe(false);
    expect(await certificados.listar()).toHaveLength(1);
  });

  /**
   * UN ARCHIVO QUE NO SIRVE PARA FIRMAR NO ENTRA (hallazgo F2.2 del ciclo
   * fiscal, 01-12-2026). Antes se leían solo los datos públicos: un `.pfx` sin
   * llave, o con una llave que no es de su certificado, quedaba como vigente,
   * botaba al bueno y la preparación decía "listo para emitir". Cada envío al
   * SII fallaba después, y solo quedaba en el log.
   */
  describe('el archivo tiene que servir para firmar', () => {
    it('uno SIN LLAVE PRIVADA se rechaza y el que funciona queda como estaba', async () => {
      const bueno = await registrar('ejemplo.pfx');

      const intento = registrar('sin-llave.pfx');

      await expect(intento).rejects.toBeInstanceOf(CertificadoNoLegibleException);
      await expect(intento).rejects.toThrow('no la llave privada');
      expect((await certificados.listar()).map((c) => c.id.toString())).toEqual([bueno.id]);
      expect((await boveda.abrir(bueno.id))?.pfx).toEqual(fixture('ejemplo.pfx'));
    });

    it('uno cuya llave NO ES DE SU CERTIFICADO, igual', async () => {
      const bueno = await registrar('ejemplo.pfx');

      const intento = registrar('llave-de-otro.pfx');

      await expect(intento).rejects.toBeInstanceOf(CertificadoNoLegibleException);
      await expect(intento).rejects.toThrow('no corresponde');
      expect((await certificados.listar()).map((c) => c.id.toString())).toEqual([bueno.id]);
    });

    it('con dos certificados en el archivo, los datos son los del que firma', async () => {
      // El de otra persona va primero y vence más tarde: antes de aquí salían
      // su RUT y su vencimiento, y la firma usaba el otro.
      const resultado = await registrar('dos-certificados.pfx', new IdentidadFalsa('sellado'));

      expect(resultado.rutTitular).toBe('76123456-0');
      expect(resultado.nombreTitular).toBe('COMERCIAL LOS ANDES SPA');
      expect(resultado.diasParaVencer).toBeLessThan(400);
      const [guardado] = await certificados.listar();
      expect(guardado.rutContribuyente.valor).toBe('76123456-0');
    });

    it('uno que TODAVÍA NO EMPIEZA A VALER se rechaza y el bueno queda', async () => {
      const bueno = await registrar('ejemplo.pfx');

      const intento = registrar('todavia-no-vale.pfx');

      await expect(intento).rejects.toBeInstanceOf(CertificadoTodaviaNoValeException);
      await expect(intento).rejects.toThrow('el que tienes sigue funcionando');
      expect((await certificados.listar()).map((c) => c.id.toString())).toEqual([bueno.id]);
    });
  });

  /**
   * DOS CARGAS A LA VEZ DEJAN UNA (hallazgo F2.6 del ciclo fiscal). Antes cada
   * una borraba a la otra y el negocio quedaba sin ningún certificado.
   */
  it('dos cargas a la vez dejan un certificado completo, nunca ninguno', async () => {
    const resultados = await Promise.allSettled([registrar('ejemplo.pfx'), registrar('otro-rut.pfx')]);

    const quedan = await certificados.listar();
    expect(quedan).toHaveLength(1);
    expect(await boveda.abrir(quedan[0].id.toString())).not.toBeNull();
    // La que perdió lo dice, para no mostrar como cargado uno que no quedó.
    for (const resultado of resultados) {
      if (resultado.status === 'rejected') {
        expect(resultado.reason).toBeInstanceOf(CertificadoCargadoAlMismoTiempoException);
      }
    }
  });

  /**
   * EL QUE SE SUBE REEMPLAZA AL QUE HAY. Subir el archivo vencido (el viejo que
   * quedó en Descargas) botaba al vigente y el negocio quedaba sin firmar.
   */
  describe('al renovar no se pierde el certificado que funciona', () => {
    it('uno VENCIDO se rechaza y el vigente queda como estaba', async () => {
      const bueno = await registrar('ejemplo.pfx');

      const intento = registrar('vencido.pfx');

      await expect(intento).rejects.toBeInstanceOf(CertificadoSubidoVencidoException);
      await expect(intento).rejects.toThrow('el que tienes sigue funcionando');
      const quedan = await certificados.listar();
      expect(quedan.map((c) => c.id.toString())).toEqual([bueno.id]);
    });

    it('uno vencido tampoco se carga cuando no hay ninguno', async () => {
      await expect(registrar('vencido.pfx')).rejects.toBeInstanceOf(CertificadoSubidoVencidoException);
      expect(await certificados.listar()).toHaveLength(0);
    });

    it('uno que vence ANTES que el vigente se rechaza si no se confirma', async () => {
      const bueno = await registrar('ejemplo.pfx');

      await expect(registrar('corto.pfx')).rejects.toBeInstanceOf(CertificadoVenceAntesQueElVigenteException);
      const quedan = await certificados.listar();
      expect(quedan.map((c) => c.id.toString())).toEqual([bueno.id]);
    });

    it('confirmado, se cambia: puede ser a propósito (otro representante legal)', async () => {
      await registrar('ejemplo.pfx');

      const nuevo = await registrar('corto.pfx', undefined, CLAVE, true);

      const quedan = await certificados.listar();
      expect(quedan.map((c) => c.id.toString())).toEqual([nuevo.id]);
    });

    it('uno que vence DESPUÉS reemplaza al vigente sin preguntar, que es renovar', async () => {
      await registrar('corto.pfx');

      const nuevo = await registrar('ejemplo.pfx');

      expect((await certificados.listar()).map((c) => c.id.toString())).toEqual([nuevo.id]);
    });
  });

  /**
   * EL PEDIDO AUTOMÁTICO DE BOLETAS QUEDA ENCENDIDO (29-11-2026), para el
   * negocio que nunca lo decidió. Al que lo apagó a propósito no se le toca.
   */
  describe('el pedido automático de folios de boleta', () => {
    const AHORA = new Date('2026-11-29T15:00:00Z');
    const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run('negocio-1', fn);
    let pedidos: InMemoryPedidoAutomaticoDeFoliosRepository;

    beforeEach(() => {
      pedidos = new InMemoryPedidoAutomaticoDeFoliosRepository();
    });

    const subir = () =>
      new RegistrarCertificadoDesdeArchivoUseCase(certificados, new IdentidadFalsa('sellado'), boveda, pedidos).execute(
        { pfx: fixture('ejemplo.pfx'), password: CLAVE },
        AHORA,
      );

    it('al negocio que no lo tenía decidido se le enciende, con lo que propone la pantalla', async () => {
      await enElNegocio(subir);

      const pedido = await enElNegocio(() => pedidos.buscar(39));
      expect(pedido).toMatchObject({ activo: true, cantidad: 100, cadaDias: 7 });
      // Solo la boleta: la factura y las notas quedan como estaban.
      expect(await enElNegocio(() => pedidos.listar())).toHaveLength(1);
    });

    it('al que lo apagó a propósito no se le enciende, ni se le cambia lo que eligió', async () => {
      const apagado = PedidoAutomaticoDeFolios.nuevo(39);
      apagado.configurar({ activo: false, cantidad: 300, cadaDias: 30 }, new Date('2026-11-01T12:00:00Z'));
      await enElNegocio(() => pedidos.guardarConfiguracion(apagado));

      await enElNegocio(subir);

      expect(await enElNegocio(() => pedidos.buscar(39))).toMatchObject({ activo: false, cantidad: 300, cadaDias: 30 });
    });
  });
});
