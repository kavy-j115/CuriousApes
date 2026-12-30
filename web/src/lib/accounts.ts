import { getAdminClient } from "@/lib/supabase/admin";
import { isShopLogin } from "@/lib/auth/lockedLogins";
import { MIN_PASSWORD_LENGTH } from "@/lib/passwordRules";

// Creating logins, shared by the admin pages (staff and client logins) and the merchant sign-up in the
// Shopify app home. Server-only: uses the service-role client.

export function makeTempPassword(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export { MIN_PASSWORD_LENGTH };

// Creates a Supabase Auth account + its profile + (optionally) client access.
// - Without `password`: a temporary password is generated, returned ONCE (never stored), and the person
//   must choose their own at first login.
// - With `password` (the person chose it themselves, e.g. merchant sign-up): no forced change.
export async function createAccount(input: {
  email: string;
  display_name: string | null;
  role: "admin" | "user" | "client";
  clientIds: string[];
  phone?: string | null;
  team?: string | null;
  password?: string;
}): Promise<{ email: string; tempPassword: string | null }> {
  const admin = getAdminClient();
  const chosen = input.password ?? null;
  const password = chosen ?? makeTempPassword();

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.email,
    password,
    email_confirm: true,
  });
  if (createError || !created.user) {
    throw new Error(createError?.message ?? "Failed to create the account.");
  }

  const { error: profileError } = await admin.from("user_profiles").insert({
    id: created.user.id,
    role: input.role,
    display_name: input.display_name,
    email: input.email,
    phone: input.phone ?? null,
    team: input.team ?? null,
    must_change_password: chosen === null,
  });
  if (profileError) throw new Error(profileError.message);

  if (input.clientIds.length > 0) {
    const { error: accessError } = await admin
      .from("client_access")
      .insert(input.clientIds.map((client_id) => ({ user_id: created.user!.id, client_id })));
    if (accessError) throw new Error(accessError.message);
  }

  return { email: input.email, tempPassword: chosen === null ? password : null };
}

// The client-role login(s) that belong to one client (a client's own login, not agency staff, and not
// the automatic one behind the Shopify app's "Open the reporting dashboard").
export async function clientLoginsFor(clientId: string): Promise<{ id: string; email: string | null }[]> {
  const admin = getAdminClient();
  const { data: access } = await admin.from("client_access").select("user_id").eq("client_id", clientId);
  const ids = (access ?? []).map((a) => a.user_id as string);
  if (ids.length === 0) return [];
  const { data: profiles } = await admin.from("user_profiles").select("id, email").in("id", ids).eq("role", "client");
  return (profiles ?? [])
    .map((p) => ({ id: p.id as string, email: (p.email as string | null) ?? null }))
    .filter((p) => !isShopLogin(p.email));
}
