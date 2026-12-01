-- ============================================================================
-- MIKA STORE POS · Migración v5 — Sistema profesional (TODO EN UNO)
-- ----------------------------------------------------------------------------
-- Incluye (idempotente, se puede ejecutar varias veces sin problema):
--   · Todo lo de v2 (imágenes), v3 (clientes, descuentos, historial) y v4 (config)
--   · Roles administrador / cajero
--   · Venta atómica con descuento y cliente (corrige el error del vuelto con descuento)
--   · Devoluciones parciales con reposición de stock
--   · Movimientos de caja (ingresos / egresos) y arqueo con diferencia
--   · Ajuste de stock atómico, proveedores e ingreso de mercadería
--   · Endurecimiento de seguridad (RLS por rol, funciones SECURITY DEFINER con
--     search_path fijo, EXECUTE revocado a usuarios anónimos)
--
-- Ejecutar en: Supabase Dashboard > SQL Editor > New query > Run
-- IMPORTANTE: los usuarios que ya existen quedan como ADMINISTRADORES.
--             Los nuevos usuarios se crean como CAJEROS (cámbialo en Ajustes → Usuarios).
-- ============================================================================

-- ════════════════════════════════════════════════════════════════════════════
-- 0. PRERREQUISITOS (v2 · v3 · v4)
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.productos ADD COLUMN IF NOT EXISTS imagen_url text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('products', 'products', true)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.clientes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre     text        NOT NULL,
  telefono   text,
  email      text,
  notas      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ajustes_stock (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id    uuid        NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
  usuario_id     uuid        NOT NULL REFERENCES auth.users(id),
  stock_anterior integer     NOT NULL,
  stock_nuevo    integer     NOT NULL,
  delta          integer     NOT NULL,
  motivo         text        NOT NULL DEFAULT 'ajuste_manual',
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ventas
  ADD COLUMN IF NOT EXISTS descuento_pct   numeric(5,2)  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS descuento_monto numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cliente_id      uuid REFERENCES public.clientes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS monto_devuelto  numeric(12,2) NOT NULL DEFAULT 0;

-- Borrar un cliente no debe fallar si tiene compras: la venta queda sin cliente
ALTER TABLE public.ventas DROP CONSTRAINT IF EXISTS ventas_cliente_id_fkey;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_cliente_id_fkey
  FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE SET NULL;

ALTER TABLE public.detalle_ventas
  ADD COLUMN IF NOT EXISTS cantidad_devuelta integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS costo_unitario    numeric(10,2);

CREATE TABLE IF NOT EXISTS public.configuracion_tienda (
  id              smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nombre          text        NOT NULL DEFAULT 'MIKA STORE',
  eslogan         text        NOT NULL DEFAULT '',
  direccion       text        NOT NULL DEFAULT 'Av. Cayetano Heredia 307 (Mercado de Catacaos)',
  telefono        text        NOT NULL DEFAULT '',
  email           text        NOT NULL DEFAULT '',
  ruc             text        NOT NULL DEFAULT '',
  logo_url        text,
  ticket_mensaje  text        NOT NULL DEFAULT '¡Gracias por tu compra!',
  ticket_politica text        NOT NULL DEFAULT E'Cambios dentro de 7 días con este ticket.\nSolo aplica para productos sin uso.',
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.configuracion_tienda
  ADD COLUMN IF NOT EXISTS descuento_max_cajero numeric(5,2) NOT NULL DEFAULT 20;
INSERT INTO public.configuracion_tienda (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Columnas de arqueo y movimientos en cajas
ALTER TABLE public.cajas
  ADD COLUMN IF NOT EXISTS total_ingresos        numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_egresos         numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_devoluciones    numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS devoluciones_efectivo numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS monto_esperado        numeric(12,2),
  ADD COLUMN IF NOT EXISTS diferencia            numeric(12,2),
  ADD COLUMN IF NOT EXISTS nota_cierre           text;

-- ════════════════════════════════════════════════════════════════════════════
-- 1. ROLES (perfiles)
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.perfiles (
  user_id    uuid        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email      text,
  nombre     text,
  rol        text        NOT NULL DEFAULT 'cajero' CHECK (rol IN ('admin','cajero')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Usuarios existentes → administradores (para no perder acceso)
INSERT INTO public.perfiles (user_id, email, rol)
SELECT id, email, 'admin' FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.crear_perfil_usuario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.perfiles (user_id, email, rol)
  VALUES (
    NEW.id, NEW.email,
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.perfiles WHERE rol = 'admin') THEN 'admin' ELSE 'cajero' END
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crear_perfil ON auth.users;
CREATE TRIGGER trg_crear_perfil
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.crear_perfil_usuario();

CREATE OR REPLACE FUNCTION public.es_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.perfiles WHERE user_id = auth.uid() AND rol = 'admin');
$$;

CREATE OR REPLACE FUNCTION public.cambiar_rol(p_user_id uuid, p_rol text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Solo un administrador puede cambiar roles';
  END IF;
  IF p_rol NOT IN ('admin','cajero') THEN
    RAISE EXCEPTION 'Rol inválido';
  END IF;
  IF p_rol = 'cajero'
     AND EXISTS (SELECT 1 FROM public.perfiles WHERE user_id = p_user_id AND rol = 'admin')
     AND (SELECT count(*) FROM public.perfiles WHERE rol = 'admin') <= 1 THEN
    RAISE EXCEPTION 'Debe quedar al menos un administrador';
  END IF;
  UPDATE public.perfiles SET rol = p_rol WHERE user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuario no encontrado'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.actualizar_nombre_perfil(p_user_id uuid, p_nombre text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF p_user_id <> auth.uid() AND NOT public.es_admin() THEN
    RAISE EXCEPTION 'Sin permiso';
  END IF;
  UPDATE public.perfiles SET nombre = nullif(left(trim(p_nombre), 60), '') WHERE user_id = p_user_id;
END;
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- 2. TABLAS NUEVAS
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.movimientos_caja (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  caja_id    uuid        NOT NULL REFERENCES public.cajas(id) ON DELETE CASCADE,
  usuario_id uuid        NOT NULL REFERENCES auth.users(id),
  tipo       text        NOT NULL CHECK (tipo IN ('ingreso','egreso','devolucion')),
  metodo     text        NOT NULL DEFAULT 'efectivo',
  monto      numeric(12,2) NOT NULL CHECK (monto > 0),
  concepto   text        NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_movimientos_caja ON public.movimientos_caja (caja_id);

CREATE TABLE IF NOT EXISTS public.devoluciones (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  venta_id         uuid        NOT NULL REFERENCES public.ventas(id) ON DELETE CASCADE,
  caja_id          uuid        NOT NULL REFERENCES public.cajas(id),
  usuario_id       uuid        NOT NULL REFERENCES auth.users(id),
  motivo           text        NOT NULL DEFAULT '',
  monto            numeric(12,2) NOT NULL CHECK (monto >= 0),
  metodo_reembolso text        NOT NULL,
  repone_stock     boolean     NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devoluciones_venta ON public.devoluciones (venta_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_fecha ON public.devoluciones (created_at);

CREATE TABLE IF NOT EXISTS public.devolucion_items (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  devolucion_id uuid        NOT NULL REFERENCES public.devoluciones(id) ON DELETE CASCADE,
  detalle_id    uuid        NOT NULL REFERENCES public.detalle_ventas(id) ON DELETE CASCADE,
  producto_id   uuid        REFERENCES public.productos(id) ON DELETE SET NULL,
  nombre        text        NOT NULL,
  cantidad      integer     NOT NULL CHECK (cantidad > 0),
  monto         numeric(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.proveedores (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre     text        NOT NULL,
  ruc        text,
  telefono   text,
  notas      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.compras (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  proveedor_id uuid        REFERENCES public.proveedores(id) ON DELETE SET NULL,
  usuario_id   uuid        NOT NULL REFERENCES auth.users(id),
  total        numeric(12,2) NOT NULL DEFAULT 0,
  nota         text        NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.compra_items (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  compra_id      uuid        NOT NULL REFERENCES public.compras(id) ON DELETE CASCADE,
  producto_id    uuid        REFERENCES public.productos(id) ON DELETE SET NULL,
  nombre         text        NOT NULL,
  cantidad       integer     NOT NULL CHECK (cantidad > 0),
  costo_unitario numeric(10,2) NOT NULL CHECK (costo_unitario >= 0)
);

-- ════════════════════════════════════════════════════════════════════════════
-- 3. FUNCIONES DE NEGOCIO (SECURITY DEFINER + search_path fijo)
-- ════════════════════════════════════════════════════════════════════════════

-- 3.1 Venta atómica con descuento y cliente
CREATE OR REPLACE FUNCTION public.procesar_venta_v2(
  p_caja_id        uuid,
  p_items          jsonb,
  p_metodo_pago    text    DEFAULT 'efectivo',
  p_monto_recibido numeric DEFAULT NULL,
  p_descuento_pct  numeric DEFAULT 0,
  p_cliente_id     uuid    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_caja      public.cajas%rowtype;
  v_item      jsonb;
  v_prod      public.productos%rowtype;
  v_cant      integer;
  v_bruto     numeric(12,2) := 0;
  v_desc_pct  numeric(5,2)  := coalesce(p_descuento_pct, 0);
  v_desc_max  numeric(5,2);
  v_desc      numeric(12,2) := 0;
  v_total     numeric(12,2);
  v_base      numeric(12,2);
  v_igv       numeric(12,2);
  v_recibido  numeric(12,2);
  v_vuelto    numeric(12,2);
  v_venta_id  uuid;
  v_corr      bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La venta no tiene ítems';
  END IF;
  IF p_metodo_pago NOT IN ('efectivo','tarjeta','yape','transferencia') THEN
    RAISE EXCEPTION 'Método de pago inválido';
  END IF;
  IF v_desc_pct < 0 OR v_desc_pct >= 100 THEN
    RAISE EXCEPTION 'Descuento inválido';
  END IF;
  IF v_desc_pct > 0 AND NOT public.es_admin() THEN
    SELECT coalesce(descuento_max_cajero, 20) INTO v_desc_max FROM public.configuracion_tienda WHERE id = 1;
    IF v_desc_pct > coalesce(v_desc_max, 20) THEN
      RAISE EXCEPTION 'El descuento máximo permitido para cajeros es % por ciento', coalesce(v_desc_max, 20);
    END IF;
  END IF;

  SELECT * INTO v_caja FROM public.cajas
  WHERE id = p_caja_id AND usuario_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caja no encontrada para este usuario'; END IF;
  IF v_caja.estado <> 'abierta' THEN RAISE EXCEPTION 'La caja está cerrada. Abra caja para vender.'; END IF;

  IF p_cliente_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = p_cliente_id) THEN
    RAISE EXCEPTION 'Cliente no encontrado';
  END IF;

  -- Validación y bloqueo de stock
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant := (v_item->>'cantidad')::int;
    IF v_cant IS NULL OR v_cant <= 0 OR v_cant > 10000 THEN RAISE EXCEPTION 'Cantidad inválida en un ítem'; END IF;
    SELECT * INTO v_prod FROM public.productos WHERE id = (v_item->>'producto_id')::uuid FOR UPDATE;
    IF NOT FOUND OR NOT v_prod.activo THEN RAISE EXCEPTION 'Producto no disponible'; END IF;
    IF v_prod.stock < v_cant THEN
      RAISE EXCEPTION 'Stock insuficiente para "%": disponible %, solicitado %', v_prod.nombre, v_prod.stock, v_cant;
    END IF;
    v_bruto := v_bruto + v_prod.precio_venta * v_cant;
  END LOOP;

  v_bruto := round(v_bruto, 2);
  v_desc  := round(v_bruto * v_desc_pct / 100, 2);
  v_total := v_bruto - v_desc;
  v_base  := round(v_total / 1.18, 2);
  v_igv   := v_total - v_base;

  IF p_metodo_pago = 'efectivo' AND p_monto_recibido IS NOT NULL THEN
    v_recibido := round(p_monto_recibido, 2);
    v_vuelto   := v_recibido - v_total;
    IF v_vuelto < 0 THEN
      RAISE EXCEPTION 'Monto recibido (%) menor al total (%)', v_recibido, v_total;
    END IF;
  END IF;

  INSERT INTO public.ventas
    (caja_id, usuario_id, subtotal, igv, total, metodo_pago, monto_recibido, vuelto,
     descuento_pct, descuento_monto, cliente_id)
  VALUES
    (p_caja_id, v_uid, v_base, v_igv, v_total, p_metodo_pago, v_recibido, v_vuelto,
     v_desc_pct, v_desc, p_cliente_id)
  RETURNING id, correlativo INTO v_venta_id, v_corr;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant := (v_item->>'cantidad')::int;
    SELECT * INTO v_prod FROM public.productos WHERE id = (v_item->>'producto_id')::uuid;
    INSERT INTO public.detalle_ventas
      (venta_id, producto_id, codigo_qr, nombre, talla, color, cantidad, precio_unitario, subtotal_linea, costo_unitario)
    VALUES
      (v_venta_id, v_prod.id, v_prod.codigo_qr, v_prod.nombre, v_prod.talla, v_prod.color,
       v_cant, v_prod.precio_venta, round(v_prod.precio_venta * v_cant, 2), v_prod.precio_compra);
    UPDATE public.productos SET stock = stock - v_cant WHERE id = v_prod.id;
  END LOOP;

  UPDATE public.cajas SET
    num_ventas     = num_ventas + 1,
    total_ventas   = total_ventas + v_total,
    total_efectivo = total_efectivo + CASE WHEN p_metodo_pago = 'efectivo' THEN v_total ELSE 0 END,
    total_tarjeta  = total_tarjeta  + CASE WHEN p_metodo_pago = 'tarjeta'  THEN v_total ELSE 0 END,
    total_yape     = total_yape     + CASE WHEN p_metodo_pago IN ('yape','transferencia') THEN v_total ELSE 0 END
  WHERE id = p_caja_id;

  RETURN jsonb_build_object(
    'venta_id', v_venta_id, 'correlativo', v_corr,
    'subtotal', v_base, 'igv', v_igv, 'total', v_total,
    'descuento_pct', v_desc_pct, 'descuento_monto', v_desc,
    'monto_recibido', v_recibido, 'vuelto', v_vuelto
  );
END;
$$;

-- 3.2 procesar_venta original (compatibilidad): ahora delega en v2
CREATE OR REPLACE FUNCTION public.procesar_venta(
  p_caja_id        uuid,
  p_items          jsonb,
  p_metodo_pago    text    DEFAULT 'efectivo',
  p_monto_recibido numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.procesar_venta_v2(p_caja_id, p_items, p_metodo_pago, p_monto_recibido, 0, NULL);
END;
$$;

-- 3.3 aplicar_descuento (compatibilidad) — corregido: verifica dueño, caja abierta,
--     impide descontar dos veces y respeta el máximo para cajeros
CREATE OR REPLACE FUNCTION public.aplicar_descuento(p_venta_id uuid, p_descuento_pct numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v        public.ventas%rowtype;
  v_estado text;
  v_max    numeric(5,2);
  v_desc   numeric(12,2);
  v_total  numeric(12,2);
  v_base   numeric(12,2);
  v_vuelto numeric(12,2);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF p_descuento_pct IS NULL OR p_descuento_pct <= 0 OR p_descuento_pct >= 100 THEN
    RAISE EXCEPTION 'Descuento debe estar entre 0.01 y 99.99';
  END IF;
  SELECT * INTO v FROM public.ventas WHERE id = p_venta_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta no encontrada'; END IF;
  IF v.usuario_id <> v_uid AND NOT public.es_admin() THEN RAISE EXCEPTION 'Sin permiso sobre esta venta'; END IF;
  IF v.estado <> 'completada' THEN RAISE EXCEPTION 'Solo se puede descontar una venta completada'; END IF;
  IF v.descuento_pct > 0 THEN RAISE EXCEPTION 'La venta ya tiene un descuento aplicado'; END IF;
  IF v.monto_devuelto > 0 THEN RAISE EXCEPTION 'La venta ya tiene devoluciones'; END IF;
  SELECT estado INTO v_estado FROM public.cajas WHERE id = v.caja_id;
  IF v_estado <> 'abierta' THEN RAISE EXCEPTION 'La caja de esta venta ya está cerrada'; END IF;
  IF NOT public.es_admin() THEN
    SELECT coalesce(descuento_max_cajero, 20) INTO v_max FROM public.configuracion_tienda WHERE id = 1;
    IF p_descuento_pct > coalesce(v_max, 20) THEN
      RAISE EXCEPTION 'El descuento máximo permitido para cajeros es % por ciento', coalesce(v_max, 20);
    END IF;
  END IF;

  v_desc   := round(v.total * p_descuento_pct / 100, 2);
  v_total  := v.total - v_desc;
  v_base   := round(v_total / 1.18, 2);
  v_vuelto := CASE WHEN v.monto_recibido IS NOT NULL THEN greatest(v.monto_recibido - v_total, 0) END;

  UPDATE public.ventas SET
    subtotal = v_base, igv = v_total - v_base, total = v_total, vuelto = v_vuelto,
    descuento_pct = p_descuento_pct, descuento_monto = v_desc
  WHERE id = p_venta_id;

  UPDATE public.cajas SET
    total_ventas   = total_ventas - v_desc,
    total_efectivo = total_efectivo - CASE WHEN v.metodo_pago = 'efectivo' THEN v_desc ELSE 0 END,
    total_tarjeta  = total_tarjeta  - CASE WHEN v.metodo_pago = 'tarjeta'  THEN v_desc ELSE 0 END,
    total_yape     = total_yape     - CASE WHEN v.metodo_pago IN ('yape','transferencia') THEN v_desc ELSE 0 END
  WHERE id = v.caja_id;

  RETURN jsonb_build_object('total', v_total, 'subtotal', v_base, 'igv', v_total - v_base,
                            'descuento_monto', v_desc, 'vuelto', v_vuelto);
END;
$$;

-- 3.4 Anular venta: solo ventas de una caja ABIERTA y sin devoluciones
CREATE OR REPLACE FUNCTION public.anular_venta(p_venta_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v        public.ventas%rowtype;
  v_det    public.detalle_ventas%rowtype;
  v_estado text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT * INTO v FROM public.ventas WHERE id = p_venta_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta no encontrada'; END IF;
  IF v.usuario_id <> v_uid AND NOT public.es_admin() THEN RAISE EXCEPTION 'Sin permiso sobre esta venta'; END IF;
  IF v.estado = 'anulada' THEN RAISE EXCEPTION 'La venta ya está anulada'; END IF;
  IF v.monto_devuelto > 0 THEN
    RAISE EXCEPTION 'La venta tiene devoluciones. Registra una devolución por el resto.';
  END IF;
  SELECT estado INTO v_estado FROM public.cajas WHERE id = v.caja_id FOR UPDATE;
  IF v_estado <> 'abierta' THEN
    RAISE EXCEPTION 'La caja de esta venta ya se cerró. Usa "Devolución" en su lugar.';
  END IF;

  FOR v_det IN SELECT * FROM public.detalle_ventas WHERE venta_id = p_venta_id LOOP
    IF v_det.producto_id IS NOT NULL THEN
      UPDATE public.productos SET stock = stock + v_det.cantidad WHERE id = v_det.producto_id;
    END IF;
  END LOOP;

  UPDATE public.cajas SET
    num_ventas     = greatest(num_ventas - 1, 0),
    total_ventas   = greatest(total_ventas - v.total, 0),
    total_efectivo = greatest(total_efectivo - CASE WHEN v.metodo_pago = 'efectivo' THEN v.total ELSE 0 END, 0),
    total_tarjeta  = greatest(total_tarjeta  - CASE WHEN v.metodo_pago = 'tarjeta'  THEN v.total ELSE 0 END, 0),
    total_yape     = greatest(total_yape     - CASE WHEN v.metodo_pago IN ('yape','transferencia') THEN v.total ELSE 0 END, 0)
  WHERE id = v.caja_id;

  UPDATE public.ventas SET estado = 'anulada' WHERE id = p_venta_id;
END;
$$;

-- 3.5 Devolución parcial o total
--     p_items: [{ "detalle_id": uuid, "cantidad": int }, ...]
CREATE OR REPLACE FUNCTION public.registrar_devolucion(
  p_venta_id      uuid,
  p_items         jsonb,
  p_motivo        text    DEFAULT '',
  p_reponer_stock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v         public.ventas%rowtype;
  v_caja    public.cajas%rowtype;
  v_item    jsonb;
  v_det     public.detalle_ventas%rowtype;
  v_cant    integer;
  v_linea   numeric(12,2);
  v_total   numeric(12,2) := 0;
  v_dev_id  uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Selecciona al menos una prenda para devolver';
  END IF;

  SELECT * INTO v_caja FROM public.cajas
  WHERE usuario_id = v_uid AND estado = 'abierta'
  ORDER BY abierta_en DESC LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Abre tu caja para registrar la devolución'; END IF;

  SELECT * INTO v FROM public.ventas WHERE id = p_venta_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta no encontrada'; END IF;
  IF v.usuario_id <> v_uid AND NOT public.es_admin() THEN RAISE EXCEPTION 'Sin permiso sobre esta venta'; END IF;
  IF v.estado <> 'completada' THEN RAISE EXCEPTION 'Solo se pueden devolver ventas completadas'; END IF;

  INSERT INTO public.devoluciones (venta_id, caja_id, usuario_id, motivo, monto, metodo_reembolso, repone_stock)
  VALUES (p_venta_id, v_caja.id, v_uid, left(coalesce(p_motivo, ''), 200), 0, v.metodo_pago, coalesce(p_reponer_stock, true))
  RETURNING id INTO v_dev_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant := (v_item->>'cantidad')::int;
    IF v_cant IS NULL OR v_cant <= 0 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;

    SELECT * INTO v_det FROM public.detalle_ventas
    WHERE id = (v_item->>'detalle_id')::uuid AND venta_id = p_venta_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La prenda no pertenece a esta venta'; END IF;
    IF v_cant > v_det.cantidad - v_det.cantidad_devuelta THEN
      RAISE EXCEPTION 'Solo quedan % unidad(es) de "%" por devolver', v_det.cantidad - v_det.cantidad_devuelta, v_det.nombre;
    END IF;

    v_linea := round(v_det.precio_unitario * v_cant * (1 - v.descuento_pct / 100), 2);
    v_total := v_total + v_linea;

    UPDATE public.detalle_ventas SET cantidad_devuelta = cantidad_devuelta + v_cant WHERE id = v_det.id;
    IF coalesce(p_reponer_stock, true) AND v_det.producto_id IS NOT NULL THEN
      UPDATE public.productos SET stock = stock + v_cant WHERE id = v_det.producto_id;
    END IF;

    INSERT INTO public.devolucion_items (devolucion_id, detalle_id, producto_id, nombre, cantidad, monto)
    VALUES (v_dev_id, v_det.id, v_det.producto_id, v_det.nombre, v_cant, v_linea);
  END LOOP;

  -- Nunca devolver más de lo cobrado (protección por redondeo)
  v_total := least(v_total, v.total - v.monto_devuelto);
  IF v_total < 0 THEN v_total := 0; END IF;

  UPDATE public.devoluciones SET monto = v_total WHERE id = v_dev_id;
  UPDATE public.ventas SET monto_devuelto = monto_devuelto + v_total WHERE id = p_venta_id;

  IF v_total > 0 THEN
    INSERT INTO public.movimientos_caja (caja_id, usuario_id, tipo, metodo, monto, concepto)
    VALUES (v_caja.id, v_uid, 'devolucion', v.metodo_pago, v_total,
            'Devolución ticket N° ' || lpad(v.correlativo::text, 7, '0'));
    UPDATE public.cajas SET
      total_devoluciones    = total_devoluciones + v_total,
      devoluciones_efectivo = devoluciones_efectivo + CASE WHEN v.metodo_pago = 'efectivo' THEN v_total ELSE 0 END
    WHERE id = v_caja.id;
  END IF;

  RETURN jsonb_build_object('devolucion_id', v_dev_id, 'monto', v_total, 'metodo', v.metodo_pago);
END;
$$;

-- 3.6 Ingreso / egreso de efectivo en la caja abierta
CREATE OR REPLACE FUNCTION public.registrar_movimiento_caja(
  p_caja_id  uuid,
  p_tipo     text,
  p_monto    numeric,
  p_concepto text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_caja public.cajas%rowtype;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  IF p_tipo NOT IN ('ingreso','egreso') THEN RAISE EXCEPTION 'Tipo de movimiento inválido'; END IF;
  IF p_monto IS NULL OR p_monto <= 0 OR p_monto > 1000000 THEN RAISE EXCEPTION 'Monto inválido'; END IF;
  IF coalesce(trim(p_concepto), '') = '' THEN RAISE EXCEPTION 'Indica el concepto del movimiento'; END IF;

  SELECT * INTO v_caja FROM public.cajas WHERE id = p_caja_id AND usuario_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caja no encontrada'; END IF;
  IF v_caja.estado <> 'abierta' THEN RAISE EXCEPTION 'La caja está cerrada'; END IF;

  INSERT INTO public.movimientos_caja (caja_id, usuario_id, tipo, metodo, monto, concepto)
  VALUES (p_caja_id, v_uid, p_tipo, 'efectivo', round(p_monto, 2), left(trim(p_concepto), 120));

  UPDATE public.cajas SET
    total_ingresos = total_ingresos + CASE WHEN p_tipo = 'ingreso' THEN round(p_monto, 2) ELSE 0 END,
    total_egresos  = total_egresos  + CASE WHEN p_tipo = 'egreso'  THEN round(p_monto, 2) ELSE 0 END
  WHERE id = p_caja_id;
END;
$$;

-- 3.7 Cierre con arqueo
CREATE OR REPLACE FUNCTION public.cerrar_caja_v2(
  p_caja_id       uuid,
  p_monto_contado numeric DEFAULT NULL,
  p_nota          text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  c          public.cajas%rowtype;
  v_esperado numeric(12,2);
  v_contado  numeric(12,2);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT * INTO c FROM public.cajas WHERE id = p_caja_id AND usuario_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caja no encontrada'; END IF;
  IF c.estado = 'cerrada' THEN RAISE EXCEPTION 'La caja ya está cerrada'; END IF;
  IF p_monto_contado IS NOT NULL AND p_monto_contado < 0 THEN RAISE EXCEPTION 'Monto contado inválido'; END IF;

  v_esperado := c.monto_inicial + c.total_efectivo + c.total_ingresos - c.total_egresos - c.devoluciones_efectivo;
  v_contado  := coalesce(round(p_monto_contado, 2), v_esperado);

  UPDATE public.cajas SET
    estado         = 'cerrada',
    cerrada_en     = now(),
    monto_final    = v_contado,
    monto_esperado = v_esperado,
    diferencia     = v_contado - v_esperado,
    nota_cierre    = nullif(left(trim(coalesce(p_nota, '')), 300), '')
  WHERE id = p_caja_id;

  RETURN jsonb_build_object('caja_id', p_caja_id, 'esperado', v_esperado,
                            'contado', v_contado, 'diferencia', v_contado - v_esperado);
END;
$$;

-- 3.8 cerrar_caja original (compatibilidad) → delega en v2
CREATE OR REPLACE FUNCTION public.cerrar_caja(p_caja_id uuid, p_monto_final numeric DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN public.cerrar_caja_v2(p_caja_id, p_monto_final, NULL);
END;
$$;

-- 3.9 Ajuste de stock atómico (solo administradores)
CREATE OR REPLACE FUNCTION public.ajustar_stock(p_producto_id uuid, p_delta integer, p_motivo text DEFAULT 'ajuste_manual')
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ant   integer;
  v_nuevo integer;
BEGIN
  IF NOT public.es_admin() THEN RAISE EXCEPTION 'Solo un administrador puede ajustar stock'; END IF;
  IF p_delta IS NULL OR p_delta = 0 THEN RAISE EXCEPTION 'Ajuste inválido'; END IF;
  SELECT stock INTO v_ant FROM public.productos WHERE id = p_producto_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Producto no encontrado'; END IF;
  v_nuevo := greatest(v_ant + p_delta, 0);
  IF v_nuevo = v_ant THEN RETURN v_ant; END IF;
  UPDATE public.productos SET stock = v_nuevo WHERE id = p_producto_id;
  INSERT INTO public.ajustes_stock (producto_id, usuario_id, stock_anterior, stock_nuevo, delta, motivo)
  VALUES (p_producto_id, auth.uid(), v_ant, v_nuevo, v_nuevo - v_ant, left(coalesce(p_motivo, 'ajuste_manual'), 60));
  RETURN v_nuevo;
END;
$$;

-- 3.10 Ingreso de mercadería (compra a proveedor)
--      p_items: [{ "producto_id": uuid, "cantidad": int, "costo": numeric }, ...]
CREATE OR REPLACE FUNCTION public.registrar_compra(
  p_proveedor_id    uuid,
  p_items           jsonb,
  p_nota            text    DEFAULT '',
  p_actualizar_costo boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_item   jsonb;
  v_prod   public.productos%rowtype;
  v_cant   integer;
  v_costo  numeric(10,2);
  v_total  numeric(12,2) := 0;
  v_id     uuid;
BEGIN
  IF NOT public.es_admin() THEN RAISE EXCEPTION 'Solo un administrador puede registrar compras'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Agrega al menos una prenda';
  END IF;
  IF p_proveedor_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.proveedores WHERE id = p_proveedor_id) THEN
    RAISE EXCEPTION 'Proveedor no encontrado';
  END IF;

  INSERT INTO public.compras (proveedor_id, usuario_id, nota)
  VALUES (p_proveedor_id, v_uid, left(coalesce(p_nota, ''), 300))
  RETURNING id INTO v_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_cant  := (v_item->>'cantidad')::int;
    v_costo := round(coalesce((v_item->>'costo')::numeric, 0), 2);
    IF v_cant IS NULL OR v_cant <= 0 OR v_cant > 100000 THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
    IF v_costo < 0 THEN RAISE EXCEPTION 'Costo inválido'; END IF;

    SELECT * INTO v_prod FROM public.productos WHERE id = (v_item->>'producto_id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Producto no encontrado'; END IF;

    UPDATE public.productos SET
      stock = stock + v_cant,
      precio_compra = CASE WHEN coalesce(p_actualizar_costo, true) AND v_costo > 0 THEN v_costo ELSE precio_compra END,
      activo = true
    WHERE id = v_prod.id;

    INSERT INTO public.compra_items (compra_id, producto_id, nombre, cantidad, costo_unitario)
    VALUES (v_id, v_prod.id, v_prod.nombre, v_cant, v_costo);

    INSERT INTO public.ajustes_stock (producto_id, usuario_id, stock_anterior, stock_nuevo, delta, motivo)
    VALUES (v_prod.id, v_uid, v_prod.stock, v_prod.stock + v_cant, v_cant, 'compra');

    v_total := v_total + v_costo * v_cant;
  END LOOP;

  UPDATE public.compras SET total = round(v_total, 2) WHERE id = v_id;
  RETURN jsonb_build_object('compra_id', v_id, 'total', round(v_total, 2));
END;
$$;

-- ════════════════════════════════════════════════════════════════════════════
-- 4. PERMISOS DE FUNCIONES: nada para anónimos
-- ════════════════════════════════════════════════════════════════════════════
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
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.crear_perfil_usuario() FROM PUBLIC, anon, authenticated;

-- ════════════════════════════════════════════════════════════════════════════
-- 5. POLÍTICAS RLS POR ROL
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.perfiles             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ajustes_stock        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_tienda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_caja     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devoluciones         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devolucion_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proveedores          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compras              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compra_items         ENABLE ROW LEVEL SECURITY;

-- Perfiles: cada uno ve el suyo; el admin ve todos. Cambios solo por funciones.
DROP POLICY IF EXISTS "perfiles_select" ON public.perfiles;
CREATE POLICY "perfiles_select" ON public.perfiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.es_admin());

-- Productos: todos leen; solo admin crea / edita / elimina (las ventas usan funciones)
DROP POLICY IF EXISTS "productos_insert" ON public.productos;
CREATE POLICY "productos_insert" ON public.productos FOR INSERT TO authenticated WITH CHECK (public.es_admin());
DROP POLICY IF EXISTS "productos_update" ON public.productos;
CREATE POLICY "productos_update" ON public.productos FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());
DROP POLICY IF EXISTS "productos_delete" ON public.productos;
CREATE POLICY "productos_delete" ON public.productos FOR DELETE TO authenticated USING (public.es_admin());

-- Cajas: cada uno la suya, admin todas. Abrir caja = insert propio. Cambios solo por funciones.
DROP POLICY IF EXISTS "cajas_select" ON public.cajas;
CREATE POLICY "cajas_select" ON public.cajas FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR public.es_admin());
DROP POLICY IF EXISTS "cajas_insert" ON public.cajas;
CREATE POLICY "cajas_insert" ON public.cajas FOR INSERT TO authenticated
  WITH CHECK (usuario_id = auth.uid() AND estado = 'abierta' AND total_ventas = 0 AND num_ventas = 0);
DROP POLICY IF EXISTS "cajas_update" ON public.cajas;

-- Ventas y detalle: lectura propia o admin; escritura solo por funciones
DROP POLICY IF EXISTS "ventas_select" ON public.ventas;
CREATE POLICY "ventas_select" ON public.ventas FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR public.es_admin());
DROP POLICY IF EXISTS "ventas_insert" ON public.ventas;
DROP POLICY IF EXISTS "ventas_update" ON public.ventas;
DROP POLICY IF EXISTS "detalle_select" ON public.detalle_ventas;
CREATE POLICY "detalle_select" ON public.detalle_ventas FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.ventas v WHERE v.id = venta_id
                 AND (v.usuario_id = auth.uid() OR public.es_admin())));
DROP POLICY IF EXISTS "detalle_insert" ON public.detalle_ventas;

-- Clientes: todo el equipo registra y edita; solo admin elimina
DROP POLICY IF EXISTS "clientes_auth_all" ON public.clientes;
DROP POLICY IF EXISTS "clientes_select" ON public.clientes;
DROP POLICY IF EXISTS "clientes_insert" ON public.clientes;
DROP POLICY IF EXISTS "clientes_update" ON public.clientes;
DROP POLICY IF EXISTS "clientes_delete" ON public.clientes;
CREATE POLICY "clientes_select" ON public.clientes FOR SELECT TO authenticated USING (true);
CREATE POLICY "clientes_insert" ON public.clientes FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "clientes_update" ON public.clientes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "clientes_delete" ON public.clientes FOR DELETE TO authenticated USING (public.es_admin());

-- Historial de stock: lectura para el equipo; escritura solo por funciones
DROP POLICY IF EXISTS "ajustes_read"   ON public.ajustes_stock;
DROP POLICY IF EXISTS "ajustes_insert" ON public.ajustes_stock;
CREATE POLICY "ajustes_read" ON public.ajustes_stock FOR SELECT TO authenticated USING (true);

-- Configuración: lectura pública (login); escritura solo admin
DROP POLICY IF EXISTS "config_public_read" ON public.configuracion_tienda;
DROP POLICY IF EXISTS "config_auth_insert" ON public.configuracion_tienda;
DROP POLICY IF EXISTS "config_auth_update" ON public.configuracion_tienda;
CREATE POLICY "config_public_read" ON public.configuracion_tienda FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "config_auth_insert" ON public.configuracion_tienda FOR INSERT TO authenticated
  WITH CHECK (id = 1 AND public.es_admin());
CREATE POLICY "config_auth_update" ON public.configuracion_tienda FOR UPDATE TO authenticated
  USING (id = 1 AND public.es_admin()) WITH CHECK (id = 1 AND public.es_admin());

-- Movimientos y devoluciones: lectura propia o admin; escritura solo por funciones
DROP POLICY IF EXISTS "movimientos_select" ON public.movimientos_caja;
CREATE POLICY "movimientos_select" ON public.movimientos_caja FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR public.es_admin());
DROP POLICY IF EXISTS "devoluciones_select" ON public.devoluciones;
CREATE POLICY "devoluciones_select" ON public.devoluciones FOR SELECT TO authenticated
  USING (usuario_id = auth.uid() OR public.es_admin()
         OR EXISTS (SELECT 1 FROM public.ventas v WHERE v.id = venta_id AND v.usuario_id = auth.uid()));
DROP POLICY IF EXISTS "devolucion_items_select" ON public.devolucion_items;
CREATE POLICY "devolucion_items_select" ON public.devolucion_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.devoluciones d WHERE d.id = devolucion_id
                 AND (d.usuario_id = auth.uid() OR public.es_admin())));

-- Proveedores y compras: solo administradores
DROP POLICY IF EXISTS "proveedores_admin" ON public.proveedores;
CREATE POLICY "proveedores_admin" ON public.proveedores FOR ALL TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());
DROP POLICY IF EXISTS "compras_admin_select" ON public.compras;
CREATE POLICY "compras_admin_select" ON public.compras FOR SELECT TO authenticated USING (public.es_admin());
DROP POLICY IF EXISTS "compra_items_admin_select" ON public.compra_items;
CREATE POLICY "compra_items_admin_select" ON public.compra_items FOR SELECT TO authenticated USING (public.es_admin());

-- Storage: imágenes públicas para leer; solo admin sube / cambia / borra
DROP POLICY IF EXISTS "products_public_read" ON storage.objects;
CREATE POLICY "products_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'products');
DROP POLICY IF EXISTS "products_auth_insert" ON storage.objects;
CREATE POLICY "products_auth_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'products' AND public.es_admin());
DROP POLICY IF EXISTS "products_auth_update" ON storage.objects;
CREATE POLICY "products_auth_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'products' AND public.es_admin()) WITH CHECK (bucket_id = 'products' AND public.es_admin());
DROP POLICY IF EXISTS "products_auth_delete" ON storage.objects;
CREATE POLICY "products_auth_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'products' AND public.es_admin());

-- ════════════════════════════════════════════════════════════════════════════
-- 6. ÍNDICES PARA REPORTES
-- ════════════════════════════════════════════════════════════════════════════
CREATE INDEX IF NOT EXISTS idx_ventas_usuario_fecha ON public.ventas (usuario_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ventas_cliente      ON public.ventas (cliente_id);
CREATE INDEX IF NOT EXISTS idx_cajas_cerrada_en    ON public.cajas (cerrada_en);

-- Recarga el caché de esquema de la API
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- FIN DE MIGRACIÓN v5
-- ============================================================================
