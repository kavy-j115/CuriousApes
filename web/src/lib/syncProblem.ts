// A store's first sync can fail (token refused, Shopify unreachable). The pipeline records that as a
// sync_failure_* alert but the store stays "not synced yet" -- without this check the merchant would
// see "Syncing" forever. Only failures recorded AFTER the store was (re)connected count, so an old
// failure from before a reinstall never shows.

export type SyncProblem = "token" | "sync" | null;

type AlertReader = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: string) => {
        in: (col: string, vals: string[]) => {
          gt: (col: string, val: string) => PromiseLike<{ data: { alert_type: string }[] | null }>;
        };
      };
    };
  };
};

export async function firstSyncProblem(db: unknown, clientId: string, connectedAt: string | null): Promise<SyncProblem> {
  if (!connectedAt) return null;
  const { data } = await (db as AlertReader)
    .from("alerts")
    .select("alert_type")
    .eq("client_id", clientId)
    .in("alert_type", ["sync_failure_shopify_token", "sync_failure_shopify_sync"])
    .gt("created_at", connectedAt);
  if (!data || data.length === 0) return null;
  return data.some((a) => a.alert_type === "sync_failure_shopify_token") ? "token" : "sync";
}

export const SYNC_PROBLEM_TEXT: Record<Exclude<SyncProblem, null>, { label: string; detail: string }> = {
  token: {
    label: "Sync problem",
    detail:
      "We could not get access to your store. Open the app from your Shopify admin and choose Reconnect (if you removed the app, install it again). Your reports then start within a few minutes.",
  },
  sync: {
    label: "Sync problem",
    detail: "We hit a problem while preparing your first reports. Your reporting team has been alerted and is looking into it.",
  },
};
