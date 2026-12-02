# ⚠ Scripts que modifican datos en Supabase

Estos scripts **sobrescriben el estado de una tienda** (`store_states`). Son solo para
pruebas de carga en una **tienda de prueba aislada**, nunca en una tienda real.

- `stress_test.py`: simula muchos cajeros guardando a la vez.
- `test_json_eq.py`: prueba el bloqueo optimista con estados de prueba.

Ambos exigen `--confirm-test-wipe`, variables `TEST_STORE_ID`, `TEST_SUPABASE_EMAIL`,
`TEST_SUPABASE_PASSWORD`, y se niegan a correr sobre las tiendas de producción listadas.
Además, Supabase rechaza los datos de prueba (`prod-test-1`) gracias a `05_proteccion_anti_borrado.sql`.
