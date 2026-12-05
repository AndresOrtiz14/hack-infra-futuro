import { ArchivoCaf, ArchivoCafInvalidoException } from './archivo-caf.vo';

describe('ArchivoCaf', () => {
  it('se crea correctamente con contenido XML', () => {
    const caf = ArchivoCaf.crear({ contenidoXml: '<xml></xml>' });
    expect(caf.contenidoXml).toBe('<xml></xml>');
  });

  it('lanza ArchivoCafInvalidoException si el contenido está vacío', () => {
    expect(() => ArchivoCaf.crear({ contenidoXml: '' })).toThrow(ArchivoCafInvalidoException);
    expect(() => ArchivoCaf.crear({ contenidoXml: '   ' })).toThrow(ArchivoCafInvalidoException);
  });
});
