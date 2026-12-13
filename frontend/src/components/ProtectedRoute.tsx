import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import Suspended from '../pages/Suspended'
import { Skeleton } from './ui/Card'

export default function ProtectedRoute() {
  const { user, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="grid h-full place-items-center" aria-busy="true">
        <div className="w-64 space-y-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-56" />
          <p className="text-xs text-slate-500">Signing you in…</p>
        </div>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  // A suspended company sees one calm screen. Operators looking in through a support view still get through.
  if (user.organization.status === 'suspended' && !user.support && !location.pathname.startsWith('/platform')) return <Suspended />
  return <Outlet />
}