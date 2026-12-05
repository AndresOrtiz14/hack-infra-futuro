---
name: pagos-payku
description: Integrar cobros con Payku (pasarela de pagos chilena) desde un agente o backend - crear transacciones y links de pago, recibir el urlnotify, verificar el estado, firmar con el header Sign (HMAC-SHA256), suscripciones, anulaciones y payouts desde la wallet, en sandbox. Úsala cuando se hable de Payku, de cobrar, de links de pago, de que un agente de voz o chat cobre, del track de Payku o de mover plata con un agente.
---

# Pagos con Payku

Documentación completa (oficial, generada desde su OpenAPI v2.1.01) en
`docs/referencias/payku-docs-oficial-es.md` (366 KB: **no la leas entera**; busca la sección con `grep -n "^### " docs/referencias/payku-docs-oficial-es.md`). Chile va de la línea 3 a la ~7786; después vienen Perú y Venezuela.
Fuente viva: https://docs.payku.com · Postman con la firma ya calculada: https://docs.payku.com/postman/payku-cl-es.postman_collection.json

## Lo esencial

| | |
|---|---|
| Producción | `https://app.payku.cl/api` |
| Sandbox | `https://des.payku.cl/api` (cuenta de pruebas en https://des.payku.cl) |
| Auth | `Authorization: Bearer <TOKEN_PUBLICO>` en todo request |
| Firma | Header `Sign` = HMAC-SHA256 con el **token privado**. Obligatoria en suscripciones, anulaciones, mall y pagos a terceros (wallet/payout). El token privado **nunca** viaja |
| Errores | **Muchos errores llegan con HTTP 200.** Revisar siempre `status` en el JSON: `success`, `pending`, `failed`... |

Variables de entorno: `PAYKU_BASE_URL`, `PAYKU_TOKEN_PUBLICO`, `PAYKU_TOKEN_PRIVADO`. Nunca en el repo ni en el prompt de un agente.

## Cobrar: crear transacción → link de pago

`POST /api/transaction`

```ts
const r = await fetch(`${process.env.PAYKU_BASE_URL}/transaction`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.PAYKU_TOKEN_PUBLICO}` },
  body: JSON.stringify({
    email: 'cliente@ejemplo.cl',
    order: crypto.randomUUID().slice(0, 36),      // máx. 40 caracteres, único por cobro (idempotencia propia)
    subject: 'Abono limpieza de vidrios',
    amount: 25000,                                 // entero, CLP
    currency: 'CLP',
    payment: 99,                                   // 99 = todos los medios; 1 Webpay, 9 Mach, 23 Tenpo, 31 Google/Apple Pay...
    urlreturn: 'https://tu-app/pagado?orden=...',
    urlnotify: 'https://tu-app/payku/notify',      // tiene que ser pública (túnel en local)
    additional_parameters: { order_ext: 'id-interno-123' },
  }),
});
const t = await r.json(); // { status: 'pending', id: 'trx3b4d...', url: 'https://.../url_de_pago' }
if (t.status === 'failed') throw new Error(t.message_error);
```

El `url` es el link de pago: se manda por SMS, WhatsApp o correo. `expired` (opcional, `"YYYY-MM-DD HH:mm:ss"` hora de Santiago, > 5 min) exige `urlreturn`.
Detalle de campos: sección «### Crear transacción» (~línea 338).

## Confirmar el pago

1. Payku hace `POST` a tu `urlnotify` con `{ transaction_id, payment_key, transaction_key, verification_key, order, status }`.
2. **No confíes en ese POST**: con el `id` de la transacción llama `GET /api/transaction/{id}` y usa el `status` que devuelve la API (`register`, `pending`, `success`, `rejected`...).
3. Procesa cada `order` una sola vez (guarda las ya procesadas): Payku puede reintentar.
4. Responde 200 rápido y haz el trabajo pesado después.

## La firma `Sign` (HMAC-SHA256)

Se concatena el path URL-encodeado + `&` + los parámetros del body ordenados alfabéticamente por key en formato `key=value` URL-encodeado, **excluyendo** los valores que son objetos o arreglos. Se firma con el token privado.

```ts
import { createHmac } from 'node:crypto';

export function firmaPayku(path: string, body: Record<string, unknown>, tokenPrivado: string): string {
  const planos = Object.keys(body).sort()
    .filter((k) => body[k] === null || typeof body[k] !== 'object')
    .map((k) => [k, String(body[k])] as [string, string]);
  const concat = encodeURIComponent(path) + '&' + new URLSearchParams(planos).toString();
  return createHmac('sha256', tokenPrivado).update(concat).digest('hex');
}
// headers: { Authorization: `Bearer ${publico}`, Sign: firmaPayku('/api/suclient', body, privado) }
```

**Probada** (05-12-2026) contra el ejemplo oficial (sección «## Firma», ~línea 50): path `/api/suclient`, token `fe551abcef62fcf002dc598922e68f0a` y su body de ejemplo dan `c9c86202b1246f6ebeb080d08b3b99a22d36d0e8cffb7fd4e65af0fea4dd12bb`, igual que la doc. Los espacios van como `+` (lo que hace `URLSearchParams`); con `%20` la firma NO calza.

## Pruebas en sandbox

Tarjetas (sección «## Tarjetas de prueba», ~línea 272): VISA `4051 8856 0044 6623` CVV 123 → aprobada · MASTERCARD `5186 0595 5959 0568` → rechazada · Redcompra `4051 8842 3993 7763` → aprobada. Si pide RUT y clave: `11.111.111-1` / `123`.

## Otras áreas (buscar la sección en la referencia)

- **Anulación** (`## Anulación`, firma) · **Suscripción** y **Suscripción de consumo** (clientes, planes, cobros recurrentes, callbacks `urlnotifypayment`) · **Wallet**: saldo, movimientos, **pagos a terceros** (`POST /api/wallet/payout`, firma) · **Escrow** (retener y liberar) · **Marketplace** y **Mall** · **Conciliación** · **Bancos** y **Métodos de pago**.

## Si un agente va a mover plata (lo que distingue un demo serio)

- El agente **nunca** pide ni repite datos de tarjeta por voz o chat: genera un link de Payku y lo envía. Eso deja el PCI en Payku.
- Herramientas separadas por riesgo: `crear_link_de_pago` (bajo) vs `anular` / `pagar_a_tercero` (alto → aprobación humana explícita antes de ejecutar).
- Límites duros en código, no en el prompt: monto máximo por operación y por día, lista de destinatarios permitidos.
- Idempotencia: `order` único por intención de cobro; si el agente reintenta, se reutiliza el mismo `order`.
- Log de auditoría visible en la demo: quién pidió, qué herramienta, con qué argumentos, qué respondió Payku.
- Modo `dry-run` que muestra lo que haría sin llamar a Payku.
