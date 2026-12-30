/** Shown while a page's code is being fetched: three rings turning in 3D. */
export function PageLoader({ className = '' }: { className?: string }) {
  return (
    <div role="status" className={`flex items-center gap-4 text-sm text-slate-500 ${className}`}>
      <span className="nx-orbit" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      Loading…
    </div>
  )
}
