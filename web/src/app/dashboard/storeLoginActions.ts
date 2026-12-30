"use server";

import { getSupabase } from "@/lib/dashboardData";
import { getCurrentProfile } from "@/lib/auth/profile";
import { isShopLogin } from "@/lib/auth/lockedLogins";
import { getAdminClient } from "@/lib/supabase/admin";
import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, clientLoginsFor, createAccount } from "@/lib/accounts";

// A merchant who came in through Shopify creates an email login, so they can also sign in from the
// website. Allowed only for the store's automatic login (which proves they came from that store's
// Shopify admin), only for that one store, and only while the store has no email login yet.
export async function createStoreLogin(input: { email: string; password: string }): Promise<{ email: string } | { error: string }> {
  const profile = await getCurrentProfile(await getSupabase());
  if (!profile || profile.role !== "client" || !isShopLogin(profile.email)) {
    return { error: "Open the dashboard from your Shopify admin and try again." };
  }

  const email = String(input?.email ?? "").trim().toLowerCase();
  const password = String(input?.password ?? "");
  if (!EMAIL_PATTERN.test(email) || isShopLogin(email)) return { error: "That email doesn't look valid." };
  if (password.length < MIN_PASSWORD_LENGTH) return { error: `The password needs at least ${MIN_PASSWORD_LENGTH} characters.` };

  const admin = getAdminClient();
  const { data: access } = await admin.from("client_access").select("client_id").eq("user_id", profile.id);
  if (access?.length !== 1) return { error: "Your store isn't linked to this account. Reopen the app from Shopify." };
  const clientId = access[0].client_id as string;

  const { data: client } = await admin.from("clients").select("display_name, paused_at").eq("client_id", clientId).maybeSingle();
  if (!client || client.paused_at) return { error: "Reporting for this store is paused. Please contact your reporting team." };
  if ((await clientLoginsFor(clientId)).length > 0) return { error: "This store already has an email login." };

  try {
    await createAccount({ email, display_name: (client.display_name as string) ?? null, role: "client", clientIds: [clientId], password });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/already (been )?registered|already exists/i.test(msg)) return { error: "That email already has a login. Use a different email." };
    return { error: "Couldn't create the login. Please try again." };
  }
  return { email };
}
