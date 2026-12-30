import { createHash } from "crypto";
import { getAdminClient } from "@/lib/supabase/admin";
import { createAccount, makeTempPassword } from "@/lib/accounts";
import { SHOP_LOGIN_DOMAIN } from "@/lib/auth/lockedLogins";

// One automatic client login per connected store, so a merchant already signed in to their Shopify
// admin can open their reports without creating or typing a password. It can see that one store only:
// an existing account is used only if that is exactly what it has access to. Server-only.

function shopLoginEmail(clientId: string): string {
  const name = clientId.length <= 60 ? clientId : createHash("sha256").update(clientId).digest("hex").slice(0, 40);
  return `${name}@${SHOP_LOGIN_DOMAIN}`.toLowerCase();
}

async function findProfile(email: string): Promise<{ id: string; role: string } | null> {
  const { data } = await getAdminClient().from("user_profiles").select("id, role").eq("email", email).maybeSingle();
  return data ? { id: data.id as string, role: data.role as string } : null;
}

// Returns a one-time sign-in token for the store's automatic login (created on first use).
export async function createShopSignInToken(clientId: string, displayName: string): Promise<string> {
  const admin = getAdminClient();
  const email = shopLoginEmail(clientId);

  let profile = await findProfile(email);
  if (!profile) {
    try {
      // A random password that is thrown away.
      await createAccount({ email, display_name: displayName, role: "client", clientIds: [clientId], password: makeTempPassword() + makeTempPassword() });
    } catch (e) {
      // Two clicks at once: the other one created it.
      if (!(await findProfile(email))) throw e;
    }
    profile = await findProfile(email);
  }

  const { data: access, error: accessError } = await admin.from("client_access").select("client_id").eq("user_id", profile?.id ?? "");
  if (accessError || !profile || profile.role !== "client" || access?.length !== 1 || access[0].client_id !== clientId) {
    throw new Error("The store's sign-in account does not match this store.");
  }

  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw new Error(error?.message ?? "No sign-in token.");
  return data.properties.hashed_token;
}
