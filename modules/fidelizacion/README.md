# Fidelización

Tarjeta de sellos en la wallet del teléfono, para negocios de comida. La cajera o el garzón inscribe al cliente; al pagar da su ID y el sello se carga solo. El plan técnico está en un Claude Doc aparte.

## Levantar en local

```bash
docker compose up -d
npm install
cp .env.example .env   # completar SESSION_SECRET
npm run sembrar        # negocio de prueba; imprime clave y llaves una sola vez
npm run dev
```

- Inscripción: `POST /v1/clientes` o desde `/panel/cafe-demo/caja`
- Panel y caja: `/panel/cafe-demo`
- Pruebas: crear la base `fidelizacion_test` y correr `npm test`

## Mandar ventas

`POST /v1/ventas` con el encabezado `x-api-key`. Cada llave pertenece a una conexión, y su tipo define el formato que se espera. Reenviar una venta no suma de nuevo; reenviarla con `anulada: true` devuelve sus sellos.

```json
{
  "externo_id": "boleta-123",
  "fecha": "2026-11-10T12:00:00-03:00",
  "total": 3200,
  "canal": "salon",
  "medio_pago": "débito",
  "local": "Centro",
  "codigo_cliente": "482135",
  "items": [{ "sku": "L1", "nombre": "Latte", "categoria": "Cafetería", "cantidad": 1, "precio_unitario": 3200, "total": 3200 }]
}
```

| Conexión | Cómo llegan las ventas | Formato |
| --- | --- | --- |
| `generica` | La API | El de arriba |
| `fudo` | `tsx --env-file=.env src/traer.ts <conexión> <desde> <hasta>` | API de Fudo |
| `toteat` | Mismo comando | API de Toteat, hasta 15 días por consulta |

Si no se digitó el ID al cobrar, la venta entra sin cliente y se liga en `/panel/<negocio>/caja`.

## Avisos y datos del dueño

El servicio corre solo sus procesos: cada minuto despacha avisos y busca a quien suele venir pronto; cada noche recalcula costumbres y programa vencimientos y cumpleaños; cada mañana reescribe el texto que el teléfono muestra al pasar cerca. Con `PROCESOS=apagados` no corren.

| Ruta | Para qué |
| --- | --- |
| `GET /v1/dashboard` | Fieles de ayer, los que se van, mejores clientes, productos, horarios y lo que vendieron los avisos |
| `GET`, `POST /v1/ofertas`, `DELETE /v1/ofertas/{id}` | Ofertas del día: `{ "titulo", "producto"?, "para": "todos" \| "fieles" \| "se_van" }` |
| `PUT /v1/ubicaciones` | Hasta 10 locales con latitud y longitud |
| `GET`, `PATCH /v1/configuracion` | Cliente fiel, aviso de cada sello y regalo de cumpleaños |
| `POST /v1/avisos` | Aviso manual a un `id_tarjeta` o a un `segmento` |

Reglas: las ofertas piden permiso de marketing, no llegan al grupo de control (10% al azar) y tienen tope de 2 por semana. Los avisos de sellos, premios, vencimientos y cumpleaños no cuentan para el tope. Si Apple o Google fallan, el aviso se reintenta hasta 5 veces.

## Entrar con Google

Con `GOOGLE_CLIENT_ID` aparece el botón en entrar, crear cuenta e invitación, y en Tu cuenta se vincula o desvincula. Google no crea personas en un local: entra quien ya tiene usuario con ese correo (y queda vinculado) o quien vinculó esa cuenta de Google. Cada botón lleva un nonce de un solo uso.

## Activar las wallets

Los botones aparecen cuando están las variables de `.env.example`.

- **Apple:** certificado Pass Type ID de una cuenta Apple Developer. La actualización automática exige `BASE_URL` con https.
- **Google:** cuenta emisora en Google Wallet y una cuenta de servicio autorizada.
