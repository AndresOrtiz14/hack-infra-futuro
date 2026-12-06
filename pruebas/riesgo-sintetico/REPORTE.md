# Pruebas del modelo de riesgo de Marco con pymes sintéticas

Fecha: domingo 6-dic, ~04:15 Santiago. Modelo probado: `modules/riesgo` v0.4.0, tal como está en `main` (commit 54779be, que ya trae la rama `Marco`). **No se cambió nada dentro de `modules/riesgo` ni `demo/fixtures/pymes`.**

## Cómo repetirlo (1 segundo)
```
python3 pruebas/riesgo-sintetico/generar.py      # 30 pymes ficticias -> pruebas/riesgo-sintetico/pymes/ (no se sube, se regenera)
python3 pruebas/riesgo-sintetico/probar.py       # corre el modelo y escribe resultados.json
python3 pruebas/riesgo-sintetico/propiedades.py  # determinismo, monotonía y 200 pymes al azar -> propiedades.json
python3 -m unittest discover -s modules/riesgo/tests   # los 112 tests de Marco: pasan
```
El dataset usa la misma forma de Payku, Fapro (SII), ERP, Croma, KYC y declaración que `generar_panaderia.py`. Cada pyme es la "ferretería sana" con **una sola perilla cambiada**, para saber exactamente qué mueve el puntaje. `casos.json` dice qué esperaría un analista humano de cada una.

## Resumen
- **Corre y no se cae.** 30 casos diseñados + 200 pymes al azar con datos absurdos (ventas 0, plazo 1 mes, margen negativo, deuda 100 M, fuentes caídas): 0 caídas. Mismo dato, mismo resultado. Rápido (menos de 0,1 s por pyme).
- **Detecta bien cada alerta por separado.** T1 a T12 se encienden en el caso que las provoca y explican con números ("ERP / SII = 1,45", "DSCR = 0,06…"). Las compuertas G1 (identidad), G3 (historia) funcionan.
- **Problema: casi todo sale amarillo y casi nada sale rojo por números.** 23 de 30 amarillos, 2 verdes y 5 rojos, y los 5 rojos son solo por compuertas. Una pyme que pide 80 M vendiendo 6 M (la cuota es 17 veces lo que le queda al mes) saca 81,7/100, PD 1,1 % y amarillo.
- **Problema: cualquier "explicación" en la entrevista lo vuelve verde.** Con la respuesta `explicada` (aunque el resumen esté vacío) la pyme que no puede pagar la cuota y la que pierde plata quedan en **verde**.
- 23/30 casos coinciden con lo que diría un analista.

## Tabla (antes de la entrevista)
| Pyme | Qué tiene | Modelo | Esperado |
|---|---|---|---|
| ferreteria-el-perno | sana | amarillo 91,2 (T5 por diciembre) | verde |
| clinica-dental-sonrisa | sana, buen margen | amarillo 90,3 (T5) | verde |
| distribuidora-los-andes | sana, grande, con hipoteca | verde 91,3 | verde |
| cafeteria-carla | ERP dice 8 M, SII y Payku 5,5 M | amarillo 93,8 (T2) | amarillo |
| taller / constructora / restaurante / imprenta / boutique / botillería / verdulería | una alerta cada uno (T9, T8, T6, T7, T4, T3, T1) | amarillo 83–89, alerta correcta | amarillo |
| socio-sancionado-40 | socio con 40 % sancionado por la CMF | **amarillo 83,7** | rojo |
| pide-demasiado | DSCR 0,06 | **amarillo 81,7** | rojo |
| margen-negativo | compra más de lo que vende, DSCR −12,8 | **amarillo 73,2** | rojo |
| sin-socios-visibles | SpA sin socios en el SII | **amarillo 91,3**, pasa G2 | rojo / falta dato |
| kyc-fallido, representante-no-vigente, empresa-nueva, ventas-cero, fapro-caído | compuerta | rojo | rojo |
| borde-socio-sancionado-12 | el "wow" del demo | amarillo 84,3, solo por T5 | no verde |
| borde-homonimo | sanción de nombre parecido | verde 92,8, con aviso "posible" | bien |
| borde-sin-monto, monto 0, plazo 1 mes, sin Payku | datos raros | amarillo, sin caerse | bien |

## Qué debería arreglar Marco (por prioridad para el demo)
1. **El semáforo rojo casi no existe fuera de las compuertas.** Hoy rojo = compuerta caída o tramo alto (global < 50), y el global casi nunca baja de 70 porque T10 (DSCR) solo resta ~10 puntos en un área. Propuesta: rojo directo si DSCR < 1 (o < 0,8) o si el flujo antes de la deuda es negativo, igual que una compuerta.
2. **La entrevista "explicada" no debería dar verde sobre un número duro.** T10 (no alcanza para la cuota) y T13 no se arreglan con palabras: con `explicada` deberían quedar amarillos salvo `dato_aportado` que recalcule el DSCR. Hoy la etiqueta la pone el agente de voz (un LLM), así que el modelo confía 100 % en él.
3. **Socio sancionado por la CMF no es una alerta.** Solo aparece en el informe y baja el área de socios a 67,9, pero el global sigue en 84 y no genera pregunta para la entrevista. Para el "wow" del demo (Inversiones Del Sur 12 %) conviene un disparador nuevo (T14 "socio sancionado") con severidad alta, que el agente pregunte. Con 40 % o más, rojo.
4. **T5 (mes atípico) salta en pymes sanas por diciembre.** Con estacionalidad normal (+20 % en Navidad, ±4 % de ruido) marca 1–2 meses en 16 de 30 pymes y le quita el verde a la ferretería sana. Sugerencia: comparar contra el mismo mes del año anterior o subir el umbral a 4 MAD.
5. **La mentira de Carla casi no cuesta.** Si contradice T2 baja solo 0,2 puntos (93,8 → 93,6) y pasa el filtro. Además, lo que Carla dice en voz ("vendo 8 M") no entra al modelo: solo se detecta si su ERP también lo dice. Si el guion muestra "dice 8 M, Payku 5,5 M", Danilo tiene que mandar ese dato como `contradicha` de alguna fila, o Marco agregar `ventas_declaradas_entrevista` y un cruce con Payku.
6. Menores: una SpA con lista de socios vacía pasa G2 (pensado para EIRL, pero una SpA siempre tiene accionistas); pedir más plata deja el global fijo pasado cierto punto (80 M y 160 M dan igual 80,1); con más ventas el global baja levemente (3 M → 90,4, 24 M → 89,6).

## Lo que no se probó
- APIs reales (Payku, Fapro, Croma): todo con mocks, igual que el modelo hoy.
- Sentencias del PJUD (el generador las soporta, pero ningún caso las usa).
- El contrato con Danilo (`shared/CONTRATOS.md`): la salida del modelo aún no es la de ese archivo, como dice el CLAUDE.md del módulo.
