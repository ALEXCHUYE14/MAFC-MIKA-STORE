-- ============================================================================
-- MIKA STORE POS · Migración v7 — Permisos de acceso para la app
-- ----------------------------------------------------------------------------
-- Corrige el error "permission denied for table ...".
-- Los proyectos nuevos de Supabase ya no dan acceso automático a las tablas
-- para los usuarios de la app. Aquí se otorga ese acceso básico.
--
-- La seguridad NO se debilita: todas las tablas tienen RLS activado, así que
-- cada usuario solo puede ver o cambiar lo que sus reglas (políticas) permiten.
-- Ejecutar DESPUÉS de la v5 y la v6. Idempotente: se puede repetir.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- 1. Asegurar RLS en TODAS las tablas de la app (si alguna existe sin RLS, se activa)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'productos','cajas','ventas','detalle_ventas','clientes','ajustes_stock',
    'configuracion_tienda','perfiles','movimientos_caja','devoluciones','devolucion_items',
    'proveedores','compras','compra_items','catalogos'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      -- Usuarios con sesión: acceso a la tabla, filtrado por las políticas RLS
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
      -- Visitantes sin sesión: ningún acceso directo a tablas
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END IF;
  END LOOP;
END $$;

-- 2. Visitantes sin sesión: solo leer nombre/logo de la tienda (pantalla de login).
--    El catálogo web público usa la función catalogo_publico, no las tablas.
GRANT SELECT ON public.configuracion_tienda TO anon;

-- 3. Secuencias (números correlativos de ticket)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 4. Funciones que usa la app (solo usuarios con sesión; el catálogo público aparte)
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.es_admin()',
    'public.cambiar_rol(uuid, text)',
    'public.actualizar_nombre_perfil(uuid, text)',
    'public.procesar_venta_v2(uuid, jsonb, text, numeric, numeric, uuid)',
    'public.procesar_venta(uuid, jsonb, text, numeric)',
    'public.aplicar_descuento(uuid, numeric)',
    'public.anular_venta(uuid)',
    'public.registrar_devolucion(uuid, jsonb, text, boolean)',
    'public.registrar_movimiento_caja(uuid, text, numeric, text)',
    'public.cerrar_caja_v2(uuid, numeric, text)',
    'public.cerrar_caja(uuid, numeric)',
    'public.ajustar_stock(uuid, integer, text)',
    'public.registrar_compra(uuid, jsonb, text, boolean)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
    END IF;
  END LOOP;
  IF to_regprocedure('public.catalogo_publico(text)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.catalogo_publico(text) TO anon, authenticated;
  END IF;
END $$;

-- 5. Tablas que se creen en el futuro: mismo criterio automáticamente
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- FIN DE MIGRACIÓN v7
-- ============================================================================
