import { GoneException } from '@nestjs/common';
import { FiscalAdminController } from './fiscal-admin.controller';
import { SolicitarCafDto } from './dto/solicitar-caf.dto';
import { CargarCafManualDto } from './dto/cargar-caf-manual.dto';
import { RegistrarCertificadoDto } from './dto/registrar-certificado.dto';

// Stub genérico: alcanza con un `execute` espiable, no hace falta instanciar
// los casos de uso reales (no hay lógica de dominio que testear acá, solo la
// traducción HTTP -> caso de uso que hace el controller).
const stubUseCase = () => ({ execute: jest.fn() });

describe('FiscalAdminController', () => {
  const construirController = () => {
    const solicitarCaf = stubUseCase();
    const registrarCertificado = stubUseCase();
    const consultarFolios = stubUseCase();
    const cargarCafManual = stubUseCase();
    const certificadoDesdeArchivo = stubUseCase();
    const consultarCertificado = stubUseCase();
    const controller = new FiscalAdminController(
      solicitarCaf as any,
      registrarCertificado as any,
      consultarFolios as any,
      cargarCafManual as any,
      certificadoDesdeArchivo as any,
      consultarCertificado as any,
    );
    return {
      controller,
      solicitarCaf,
      registrarCertificado,
      consultarFolios,
      cargarCafManual,
      consultarCertificado,
      certificadoDesdeArchivo,
    };
  };

  describe('pedirCaf', () => {
    it('traduce tipoDte y cantidad del DTO a tipoDteCodigo/cantidad del caso de uso', async () => {
      const { controller, solicitarCaf } = construirController();
      solicitarCaf.execute.mockResolvedValue('caf-id-1');
      const dto: SolicitarCafDto = { tipoDte: 33, cantidad: 100 };

      const resultado = await controller.pedirCaf(dto);

      expect(solicitarCaf.execute).toHaveBeenCalledWith({ tipoDteCodigo: 33, cantidad: 100 });
      expect(resultado).toEqual({ id: 'caf-id-1' });
    });
  });

  describe('cargarCafManualEndpoint', () => {
    it('pasa xml y tipoDte del DTO tal cual al caso de uso (xml, tipo)', async () => {
      const { controller, cargarCafManual } = construirController();
      const dto: CargarCafManualDto = { xml: '<AUTORIZACION>...</AUTORIZACION>', tipoDte: 39 };

      const resultado = await controller.cargarCafManualEndpoint(dto);

      expect(cargarCafManual.execute).toHaveBeenCalledWith(dto.xml, dto.tipoDte, expect.any(Date));
      expect(resultado).toEqual({ success: true });
    });
  });

  describe('verFolios', () => {
    it('delega en ConsultarFoliosUseCase sin transformar nada', async () => {
      const { controller, consultarFolios } = construirController();
      consultarFolios.execute.mockResolvedValue([{ tipoDte: 33, disponibles: 50 }]);

      const resultado = await controller.verFolios();

      expect(consultarFolios.execute).toHaveBeenCalledWith();
      expect(resultado).toEqual([{ tipoDte: 33, disponibles: 50 }]);
    });
  });

  describe('guardarCertificado', () => {
    it('traduce rutContribuyente, serie y notValidAfter del DTO al input del caso de uso', async () => {
      const { controller, registrarCertificado } = construirController();
      registrarCertificado.execute.mockResolvedValue('cert-id-1');
      const dto: RegistrarCertificadoDto = {
        rutContribuyente: '76123456-0',
        serie: '123456789',
        notValidAfter: new Date('2027-07-19T00:00:00.000Z'),
      };

      const resultado = await controller.guardarCertificado(dto);

      expect(registrarCertificado.execute).toHaveBeenCalledWith({
        rutContribuyente: dto.rutContribuyente,
        serie: dto.serie,
        notValidAfter: dto.notValidAfter,
      });
      expect(resultado).toEqual({ id: 'cert-id-1' });
    });

    /**
     * Emitiendo de verdad ya no se registra a mano (hallazgo F2.4 del ciclo
     * fiscal, 01-12-2026): esa fila no tiene archivo, no firma, y se mostraba
     * como "el certificado". La pantalla carga el archivo.
     */
    it.each(['propio', 'simpleapi'])('con FISCAL_MODO=%s responde 410 y no registra nada', async (modo) => {
      const { controller, registrarCertificado } = construirController();
      const antes = process.env.FISCAL_MODO;
      process.env.FISCAL_MODO = modo;
      try {
        const intento = controller.guardarCertificado({
          rutContribuyente: '76123456-0',
          serie: '123456789',
          notValidAfter: new Date('2027-07-19T00:00:00.000Z'),
        });

        await expect(intento).rejects.toBeInstanceOf(GoneException);
        await expect(intento).rejects.toMatchObject({
          response: { code: 'CERTIFICADO_SE_CARGA_CON_EL_ARCHIVO' },
        });
        expect(registrarCertificado.execute).not.toHaveBeenCalled();
      } finally {
        if (antes === undefined) {
          delete process.env.FISCAL_MODO;
        } else {
          process.env.FISCAL_MODO = antes;
        }
      }
    });
  });

  describe('leerCertificado', () => {
    it('decodifica el archivo y le pasa los bytes al caso de uso', async () => {
      // El front manda el .pfx en base64 porque es un binario que viaja en
      // JSON; el caso de uso trabaja con los bytes.
      const { controller, certificadoDesdeArchivo } = construirController();
      certificadoDesdeArchivo.execute.mockResolvedValue({ rutTitular: '76123456-0' });

      await controller.leerCertificado({
        pfxBase64: Buffer.from('bytes-del-pfx').toString('base64'),
        password: 'la-clave',
      });

      const [argumento] = certificadoDesdeArchivo.execute.mock.calls[0];
      expect(argumento.pfx.toString()).toBe('bytes-del-pfx');
      expect(argumento.password).toBe('la-clave');
    });
  });
});
