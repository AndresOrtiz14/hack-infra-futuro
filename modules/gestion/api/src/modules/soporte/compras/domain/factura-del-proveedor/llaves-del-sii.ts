/**
 * LAS LLAVES CON QUE EL SII FIRMA LOS FOLIOS.
 *
 * Cada archivo de folios (CAF) que el SII le entrega a un emisor viene firmado
 * por el SII. Estas son las llaves públicas de esa firma: la 100 es la del
 * ambiente de certificación (pruebas) y la 300 la de producción. Son públicas
 * y las publica, entre otros, la librería LibreDTE
 * (resources/certificates/100.cer y 300.cer). Se comprobaron contra archivos de
 * folios reales de GESTIO SPA el 11-10-2026: los dos ambientes validan, y basta
 * cambiar un número del rango para que la firma deje de validar.
 */
export const CERTIFICADOS_DEL_SII: Readonly<Record<string, string>> = {
  '100': `-----BEGIN CERTIFICATE-----
MIICTzCCAfmgAwIBAwIBZDANBgkqhkiG9w0BAQQFADCBrzELMAkGA1UEBhMCQ0wx
CzAJBgNVBAgTAkNTMQswCQYDVQQHEwJDczEnMCUGA1UEChMeU2VydmljaW8gZGUg
SW1wdWVzdG9zIEludGVybm9zMRkwFwYDVQQLExBPZmljaW5hIEludGVybmV0MScw
JQYDVQQDEx5TZXJ2aWNpbyBkZSBJbXB1ZXN0b3MgSW50ZXJub3MxGTAXBgkqhkiG
9w0BCQEWCnNpaUBzaWkuY2wwHhcNMDMwNDI5MjAxNDA1WhcNMDQwNDIzMjAxNDA1
WjCBrzELMAkGA1UEBhMCQ0wxCzAJBgNVBAgTAkNTMQswCQYDVQQHEwJDczEnMCUG
A1UEChMeU2VydmljaW8gZGUgSW1wdWVzdG9zIEludGVybm9zMRkwFwYDVQQLExBP
ZmljaW5hIEludGVybmV0MScwJQYDVQQDEx5TZXJ2aWNpbyBkZSBJbXB1ZXN0b3Mg
SW50ZXJub3MxGTAXBgkqhkiG9w0BCQEWCnNpaUBzaWkuY2wwXDANBgkqhkiG9w0B
AQEFAANLADBIAkEAyPvwDcshpVAApYVSLF3lKKc+DOFswDqx5ep95LKigRHjUvrv
jct9UeNJq9SxBdzU9nz54TEVBYyfAVQpG4xxUwIDAQABMA0GCSqGSIb3DQEBBAUA
A0EADvJX1C7hUFD2Eq9jNZpeJ/YBOZx1SBmAHSeXud6fTw98+AR4X3YDmzO9D4Kd
hEFi3NK4anpjiPOKbA8fBWyyBA==
-----END CERTIFICATE-----`,
  '300': `-----BEGIN CERTIFICATE-----
MIICUDCCAfqgAwIBAwICASwwDQYJKoZIhvcNAQEEBQAwga8xCzAJBgNVBAYTAkNM
MQswCQYDVQQIEwJDUzELMAkGA1UEBxMCQ3MxJzAlBgNVBAoTHlNlcnZpY2lvIGRl
IEltcHVlc3RvcyBJbnRlcm5vczEZMBcGA1UECxMQT2ZpY2luYSBJbnRlcm5ldDEn
MCUGA1UEAxMeU2VydmljaW8gZGUgSW1wdWVzdG9zIEludGVybm9zMRkwFwYJKoZI
hvcNAQkBFgpzaWlAc2lpLmNsMB4XDTAzMDQyOTE5MDUzOVoXDTA0MDQyMzE5MDUz
OVowga8xCzAJBgNVBAYTAkNMMQswCQYDVQQIEwJDUzELMAkGA1UEBxMCQ3MxJzAl
BgNVBAoTHlNlcnZpY2lvIGRlIEltcHVlc3RvcyBJbnRlcm5vczEZMBcGA1UECxMQ
T2ZpY2luYSBJbnRlcm5ldDEnMCUGA1UEAxMeU2VydmljaW8gZGUgSW1wdWVzdG9z
IEludGVybm9zMRkwFwYJKoZIhvcNAQkBFgpzaWlAc2lpLmNsMFwwDQYJKoZIhvcN
AQEBBQADSwAwSAJBAJ3uv8XuvZbfTHz1Pxv6Fdhdc+8ExnGPjAez94Xv7nXntO9a
OuB5wyZakA5F9gKJCvb7T6+iuNaTj38BHDWFszUCAwEAATANBgkqhkiG9w0BAQQF
AANBADwwaIImb++eEe830oyQMId7PohaWrVuon3e0HkrOxobY+QTAC2L+qF52x5Y
E/nZkFKL+BcTxGCY8ybYT96PhrI=
-----END CERTIFICATE----- `,
};

/** El IDK del ambiente de pruebas: lo que viene firmado con él no es una factura real. */
export const IDK_DE_CERTIFICACION = '100';
