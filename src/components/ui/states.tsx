/** Shimmering placeholder block (V2 Phase 5 loading skeletons). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-navy-100/70 ${className}`} />;
}

export function SkeletonCards({ count = 5 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-lg border border-navy-100 bg-white px-5 py-4 shadow-sm">
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="mt-3 h-8 w-1/3" />
          <Skeleton className="mt-2 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-2 px-5 py-4">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  );
}

export function LoadingState({ label = "Loading data..." }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 px-5 py-8 text-sm text-slate-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-navy-200 border-t-accent-600" aria-hidden />
      {label}
    </div>
  );
}

export function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="px-5 py-8 text-center">
      <p className="text-sm font-medium text-navy-900">{title}</p>
      {detail ? <p className="mt-1 text-xs text-slate-500">{detail}</p> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="px-5 py-8 text-center">
      <p className="text-sm font-medium text-red-700">Something went wrong</p>
      <p className="mt-1 text-xs text-slate-500">{message}</p>
      {onRetry ? (
        <button onClick={onRetry} className="mt-3 rounded-md border border-navy-200 px-3 py-1.5 text-xs font-medium text-navy-800 hover:bg-navy-50">
          Retry
        </button>
      ) : null}
    </div>
  );
}
