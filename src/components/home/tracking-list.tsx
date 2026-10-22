"use client";

interface TrackedPackagesHeaderProps {
  count: number;
  checking: boolean;
  onCheckAll: () => void;
}

export function TrackedPackagesHeader({
  count,
  checking,
  onCheckAll,
}: TrackedPackagesHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h2 className="flex items-center gap-2.5 text-base font-semibold">
        Tracked Packages
        <span className="rounded-full border border-gray-800 bg-gray-900 px-2.5 py-0.5 text-xs font-medium text-gray-400">
          {count}
        </span>
      </h2>
      <button
        onClick={onCheckAll}
        disabled={checking}
        className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium shadow-lg shadow-emerald-950/30 transition-all duration-200 hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50"
      >
        {checking ? (
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            Checking...
          </span>
        ) : (
          "Check Now"
        )}
      </button>
    </div>
  );
}

export function TrackingListSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="rounded-xl border border-gray-800 bg-gray-900/60 p-5"
        >
          <div className="skeleton h-3.5 w-40 rounded" />
          <div className="skeleton mt-3.5 h-3 w-2/3 max-w-xs rounded" />
          <div className="skeleton mt-3 h-3 w-24 rounded" />
        </div>
      ))}
    </div>
  );
}

export function EmptyTrackingState() {
  return (
    <div className="rounded-xl border border-dashed border-gray-800 bg-gray-900/40 px-6 py-12 text-center animate-fade-in">
      <div className="mb-3 text-3xl opacity-80">📭</div>
      <p className="text-sm font-medium text-gray-300">No packages yet</p>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-gray-500">
        Add your first tracking number above, or drop a TXT/JSON file
        anywhere on this page to import in bulk.
      </p>
    </div>
  );
}
