-- ============================================================
-- ZLO I NAOPAKO - SUPABASE SQL SCHEMA
-- Pokreni ovaj ceo kod u Supabase SQL Editor-u
-- ============================================================

-- 1. TABELA: orders (narudžbine)
-- ============================================================
CREATE TABLE IF NOT EXISTS orders (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  customer_address TEXT NOT NULL,
  total_amount INTEGER NOT NULL, -- u RSD
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. TABELA: order_items (stavke narudžbine)
-- ============================================================
CREATE TABLE IF NOT EXISTS order_items (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL, -- cena po komadu u RSD
  total_price INTEGER NOT NULL, -- quantity * unit_price
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index za brže pretrage po order_id
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);

-- 3. TABELA: admin_users (admin korisnici)
-- ============================================================
CREATE TABLE IF NOT EXISTS admin_users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. FUNKCIJA: Provera da li je korisnik admin
-- ============================================================
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM admin_users WHERE id = auth.uid()
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. FUNKCIJA: Auto-update updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- 6. RLS (Row Level Security) POLITIKE
-- ============================================================

-- Uključi RLS na svim tabelama
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;

-- ORDERS: Anonimni/ulogovani korisnici mogu da KREIRAJU narudžbine
CREATE POLICY "Anyone can create orders"
  ON orders FOR INSERT
  WITH CHECK (true);

-- ORDERS: Samo admini mogu da ČITAJU narudžbine
CREATE POLICY "Admins can read all orders"
  ON orders FOR SELECT
  USING (is_admin());

-- ORDERS: Samo admini mogu da AŽURIRAJU narudžbine (npr. status)
CREATE POLICY "Admins can update orders"
  ON orders FOR UPDATE
  USING (is_admin());

-- ORDER_ITEMS: Anonimni/ulogovani korisnici mogu da KREIRAJU stavke
CREATE POLICY "Anyone can create order items"
  ON order_items FOR INSERT
  WITH CHECK (true);

-- ORDER_ITEMS: Samo admini mogu da ČITAJU stavke
CREATE POLICY "Admins can read all order items"
  ON order_items FOR SELECT
  USING (is_admin());

-- ADMIN_USERS: Admini mogu da čitaju svoju tabelu (za proveru)
CREATE POLICY "Admins can read admin_users"
  ON admin_users FOR SELECT
  USING (id = auth.uid());

-- 7. VIEW: Pregled narudžbina sa stavkama (za dashboard)
-- ============================================================
CREATE OR REPLACE VIEW order_summary AS
SELECT
  o.id,
  o.customer_name,
  o.customer_phone,
  o.customer_city,
  o.customer_address,
  o.total_amount,
  o.status,
  o.created_at,
  o.updated_at,
  COALESCE(
    json_agg(
      json_build_object(
        'product_name', oi.product_name,
        'product_id', oi.product_id,
        'quantity', oi.quantity,
        'unit_price', oi.unit_price,
        'total_price', oi.total_price
      )
    ) FILTER (WHERE oi.id IS NOT NULL),
    '[]'::json
  ) AS items
FROM orders o
LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id, o.customer_name, o.customer_phone, o.customer_city,
         o.customer_address, o.total_amount, o.status, o.created_at, o.updated_at
ORDER BY o.created_at DESC;

-- ============================================================
-- 8. DODAJ ADMIN KORISNIKA
-- ============================================================
-- VAŽNO: Prvo registruj korisnika u Supabase Dashboard:
--   Authentication → Users → Add User
--   Email: tvoj@email.com, Password: tvoja_sifra
--
-- Zatim pokreni ovo (zameni email sa tvojim):
-- 
-- INSERT INTO admin_users (id, email)
-- SELECT id, email FROM auth.users WHERE email = 'tvoj@email.com';
-- ============================================================

-- 9. TABELA: product_stock (da li je proizvod na stanju)
-- ============================================================
-- Proizvod bez reda u tabeli smatra se dostupnim.
CREATE TABLE IF NOT EXISTS product_stock (
  product_id TEXT PRIMARY KEY,
  in_stock BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO product_stock (product_id) VALUES
  ('smokisa'), ('congo'), ('bafalo'), ('trio')
ON CONFLICT (product_id) DO NOTHING;

DROP TRIGGER IF EXISTS product_stock_updated_at ON product_stock;
CREATE TRIGGER product_stock_updated_at
  BEFORE UPDATE ON product_stock
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

ALTER TABLE product_stock ENABLE ROW LEVEL SECURITY;

-- Sajt svima prikazuje stanje
DROP POLICY IF EXISTS "Anyone can read product stock" ON product_stock;
CREATE POLICY "Anyone can read product stock"
  ON product_stock FOR SELECT
  USING (true);

-- Samo admini menjaju stanje
DROP POLICY IF EXISTS "Admins can insert product stock" ON product_stock;
CREATE POLICY "Admins can insert product stock"
  ON product_stock FOR INSERT
  WITH CHECK (is_admin());

DROP POLICY IF EXISTS "Admins can update product stock" ON product_stock;
CREATE POLICY "Admins can update product stock"
  ON product_stock FOR UPDATE
  USING (is_admin())
  WITH CHECK (is_admin());

GRANT SELECT ON product_stock TO anon, authenticated;
GRANT INSERT, UPDATE ON product_stock TO authenticated;

-- 10. IZVOR PORUDŽBINE (odakle je kupac došao: reklama, Instagram, direktno)
-- ============================================================
-- Sajt upisuje uz porudžbinu utm_* i fbclid iz adrese, domen sa kog je kupac došao
-- i kad je poseta počela (landing_at; uz fbclid daje Metin fbc za Conversions API).
-- Porudžbine pre 01.11.2026. imaju landing_at = NULL (izvor se tada nije beležio).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT,
  ADD COLUMN IF NOT EXISTS utm_content TEXT,
  ADD COLUMN IF NOT EXISTS utm_term TEXT,
  ADD COLUMN IF NOT EXISTS fbclid TEXT,
  ADD COLUMN IF NOT EXISTS referrer TEXT,
  ADD COLUMN IF NOT EXISTS landing_at TIMESTAMPTZ;

-- 11. META CONVERSIONS API
-- ============================================================
-- Kad je server javio Meti Purchase za porudžbinu (/api/orders/meta); NULL = nije slato.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS meta_capi_at TIMESTAMPTZ;

-- 12. LAGER BOČICA I AUTOMATSKO ODUZIMANJE PRI SLANJU
-- ============================================================
-- Količina fizičkih bočica na stanju (smokisa, congo, bafalo); trio se računa kao min(smokisa, congo, bafalo).
ALTER TABLE product_stock
  ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 0;

-- Kad su bočice za porudžbinu skinute sa lagera (sprečava duplo oduzimanje između shipped i delivered).
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS stock_deducted_at TIMESTAMPTZ;

-- Stare već poslate/isporučene porudžbine označavamo kao već razdužene da naknadna promena u delivered ne skida novi lager.
UPDATE orders
SET stock_deducted_at = COALESCE(updated_at, created_at, NOW())
WHERE status IN ('shipped', 'delivered')
  AND stock_deducted_at IS NULL;

-- Atomska promena statusa porudžbine + razduživanje/vraćanje bočica sa lagera.
CREATE OR REPLACE FUNCTION update_order_status_with_stock(
  p_order_id UUID,
  p_new_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_status TEXT;
  v_deducted_at TIMESTAMPTZ;
  v_smokisa INTEGER := 0;
  v_congo INTEGER := 0;
  v_bafalo INTEGER := 0;
  v_stock_action TEXT := 'none';
  v_new_deducted_at TIMESTAMPTZ;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_new_status NOT IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid status: %', p_new_status;
  END IF;

  SELECT status, stock_deducted_at
  INTO v_old_status, v_deducted_at
  FROM orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  -- Izračunaj koliko fizičkih bočica troši porudžbina (Trio = po 1 od sva tri sosa)
  SELECT
    COALESCE(SUM(CASE WHEN product_id IN ('smokisa', 'trio') THEN quantity ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN product_id IN ('congo', 'trio') THEN quantity ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN product_id IN ('bafalo', 'trio') THEN quantity ELSE 0 END), 0)
  INTO v_smokisa, v_congo, v_bafalo
  FROM order_items
  WHERE order_id = p_order_id;

  v_new_deducted_at := v_deducted_at;

  -- Slanje/isporuka porudžbine koja još nije skinuta sa lagera -> oduzmi bočice
  IF p_new_status IN ('shipped', 'delivered') AND v_deducted_at IS NULL THEN
    INSERT INTO product_stock (product_id, in_stock, quantity) VALUES
      ('smokisa', TRUE, 0), ('congo', TRUE, 0), ('bafalo', TRUE, 0)
    ON CONFLICT (product_id) DO NOTHING;

    IF v_smokisa > 0 THEN
      UPDATE product_stock SET quantity = quantity - v_smokisa WHERE product_id = 'smokisa';
    END IF;
    IF v_congo > 0 THEN
      UPDATE product_stock SET quantity = quantity - v_congo WHERE product_id = 'congo';
    END IF;
    IF v_bafalo > 0 THEN
      UPDATE product_stock SET quantity = quantity - v_bafalo WHERE product_id = 'bafalo';
    END IF;

    v_new_deducted_at := NOW();
    v_stock_action := 'deducted';

  -- Vraćanje na pending/confirmed ili otkazivanje nakon što je bilo skinuto -> vrati bočice
  ELSIF p_new_status IN ('pending', 'confirmed', 'cancelled') AND v_deducted_at IS NOT NULL THEN
    INSERT INTO product_stock (product_id, in_stock, quantity) VALUES
      ('smokisa', TRUE, 0), ('congo', TRUE, 0), ('bafalo', TRUE, 0)
    ON CONFLICT (product_id) DO NOTHING;

    IF v_smokisa > 0 THEN
      UPDATE product_stock SET quantity = quantity + v_smokisa WHERE product_id = 'smokisa';
    END IF;
    IF v_congo > 0 THEN
      UPDATE product_stock SET quantity = quantity + v_congo WHERE product_id = 'congo';
    END IF;
    IF v_bafalo > 0 THEN
      UPDATE product_stock SET quantity = quantity + v_bafalo WHERE product_id = 'bafalo';
    END IF;

    v_new_deducted_at := NULL;
    v_stock_action := 'restored';
  END IF;

  UPDATE orders
  SET status = p_new_status,
      stock_deducted_at = v_new_deducted_at
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'status', p_new_status,
    'stock_deducted_at', v_new_deducted_at,
    'stock_action', v_stock_action,
    'bottles', jsonb_build_object(
      'smokisa', v_smokisa,
      'congo', v_congo,
      'bafalo', v_bafalo
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION update_order_status_with_stock(UUID, TEXT) TO authenticated;

-- Atomsko dodavanje ili oduzimanje bočica (npr. nova šarža +50).
CREATE OR REPLACE FUNCTION adjust_product_stock(
  p_product_id TEXT,
  p_delta INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_qty INTEGER;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_product_id NOT IN ('smokisa', 'congo', 'bafalo') THEN
    RAISE EXCEPTION 'Invalid product_id: %', p_product_id;
  END IF;

  INSERT INTO product_stock (product_id, in_stock, quantity)
  VALUES (p_product_id, TRUE, p_delta)
  ON CONFLICT (product_id) DO UPDATE
    SET quantity = product_stock.quantity + p_delta
  RETURNING quantity INTO v_new_qty;

  RETURN v_new_qty;
END;
$$;

GRANT EXECUTE ON FUNCTION adjust_product_stock(TEXT, INTEGER) TO authenticated;
