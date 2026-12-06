// Los términos que la empresa acepta antes de entregar su Clave SII (Danilo, 06-12: "el cliente tiene que aceptar
// los términos de la subcapa"). El front los muestra tal cual salen de aquí, y el back exige la misma versión:
// así queda claro qué texto aceptó cada empresa. Si cambia el texto, cambia la versión.
// Es la versión para la hackatón: antes de usarlo con empresas que pagan, lo revisa un abogado (el SII trata la
// clave como personal; ver docs/financiamiento/roadmap-financiamiento-pyme.md).

export const TERMINOS_SII = {
  version: 'sii-2026-12-06',
  titulo: 'Conectar el SII de tu empresa',
  puntos: [
    'Tu Clave SII se manda una sola vez, por una conexión cifrada, a Fapro, el servicio que lee el SII por nosotros. Apta no la guarda ni la ve nadie del equipo; Fapro la guarda para seguir leyendo el SII.',
    'Con ella, Fapro lee del SII las ventas y compras, las boletas, los socios y representantes, la deuda con la Tesorería y la carpeta tributaria de tu empresa, y los sigue actualizando mientras la conexión esté activa.',
    'Usamos esos datos solo para armar tu informe financiero y la orientación sobre qué financistas calzan contigo.',
    'Los ves solo tú. Un banco o financista los recibe solo si tú le mandas la carpeta.',
    'Puedes cortar la conexión cuando quieras: escríbenos y la deshabilitamos en Fapro, o cambia tu Clave SII en el sitio del SII.',
    'Apta no presta plata ni promete un crédito: cada institución decide.',
  ],
} as const;
