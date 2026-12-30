import { NextResponse, type NextRequest } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { verifySessionToken } from "@/lib/shopifySession";
import { getShopifyClientSecret, shopifyEnv } from "@/lib/shopifyConfig";
import { createShopSignInToken } from "@/lib/shopLogin";

// "Open the reporting dashboard" in the app home. Trust comes from Shopify's session token alone: only
// someone signed in to that store's Shopify admin can get one. Answers with a one-time sign-in address
// for that store. Writes only to our own database, never to Shopify.
export async function POST(request: NextRequest) {
  const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
  const reopen = "Please reopen the app from your Shopify admin and try again.";
  try {
    const { clientId: apiKey, siteUrl } = shopifyEnv();
    const auth = request.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const shop = token ? verifySessionToken(token, await getShopifyClientSecret(), apiKey)?.shop : null;
    if (!shop) return json({ error: reopen }, 401);

    const { data: client } = await getAdminClient()
      .from("clients")
      .select("client_id, display_name, shopify_connected_at, paused_at")
      .ilike("shopify_store_domain", shop)
      .maybeSingle();
    if (!client || !client.shopify_connected_at) return json({ error: reopen }, 409);
    if (client.paused_at) return json({ error: "Reporting for this store is paused." }, 409);

    const signIn = await createShopSignInToken(client.client_id as string, (client.display_name as string) || shop);
    return json({ url: `${siteUrl}/shopify-app/enter?token_hash=${encodeURIComponent(signIn)}` });
  } catch {
    return json({ error: "Couldn't open the dashboard. Please try again." }, 500);
  }
}
