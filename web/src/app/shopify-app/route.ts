import { NextResponse, type NextRequest } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { ensureClientForShop } from "@/lib/shopifyStores";
import { firstSyncProblem, SYNC_PROBLEM_TEXT } from "@/lib/syncProblem";
import { SHOP_DOMAIN_PATTERN, buildInstallUrl, signState, verifyShopifyHmac } from "@/lib/shopifyOAuth";
import { verifySessionToken } from "@/lib/shopifySession";
import { getShopifyClientSecret, redirectUri, shopifyEnv } from "@/lib/shopifyConfig";
import { APP_NAME } from "@/lib/appName";
import { EMAIL_PATTERN, MIN_PASSWORD_LENGTH, clientLoginsFor, createAccount } from "@/lib/accounts";

// The app's home inside the Shopify admin (the App URL's embedded view). A route handler, not a React
// page, so that Shopify's app-bridge.js is the very first script in <head> as Shopify requires, and so
// nothing here depends on third-party cookies (the request is checked with Shopify's session token or
// its signed query string).

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function html(body: string, apiKey: string, status = 200) {
  const doc = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="shopify-api-key" content="${esc(apiKey)}">
<script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(APP_NAME)}</title>
<style>
body{margin:0;background:#f6f6f7;color:#202223;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:760px;margin:0 auto;padding:24px 16px}
.card{background:#fff;border-radius:12px;box-shadow:0 1px 0 rgba(26,26,26,.07),0 0 0 1px rgba(26,26,26,.05);padding:20px;margin-bottom:16px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 8px}p{margin:0 0 10px}ul{margin:0 0 4px;padding-left:20px}li{margin-bottom:4px}
.badge{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600}
.ok{background:#cdfee1;color:#0c5132}.wait{background:#ffeab5;color:#5e4200}.off{background:#e4e5e7;color:#44474a}
a{color:#005bd3}.muted{color:#6d7175}label{display:block;font-weight:600;margin:10px 0 4px}input{box-sizing:border-box;width:100%;border:1px solid #8a8a8a;border-radius:8px;padding:8px 10px;font:inherit}button.btn{border:0;cursor:pointer;margin-top:14px}button.btn:disabled{opacity:.5}.err{color:#8e1f0b;margin-top:10px}.btn{display:inline-block;background:#303030;color:#fff;border-radius:8px;padding:8px 14px;text-decoration:none;font-weight:600}
</style></head><body><div class="wrap">${body}</div></body></html>`;
  return new NextResponse(doc, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Shopify shows the app inside its admin; only that origin may frame it.
      "content-security-policy": "frame-ancestors https://*.myshopify.com https://admin.shopify.com;",
      "cache-control": "no-store",
    },
  });
}

function message(title: string, text: string, apiKey: string, status = 200) {
  return html(`<div class="card"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p></div>`, apiKey, status);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  let apiKey = "";
  let secret = "";
  try {
    apiKey = shopifyEnv().clientId;
    secret = await getShopifyClientSecret();
  } catch {
    return message("Not set up", "This app has not been fully configured yet.", apiKey, 500);
  }

  // Who is asking: Shopify's session token, or its signed query string.
  const token = params.get("id_token");
  let shop = token ? (verifySessionToken(token, secret, apiKey)?.shop ?? "") : "";
  if (!shop) {
    const q = (params.get("shop") ?? "").toLowerCase();
    if (SHOP_DOMAIN_PATTERN.test(q) && verifyShopifyHmac(params, secret)) shop = q;
  }
  if (!shop) return message("Open this app from your Shopify admin", "This page is meant to be opened inside Shopify.", apiKey, 400);

  const admin = getAdminClient();
  const { data: client } = await admin
    .from("clients")
    .select("client_id, display_name, sync_enabled, pending_approval, paused_at, shopify_connected_at, initial_sync_done")
    .ilike("shopify_store_domain", shop)
    .maybeSingle();

  // Not installed (or the token is missing): authenticate with OAuth first -- breaking out of the
  // Shopify admin frame, which the authorize page cannot be shown inside.
  if (!client || !client.shopify_connected_at) {
    const resolved = await ensureClientForShop(shop);
    if (!resolved) return message("Couldn't start", "Please try again in a moment.", apiKey, 500);
    const { scopes } = shopifyEnv();
    const url = buildInstallUrl({ shop, clientId: apiKey, scopes, redirectUri: redirectUri(), state: signState(resolved.clientId, secret) });
    return html(
      `<div class="card"><h1>Connecting your store</h1><p class="muted">Approve the read-only access on the next screen.</p>
       <p><a class="btn" href="${esc(url)}" target="_top">Continue</a></p></div>
       <script>try{window.open(${JSON.stringify(url)},"_top")}catch(e){}</script>`,
      apiKey
    );
  }

  const { siteUrl } = shopifyEnv();
  const { data: last } = await admin
    .from("shopify_daily_sales")
    .select("fetched_at")
    .eq("client_id", client.client_id as string)
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lastUpdate = last?.fetched_at ? new Date(last.fetched_at as string).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : null;

  const syncProblem =
    client.sync_enabled && !client.initial_sync_done
      ? await firstSyncProblem(admin, client.client_id as string, client.shopify_connected_at as string | null)
      : null;

  let badge = '<span class="badge ok">Active</span>';
  let line = "Your store's reports are updated every morning.";
  if (client.paused_at) {
    badge = '<span class="badge off">Paused</span>';
    line = "Reporting for this store is paused.";
  } else if (client.pending_approval) {
    badge = '<span class="badge wait">Setup in progress</span>';
    line = "Your store is connected. Reporting starts once your reporting team has approved it.";
  } else if (client.sync_enabled && !client.initial_sync_done && syncProblem) {
    badge = `<span class="badge off">${esc(SYNC_PROBLEM_TEXT[syncProblem].label)}</span>`;
    line = SYNC_PROBLEM_TEXT[syncProblem].detail;
  } else if (client.sync_enabled && !client.initial_sync_done) {
    badge = '<span class="badge wait">Syncing</span>';
    line = "Your store is connected and your first reports are being prepared. They usually appear on your dashboard within about 15 minutes. Create your dashboard login below while you wait.";
  } else if (!client.sync_enabled) {
    badge = '<span class="badge wait">Connected</span>';
    line = "Your store is connected. Reports start after syncing is switched on.";
  }

  // A store that installed from the App Store has no dashboard login yet: let the merchant create one
  // here (brand, email, password). Your reports start syncing as soon as the store is connected.
  const needsSignup = !client.paused_at && (await clientLoginsFor(client.client_id as string)).length === 0;
  const signup = needsSignup
    ? `<div class="card" id="signup"><h1>Create your dashboard login</h1>
      <p class="muted">Your reports are shown on the ${esc(APP_NAME)} dashboard. Choose the login you will use there.</p>
      <form id="signup-form" novalidate>
        <label for="brand">Brand name</label><input id="brand" name="brand" maxlength="80" required value="${esc((client.display_name as string) ?? "")}">
        <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required>
        <label for="password">Password (at least ${MIN_PASSWORD_LENGTH} characters)</label><input id="password" name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD_LENGTH}" required>
        <label for="confirm">Confirm password</label><input id="confirm" name="confirm" type="password" autocomplete="new-password" required>
        <button class="btn" type="submit" id="signup-btn">Create login</button>
        <p class="err" id="signup-err" hidden></p>
      </form></div>
      <script>
      (function(){
        var f=document.getElementById("signup-form"),b=document.getElementById("signup-btn"),e=document.getElementById("signup-err");
        function fail(m){e.textContent=m;e.hidden=false;b.disabled=false;}
        f.addEventListener("submit",async function(ev){
          ev.preventDefault();e.hidden=true;
          var brand=f.brand.value.trim(),email=f.email.value.trim(),pw=f.password.value,cf=f.confirm.value;
          if(!brand||!email){return fail("Please fill in your brand name and email.");}
          if(pw.length<${MIN_PASSWORD_LENGTH}){return fail("The password needs at least ${MIN_PASSWORD_LENGTH} characters.");}
          if(pw!==cf){return fail("The two passwords don't match.");}
          b.disabled=true;
          try{
            var token=await window.shopify.idToken();
            var r=await fetch(location.pathname,{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+token},body:JSON.stringify({brand:brand,email:email,password:pw})});
            var j=await r.json().catch(function(){return {};});
            if(!r.ok||!j.ok){return fail(j.error||"Something went wrong. Please try again.");}
            document.getElementById("signup").innerHTML='<h1>Your login is ready</h1><p>Sign in at <a href="${esc(siteUrl)}/login" target="_blank" rel="noopener">${esc(siteUrl.replace(/^https?:\/\//, ""))}/login</a> with <strong></strong>.</p><p class="muted">Your first reports appear there within about 15 minutes of installing.</p>';
            document.querySelector("#signup strong").textContent=email;
          }catch(x){fail("Couldn't reach the server. Please try again.");}
        });
      })();
      </script>`
    : "";

  // Shopify's remedy for a refused refresh token is a fresh OAuth round trip when the merchant reopens
  // the app: one click here, no uninstall needed. It brings a new token pair and restarts the first sync.
  const reconnect =
    syncProblem === "token"
      ? (() => {
          const { scopes } = shopifyEnv();
          const url = buildInstallUrl({ shop, clientId: apiKey, scopes, redirectUri: redirectUri(), state: signState(client.client_id as string, secret) });
          return `<p><a class="btn" href="${esc(url)}" target="_top">Reconnect your store</a></p>`;
        })()
      : "";

  return html(
    `${signup}<div class="card"><h1>${esc(APP_NAME)}</h1>
      <p>${badge}</p><p>${esc(line)}</p>${reconnect}
      ${lastUpdate ? `<p class="muted">Latest data update: ${esc(lastUpdate)}</p>` : ""}
      <p><a class="btn" href="${esc(siteUrl)}/login" target="_blank" rel="noopener">Open the reporting dashboard</a></p>
      <p class="muted">The dashboard is for your reporting team and opens in a new tab.</p></div>
    <div class="card"><h2>What this app reads</h2><ul>
      <li>Orders: dates, totals, discounts, payment and fulfillment status, and products ordered.</li>
      <li>Customers: names, email addresses and phone numbers shown on orders, to group repeat customers.</li>
      <li>Products and inventory: product titles, listings, stock levels, locations, sales channels and markets.</li>
      <li>Sales and visitor figures from Shopify's own analytics, reports and marketing events.</li>
      <li>Discounts, gift cards, shipping settings and Shopify Payments payouts, to explain order totals.</li></ul>
      <p class="muted">The app only reads. It never creates, edits or deletes anything in your store.</p></div>
    <div class="card"><h2>Disconnect</h2>
      <p>Uninstall the app any time from <strong>Settings &rsaquo; Apps and sales channels</strong> in your Shopify admin. Shopify then revokes our access, so nothing more can be read, and your data is erased within 48 hours.</p>
      <p><a href="${esc(siteUrl)}/privacy" target="_blank" rel="noopener">Privacy policy</a> &middot;
         <a href="${esc(siteUrl)}/terms" target="_blank" rel="noopener">Terms</a> &middot;
         <a href="${esc(siteUrl)}/support" target="_blank" rel="noopener">Support</a></p></div>`,
    apiKey
  );
}

// Merchant sign-up from the app home: creates the store's own client login (role "client", this one store,
// password chosen by the merchant). Trust comes from Shopify's session token: only someone signed in to
// that store's Shopify admin can get one. Syncing is already on from the install.
export async function POST(request: NextRequest) {
  const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
  let apiKey: string;
  let secret: string;
  try {
    apiKey = shopifyEnv().clientId;
    secret = await getShopifyClientSecret();
  } catch {
    return json({ error: "This app has not been fully configured yet." }, 500);
  }

  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const shop = token ? verifySessionToken(token, secret, apiKey)?.shop : null;
  if (!shop) return json({ error: "Please reopen the app from your Shopify admin and try again." }, 401);

  let body: { brand?: unknown; email?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const brand = typeof body.brand === "string" ? body.brand.trim().slice(0, 80) : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!brand) return json({ error: "Please enter your brand name." }, 400);
  if (!EMAIL_PATTERN.test(email)) return json({ error: "That email doesn't look valid." }, 400);
  if (password.length < MIN_PASSWORD_LENGTH) return json({ error: `The password needs at least ${MIN_PASSWORD_LENGTH} characters.` }, 400);

  const admin = getAdminClient();
  const { data: client } = await admin
    .from("clients")
    .select("client_id, shopify_connected_at, paused_at")
    .ilike("shopify_store_domain", shop)
    .maybeSingle();
  if (!client || !client.shopify_connected_at) return json({ error: "Your store isn't connected yet. Please reopen the app." }, 409);
  if (client.paused_at) return json({ error: "Reporting for this store is paused. Please contact your reporting team." }, 409);
  if ((await clientLoginsFor(client.client_id as string)).length > 0) {
    return json({ error: "This store already has a dashboard login. Use it to sign in, or ask your reporting team to reset it." }, 409);
  }

  try {
    await createAccount({ email, display_name: brand, role: "client", clientIds: [client.client_id as string], password });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/already (been )?registered|already exists/i.test(msg)) {
      return json({ error: "That email already has a login. Use a different email, or ask your reporting team to link it." }, 409);
    }
    return json({ error: "Couldn't create the login. Please try again." }, 500);
  }
  await admin.from("clients").update({ display_name: brand }).eq("client_id", client.client_id as string);
  return json({ ok: true });
}
