import { correoDeBienvenida, correoDeNegocioNuevo, correoDeRecuperacion, correoDeVerificacion } from './plantillas-de-correo';

/**
 * TODO LO QUE ENTRA AL HTML DE UN CORREO VA ESCAPADO: el nombre del negocio y
 * el usuario los escribe el cliente, y los enlaces llevan datos suyos.
 *
 * Una comilla en un enlace lo sacaba del `href` para meter atributos propios;
 * un `<script>` en el usuario era HTML vivo en la bandeja del dueño.
 */
describe('plantillas de correo', () => {
  const MALICIOSO = `"><img src=x onerror=alert(1)>'`;
  const ENLACE_RARO = `https://elsol.higestio.com/nueva-clave?t=abc" onclick="robar()`;

  const correos = [
    correoDeRecuperacion({ para: 'a@b.cl', nombreNegocio: MALICIOSO, usuario: MALICIOSO, enlace: ENLACE_RARO }),
    correoDeVerificacion({ para: 'a@b.cl', nombreNegocio: MALICIOSO, usuario: MALICIOSO, enlace: ENLACE_RARO }),
    correoDeBienvenida({
      para: 'a@b.cl',
      nombreNegocio: MALICIOSO,
      usuario: MALICIOSO,
      direccion: ENLACE_RARO,
      enlaceParaConfirmar: ENLACE_RARO,
    }),
    correoDeNegocioNuevo({
      para: 'a@b.cl',
      nombre: MALICIOSO,
      subdominio: 'elsol',
      rubro: MALICIOSO,
      plan: 'inicio',
      correoDelDueno: MALICIOSO,
      conGoogle: false,
    }),
  ];

  it.each(correos.map((c) => [c.asunto, c.html]))('"%s" no deja HTML ni atributos sueltos', (_asunto, html) => {
    expect(html).not.toContain('<img');
    expect(html).not.toContain('" onclick="');
    expect(html).not.toMatch(/onerror=alert\(1\)>'/);
    expect(html).toContain('&quot;');
  });

  it('el enlace sigue funcionando: lo que no hay que escapar queda igual', () => {
    const normal = correoDeRecuperacion({
      para: 'a@b.cl',
      nombreNegocio: 'Botillería El Sol',
      usuario: 'rosa',
      enlace: 'https://elsol.higestio.com/nueva-clave?t=abc123',
    });
    expect(normal.html).toContain('href="https://elsol.higestio.com/nueva-clave?t=abc123"');
    expect(normal.texto).toContain('https://elsol.higestio.com/nueva-clave?t=abc123');
  });
});
