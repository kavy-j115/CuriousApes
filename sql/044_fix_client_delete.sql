-- Fix: deleting a client failed with a foreign-key error.
--
-- shopify_landing_page_sessions (added after migration 029) references clients(client_id) without
-- ON DELETE CASCADE, and delete_client_completely() never cleared it, so the final
-- DELETE FROM clients was refused whenever the client had landing-page data.
--
-- 1. Every foreign key that points at clients now cascades, so a table added later cannot block a
--    delete again. Re-added NOT VALID then validated, to avoid a long lock on the big tables.
-- 2. delete_client_completely() also clears the landing-page table explicitly (same as the others).
-- privacy_requests and data_access_log keep their rows on purpose: they are audit records.

DO $$
DECLARE
    r RECORD;
    cols TEXT;
    refcols TEXT;
BEGIN
    FOR r IN
        SELECT c.oid, c.conname, c.conrelid::regclass AS tbl
        FROM pg_constraint c
        WHERE c.contype = 'f'
          AND c.confrelid = 'public.clients'::regclass
          AND c.confdeltype <> 'c'
    LOOP
        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
          INTO cols
          FROM pg_constraint c
          CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
         WHERE c.oid = r.oid;
        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
          INTO refcols
          FROM pg_constraint c
          CROSS JOIN LATERAL unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
         WHERE c.oid = r.oid;

        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES public.clients (%s) ON DELETE CASCADE NOT VALID',
                       r.tbl, r.conname, cols, refcols);
        EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', r.tbl, r.conname);
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_client_completely(p_client_id TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
BEGIN
    DELETE FROM ai_daily_reports              WHERE client_id = p_client_id;
    DELETE FROM alerts                        WHERE client_id = p_client_id;
    DELETE FROM orders                        WHERE client_id = p_client_id;  -- line items cascade
    DELETE FROM customers                     WHERE client_id = p_client_id;
    DELETE FROM raw_ga4_sessions              WHERE client_id = p_client_id;
    DELETE FROM raw_meta_insights             WHERE client_id = p_client_id;
    DELETE FROM raw_shopify_orders            WHERE client_id = p_client_id;
    DELETE FROM shopify_daily_sales           WHERE client_id = p_client_id;
    DELETE FROM shopify_daily_sessions        WHERE client_id = p_client_id;
    DELETE FROM shopify_landing_page_sessions WHERE client_id = p_client_id;
    DELETE FROM client_access                 WHERE client_id = p_client_id;
    DELETE FROM clients                       WHERE client_id = p_client_id;  -- tasks and anything else cascade
    DELETE FROM vault.secrets                 WHERE starts_with(name, p_client_id || '.');
END;
$$;
REVOKE ALL ON FUNCTION public.delete_client_completely(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_client_completely(TEXT) TO service_role;
