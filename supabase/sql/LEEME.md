# Scripts SQL de Supabase

Se ejecutan en **Supabase → SQL Editor → New query**, de a uno, pegando el archivo completo.
Todos (salvo el 00) se pueden volver a ejecutar sin romper nada.

| Archivo | Qué hace | Estado en producción (`wkgxssfbzgahkztdjzmo`) |
|---|---|---|
| `00_INSTALACION_INICIAL_BORRA_TODO.sql` | Instalación desde cero. **Borra todas las tablas.** Tiene un freno: si ya hay empresas cargadas, se detiene sin tocar nada. | Instalado al crear el proyecto. **No volver a ejecutar.** |
| `01_fiscal.sql` | Configuración fiscal (ARCA). | — |
| `02_respaldos_en_la_nube.sql` | Tabla `store_backups` para respaldos diarios en la nube. | Incluido en `07_` |
| `03_catalogo_publico_v2.sql` | Catálogo público para las webs (sin costo, con horario y titular). | Aplicado 27/11 |
| `04_limpieza_total_saas.sql` | Limpieza Total solo para Administrador SaaS + respaldo previo. | Aplicado 27/11 |
| `05_proteccion_anti_borrado.sql` | Bloquea datos de prueba y borrados masivos (versión corregida). | Aplicado vía `06_` |
| `06_fix_pin_y_proteccion.sql` | PIN de inventario seguro + protección compatible con la limpieza SaaS. | Aplicado 02/12 |
| `07_seguridad_y_funciones.sql` | Reglas para cajeros, clave de Gemini en el servidor, respaldos en la nube y talles por tienda. | Aplicado 02/12 |
| `08_autorizacion_del_administrador.sql` | Código de autorización cifrado (lo cambia el Administrador SaaS por empresa); el cajero crea/edita/elimina productos solo con ese código; registro de autorizaciones; bloqueo tras 5 intentos. Requiere `07_`. | Pendiente |
| `09_mercado_pago.sql` | Cobro con QR de Mercado Pago: cuenta de cada tienda (clave solo en el servidor) y registro de cada QR cobrado. Requiere `07_` y las funciones `mercadopago` y `mercadopago-webhook`. | Pendiente |

> Al agregar un script nuevo: numerarlo con el siguiente número y anotarlo en esta tabla.
