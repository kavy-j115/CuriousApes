// Logins whose password must not change from inside the app.
//
// The Shopify App Store review login is shared with every reviewer through the listing's testing
// instructions, and Shopify requires those credentials to keep working after the app is published.
// If one reviewer changed the password, the next one would get "Invalid login credentials". So for
// these accounts the Change password link is hidden and the change action refuses. An admin can still
// reset the password from the admin pages on purpose (then update the listing).
const PASSWORD_LOCKED_EMAILS = new Set(["shopify-test@curiousapes.in"]);

export function isPasswordLocked(email: string | null | undefined): boolean {
  return !!email && PASSWORD_LOCKED_EMAILS.has(email.trim().toLowerCase());
}
