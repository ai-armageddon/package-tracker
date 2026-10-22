/** Full-screen hint shown while a file is being dragged over the page. */
export function DropOverlay({ active }: { active: boolean }) {
  if (!active) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-gray-950/70 px-4 backdrop-blur-sm">
      <div className="rounded-xl border border-blue-500/60 bg-gray-900 px-6 py-5 text-center shadow-2xl shadow-blue-950/40">
        <p className="text-sm font-semibold text-blue-200">
          Drop TXT or JSON
        </p>
        <p className="mt-1 text-xs text-gray-500">
          Release to load the file
        </p>
      </div>
    </div>
  );
}
