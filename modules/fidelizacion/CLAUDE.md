# Módulo: fidelizacion

Claude Code carga este archivo cuando trabajas dentro de esta carpeta.

- **Dueño**: Danilo
- **Qué hace** (1 frase): tarjeta de sellos, costumbres de cada cliente, ofertas y panel del dueño; es LoyalGrowth reciclado entero, como una parte más del sistema y no como producto aparte (D-009).
- **Origen**: `HiGestioSaaS/higestio-fidelizacion` main `41b5825`, copiado sin historial ni `docs/`.
- **Estado**: real, corre en local con el negocio de prueba `cafe-demo`. La gestión todavía no le manda las ventas: eso es trabajo nuevo.

## Lo que expone
API en `http://localhost:4600` (Express). Las rutas `/v1/*` piden la cabecera `x-api-key` de una conexión.

| Ruta | Para qué |
|---|---|
| `POST /v1/ventas` | Carga una venta: suma sellos; la misma venta (`externo_id`) no suma dos veces; con `anulada: true` devuelve los sellos |
| `POST /v1/clientes` | Inscribe a un cliente (`nombre`, `telefono`, `correo`) y responde su `id_tarjeta` |
| `GET /v1/dashboard` | Fieles de ayer, los que se van, mejores clientes, productos y horarios |
| `/v1/ofertas`, `POST /v1/avisos` | Ofertas del día y avisos (permiso de marketing, máx. 2 por semana, 10% de control) |
| `GET /tarjeta/:token` | La tarjeta del cliente por link (sin wallets) |
| `/panel/<negocio>` | Panel y caja del local |

## Correrlo
```bash
cd modules/fidelizacion
cp .env.example .env   # DATABASE_URL=postgres://gestio:gestio_dev@localhost:5434/fidelizacion, SESSION_SECRET propio, PROCESOS=apagados
npm ci && npm run migrar && npm run sembrar   # sembrar imprime la clave y las llaves UNA vez: guardarlas fuera del repo
npm run dev                                   # http://localhost:4600/entrar
```

## Depende de
- Módulos: `gestion` (cuando se conecte, le mandará cada venta a `/v1/ventas`).
- Sistemas externos: Apple y Google Wallet (sin cuentas todavía), Resend (sin llave: el link de la tarjeta no sale por correo), Fudo y Toteat (no se usan).

## Mock
- `PROCESOS=apagados` detiene los procesos que corren solos (avisos, costumbres, cumpleaños).
- Sin wallets ni correo la tarjeta igual funciona por su link.

## Reglas locales
- Usa la misma base de Postgres que la gestión (`hack-postgres`, puerto 5434), en su propia base `fidelizacion`.
- No importar código de `gestion`: se hablan por HTTP.
