/** Pure boot-time download reconciliation — ported from SOURCE src/lib/download-reconcile.ts. */

export function staleDownloadIds(
  registry: Record<string, { status?: unknown }>,
  liveIds: Iterable<string>
): string[] {
  const live = new Set(liveIds);
  return Object.entries(registry ?? {})
    .filter(([id, item]) => {
      const status = item?.status;
      return (status === "queued" || status === "downloading" || status === "finalizing") && !live.has(id);
    })
    .map(([id]) => id);
}
