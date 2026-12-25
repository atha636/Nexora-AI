import { PauseCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import CompanySwitcher from '../components/layout/CompanySwitcher'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useAuth } from '../lib/auth'

/** What people see when their company is suspended. It never shows the operator's private note. */
export default function Suspended() {
  const { user, logout } = useAuth()
  return (
    <div className="grid h-full place-items-center p-6">
      <Card role="alert" className="max-w-md p-8 text-center">
        <PauseCircle className="mx-auto h-10 w-10 text-amber-400" aria-hidden />
        <h1 className="mt-4 text-xl font-semibold">{user?.organization.name} is suspended</h1>
        <p className="mt-2 text-sm text-slate-400">
          Access to this company is paused. Nothing has been deleted. Please contact your Nexora administrator to have it switched back on.
        </p>
        <div className="mt-4 flex justify-center">
          <CompanySwitcher />
        </div>
        <div className="mt-6 flex justify-center gap-2">
          {user?.is_platform_admin && <Link to="/platform" className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-navy-700">Platform console</Link>}
          <Button variant="outline" onClick={() => logout()}>Sign out</Button>
        </div>
      </Card>
    </div>
  )
}