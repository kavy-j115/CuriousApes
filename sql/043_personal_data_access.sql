-- Personal data access: lock customer-level tables away from the app's API and log every staff access.
-- Shopify data-protection requirement "Do you log access to personal data?".
--
-- 1. data_access_log: who touched customer-level data, when, for which store, how many rows. Kept 90 days.
-- 2. customers and raw_shopify_orders (which hold names, emails, phones) are no longer readable by
--    logged-in app users through the Supabase API. Only the pipeline / staff scripts (direct DB
--    connection) and SECURITY DEFINER functions reach them. No page reads them: reports use aggregate views.
-- 3. raw_shopify_fetch_times(): the one thing the Data sources page needed from raw_shopify_orders
--    (last fetch time per client), without exposing order contents.

CREATE TABLE IF NOT EXISTS data_access_log (
    id          BIGSERIAL PRIMARY KEY,
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor       TEXT NOT NULL,          -- staff login / OS user, or 'pipeline', 'shopify-webhook'
    actor_kind  TEXT NOT NULL,          -- 'staff', 'system'
    action      TEXT NOT NULL,          -- e.g. 'export_customer_segment', 'answer_data_request'
    client_id   TEXT,
    object      TEXT NOT NULL,          -- table or dataset touched, e.g. 'customers'
    row_count   INTEGER,
    detail      TEXT
);
CREATE INDEX IF NOT EXISTS idx_data_access_log_at ON data_access_log(at DESC);
CREATE INDEX IF NOT EXISTS idx_data_access_log_client ON data_access_log(client_id, at DESC);

ALTER TABLE data_access_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admins read data access log" ON data_access_log;
CREATE POLICY "admins read data access log" ON data_access_log FOR SELECT USING (is_admin());
-- No INSERT/UPDATE/DELETE policy: app users cannot write or alter the log. Writes come from the
-- service role / direct DB connection, or log_data_access() below.

CREATE OR REPLACE FUNCTION public.log_data_access(
    p_actor TEXT, p_actor_kind TEXT, p_action TEXT, p_client_id TEXT, p_object TEXT,
    p_row_count INTEGER DEFAULT NULL, p_detail TEXT DEFAULT NULL
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    INSERT INTO data_access_log (actor, actor_kind, action, client_id, object, row_count, detail)
    VALUES (p_actor, p_actor_kind, p_action, p_client_id, p_object, p_row_count, p_detail);
$$;
REVOKE ALL ON FUNCTION public.log_data_access(TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.purge_data_access_log(p_keep_days INTEGER DEFAULT 90) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n INTEGER;
BEGIN
    DELETE FROM data_access_log WHERE at < now() - make_interval(days => p_keep_days);
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_data_access_log(INTEGER) FROM PUBLIC, anon, authenticated;

-- Customer-level tables: no API reads for app users (service role and direct connections are unaffected).
DROP POLICY IF EXISTS "admins see all customers" ON customers;
DROP POLICY IF EXISTS "scoped users see their assigned customers" ON customers;
DROP POLICY IF EXISTS "admins see all raw shopify orders" ON raw_shopify_orders;
DROP POLICY IF EXISTS "scoped users see their assigned raw shopify orders" ON raw_shopify_orders;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE raw_shopify_orders ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.raw_shopify_fetch_times()
RETURNS TABLE (client_id TEXT, fetched_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT r.client_id, MAX(r.fetched_at)
    FROM raw_shopify_orders r
    WHERE is_admin()
    GROUP BY r.client_id;
$$;
REVOKE ALL ON FUNCTION public.raw_shopify_fetch_times() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raw_shopify_fetch_times() TO authenticated;
