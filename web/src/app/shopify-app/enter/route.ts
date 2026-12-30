import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { shopifyEnv } from "@/lib/shopifyConfig";

// Lands the new tab from the Shopify app home: spends the one-time token, sets the session cookie
// (replacing any other login in this browser) and goes to the dashboard.
export async function GET(request: NextRequest) {
  const { siteUrl } = shopifyEnv();
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const supabase = await createClient();
  const { error } = tokenHash ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" }) : { error: true };
  const target = error
    ? `/login/client?error=${encodeURIComponent("That link has expired. Open the dashboard again from the app in your Shopify admin.")}`
    : "/dashboard";
  return NextResponse.redirect(`${siteUrl}${target}`);
}
