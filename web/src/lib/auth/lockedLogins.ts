// Logins whose password must not change from inside the app.
//
// The Shopify App Store review login is shared with every reviewer through the listing's testing
// instructions, and Shopify requires those credentials to keep working after the app is published.
// If one reviewer changed the password, the next one would get "Invalid login credentials". So for
// these accounts the Change password link is hidden and the change action refuses. An admin can still
// reset the password from the admin pages on purpose (then update the listing).
const PASSWORD_LOCKED_EMAILS = new Set(["shopify-test@curiousapes.in"]);

// Logins made for "Open the reporting dashboard" inside Shopify (lib/shopLogin.ts). Nobody knows
// their password and the address receives no mail: the only way in is from that store's Shopify admin.
export const SHOP_LOGIN_DOMAIN = "shop-login.curiousapes.in";

export function isShopLogin(email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase().endsWith(`@${SHOP_LOGIN_DOMAIN}`);
}

export function isPasswordLocked(email: string | null | undefined): boolean {
  return !!email && (isShopLogin(email) || PASSWORD_LOCKED_EMAILS.has(email.trim().toLowerCase()));
}
