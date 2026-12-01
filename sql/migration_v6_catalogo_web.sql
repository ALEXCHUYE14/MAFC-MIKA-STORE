-- ============================================================================
-- MIKA STORE POS · Migración v6 — Catálogo web con enlace público
-- Requiere: migración v5 (usa la función es_admin()).
-- Idempotente: se puede ejecutar más de una vez.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.catalogos (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 60),
  titulo           text        NOT NULL CHECK (length(titulo) BETWEEN 1 AND 80),
  subtitulo        text        NOT NULL DEFAULT '' CHECK (length(subtitulo) <= 200),
  portada_url      text        CHECK (portada_url IS NULL OR portada_url ~ '^https://'),
  mensaje_whatsapp text        NOT NULL DEFAULT '' CHECK (length(mensaje_whatsapp) <= 300),
  categorias       text[]      NOT NULL DEFAULT '{}',
  mostrar_precios  boolean     NOT NULL DEFAULT true,
  solo_con_stock   boolean     NOT NULL DEFAULT true,
  activo           boolean     NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.catalogos ENABLE ROW LEVEL SECURITY;

-- Solo administradores gestionan catálogos desde el panel
DROP POLICY IF EXISTS "catalogos_admin" ON public.catalogos;
CREATE POLICY "catalogos_admin" ON public.catalogos FOR ALL TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

DROP TRIGGER IF EXISTS trg_catalogos_updated ON public.catalogos;
CREATE TRIGGER trg_catalogos_updated
  BEFORE UPDATE ON public.catalogos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Lectura pública de UN catálogo activo, en una sola llamada y con lo mínimo:
-- nombre, categoría, talla, color, precio (si se muestra), foto y disponibilidad.
-- Nunca expone costos, stock exacto ni datos de ventas.
-- Claves cortas para reducir el tráfico (egress).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.catalogo_publico(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.catalogos%rowtype;
BEGIN
  IF p_slug IS NULL OR length(p_slug) > 60 THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.catalogos WHERE slug = lower(p_slug) AND activo;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'catalogo', jsonb_build_object(
      'titulo', c.titulo, 'subtitulo', c.subtitulo, 'portada', c.portada_url,
      'mensaje', c.mensaje_whatsapp, 'precios', c.mostrar_precios
    ),
    'tienda', (SELECT jsonb_build_object('nombre', t.nombre, 'direccion', t.direccion,
                                         'telefono', t.telefono, 'logo', t.logo_url)
               FROM public.configuracion_tienda t WHERE t.id = 1),
    'productos', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'n', x.nombre, 'c', x.categoria, 't', x.talla, 'co', x.color,
               'p', CASE WHEN c.mostrar_precios THEN x.precio_venta END,
               'i', x.imagen_url, 'd', x.stock > 0
             ) ORDER BY x.categoria, x.nombre, x.talla)
      FROM (
        SELECT p.nombre, p.categoria, p.talla, p.color, p.precio_venta, p.imagen_url, p.stock
        FROM public.productos p
        WHERE p.activo
          AND (NOT c.solo_con_stock OR p.stock > 0)
          AND (cardinality(c.categorias) = 0 OR p.categoria = ANY (c.categorias))
        ORDER BY p.categoria, p.nombre
        LIMIT 2000
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.catalogo_publico(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.catalogo_publico(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- FIN DE MIGRACIÓN v6
-- ============================================================================
