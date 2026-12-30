import { getSupabase, getClients } from "@/lib/dashboardData";
import { resolveSelectedClient } from "@/lib/selectedClient";
import { getCurrentProfile } from "@/lib/auth/profile";
import { firstSyncProblem, SYNC_PROBLEM_TEXT, type SyncProblem } from "@/lib/syncProblem";
import { isShopLogin } from "@/lib/auth/lockedLogins";
import { clientLoginsFor } from "@/lib/accounts";
import StoreLoginForm from "../_components/StoreLoginForm";

type Tone = "good" | "warn" | "bad" | "idle";

const TONE: Record<Tone, string> = {
  good: "bg-status-good/10 text-status-good",
  warn: "bg-status-warning/10 text-status-warning",
  bad: "bg-status-bad/10 text-status-bad",
  idle: "bg-zinc-800 text-zinc-300",
};

function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>{children}</span>;
}

function when(iso: string | null | undefined): string {
  if (!iso) return "Not yet";
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

type StoreRow = {
  display_name: string;
  shopify_store_domain: string | null;
  shopify_connected_at: string | null;
  sync_enabled: boolean;
  paused_at: string | null;
  pause_reason: string | null;
  initial_sync_done: boolean;
  pending_approval: boolean | null;
  meta_ad_account_id: string | null;
  ga4_property_id: string | null;
  created_at: string;
};

// One plain-language status for the store, in the order a client would ask the questions:
// is it connected, is it paused, has the first sync finished, is the data recent.
function storeStatus(
  c: StoreRow,
  lastSynced: string | null,
  latestOrder: string | null,
  problem: SyncProblem
): { tone: Tone; label: string; detail: string } {
  if (!c.shopify_store_domain) {
    return { tone: "idle", label: "Not connected", detail: "No Shopify store is connected to this account yet." };
  }
  if (c.paused_at) {
    return c.pause_reason === "shopify_uninstalled"
      ? { tone: "bad", label: "Disconnected", detail: "The app was removed from your Shopify store. Install it again to resume; the days in between are filled in automatically." }
      : { tone: "bad", label: "Paused", detail: "Syncing is paused for this store. Contact your reporting team to resume it." };
  }
  if (c.pending_approval) {
    return { tone: "warn", label: "Setup in progress", detail: "Your reporting team is finishing setup. Syncing starts once it is done." };
  }
  if (!c.sync_enabled) {
    return { tone: "idle", label: "Connected, sync off", detail: "Your store is connected but syncing is switched off, so reports are not updating." };
  }
  if (!c.initial_sync_done && problem) {
    return { tone: "bad", ...SYNC_PROBLEM_TEXT[problem] };
  }
  if (!c.initial_sync_done) {
    return { tone: "warn", label: "Syncing", detail: "Your first reports are being prepared. They usually appear within about 15 minutes." };
  }
  if (!lastSynced && !latestOrder) {
    return { tone: "warn", label: "Waiting for data", detail: "The first sync finished but this store has no orders to show yet." };
  }
  // Staleness can only be judged when the sales feed has a fetch time (it is empty until Shopify
  // approves the app's protected customer data access); otherwise a finished first sync is enough.
  const hours = lastSynced ? (Date.now() - new Date(lastSynced).getTime()) / 3_600_000 : 0;
  return hours > 48
    ? { tone: "warn", label: "Delayed", detail: "Data has not refreshed in over 2 days. Your reporting team has been alerted." }
    : { tone: "good", label: "Up to date", detail: "Your store is connected and syncing normally." };
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client } = await searchParams;
  const supabase = await getSupabase();
  const [profile, clients] = await Promise.all([getCurrentProfile(supabase), getClients()]);
  const selectedClient = await resolveSelectedClient(client, clients ?? []);

  const [{ data: store }, shopifyLast, metaLast, latestOrderRow] = selectedClient
    ? await Promise.all([
        supabase
          .from("clients")
          .select("display_name, shopify_store_domain, shopify_connected_at, sync_enabled, paused_at, pause_reason, initial_sync_done, pending_approval, meta_ad_account_id, ga4_property_id, created_at")
          .eq("client_id", selectedClient)
          .maybeSingle(),
        supabase.from("shopify_daily_sales").select("fetched_at").eq("client_id", selectedClient).order("fetched_at", { ascending: false }).limit(1),
        supabase.from("raw_meta_insights").select("fetched_at").eq("client_id", selectedClient).order("fetched_at", { ascending: false }).limit(1),
        supabase.from("daily_business_metrics").select("order_date").eq("client_id", selectedClient).order("order_date", { ascending: false }).limit(1),
      ])
    : [{ data: null }, { data: null }, { data: null }, { data: null }];

  const lastShopify = (shopifyLast.data?.[0]?.fetched_at as string | undefined) ?? null;
  const lastMeta = (metaLast.data?.[0]?.fetched_at as string | undefined) ?? null;
  const latestOrder = (latestOrderRow.data?.[0]?.order_date as string | undefined) ?? null;
  const row = store as StoreRow | null;
  const problem =
    row && selectedClient && !row.initial_sync_done ? await firstSyncProblem(supabase, selectedClient, row.shopify_connected_at) : null;
  // Only for a merchant who came in through Shopify; row is set only for a store they can see.
  const viaShopify = isShopLogin(profile?.email);
  const emailLogin = viaShopify && row && selectedClient ? (await clientLoginsFor(selectedClient))[0] : undefined;
  const status = row ? storeStatus(row, lastShopify, latestOrder, problem) : null;

  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-xl font-semibold text-zinc-50">Profile</h1>

      {!row && <p className="text-sm text-zinc-500">No store is linked to this account.</p>}

      {row && status && (
        <div className="flex flex-col gap-4">
          <section className="rounded-lg border border-zinc-900 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-zinc-50">{row.display_name}</p>
                {row.shopify_store_domain && <p className="mt-0.5 text-xs text-zinc-500">{row.shopify_store_domain}</p>}
              </div>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            <p className="mt-3 text-sm text-zinc-300">{status.detail}</p>
          </section>

          <section className="rounded-lg border border-zinc-900 p-4">
            <p className="mb-3 text-sm font-semibold text-zinc-100">Data sources</p>
            <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
              <dt className="text-zinc-500">Shopify</dt>
              <dd className="text-zinc-200">{row.shopify_store_domain ? `Connected ${when(row.shopify_connected_at)}` : "Not connected"}</dd>
              <dt className="text-zinc-500">Latest order</dt>
              <dd className="text-zinc-200">{latestOrder ? new Date(latestOrder).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "No orders yet"}</dd>
              <dt className="text-zinc-500">Meta Ads</dt>
              <dd className="text-zinc-200">{row.meta_ad_account_id ? `Connected${lastMeta ? ` · last synced ${when(lastMeta)}` : ""}` : "Not connected"}</dd>
              <dt className="text-zinc-500">Google Analytics</dt>
              <dd className="text-zinc-200">{row.ga4_property_id ? "Connected" : "Not connected"}</dd>
            </dl>
          </section>

          <section className="rounded-lg border border-zinc-900 p-4">
            <p className="mb-3 text-sm font-semibold text-zinc-100">Account</p>
            <dl className="grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
              <dt className="text-zinc-500">Login email</dt>
              <dd className="text-zinc-200">{viaShopify ? "Signed in through Shopify" : (profile?.email ?? "—")}</dd>
              <dt className="text-zinc-500">Member since</dt>
              <dd className="text-zinc-200">{when(row.created_at)}</dd>
            </dl>
          </section>

          {viaShopify && (
            <section className="rounded-lg border border-zinc-900 p-4">
              <p className="mb-1 text-sm font-semibold text-zinc-100">Email login</p>
              {emailLogin ? (
                <p className="text-sm text-zinc-400">You can also sign in on this website with {emailLogin.email}.</p>
              ) : (
                <>
                  <p className="mb-3 text-sm text-zinc-400">Optional. Set one to sign in without going through Shopify.</p>
                  <StoreLoginForm />
                </>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
