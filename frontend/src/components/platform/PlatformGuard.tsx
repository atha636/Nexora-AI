import { Outlet } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import ComingSoon from '../../pages/ComingSoon'

/**
 * Hides the console from everyone who is not a platform operator. This is only tidiness: the server answers every
 * console request from anyone else with "not found", whatever this screen shows.
 */
export default function PlatformGuard() {
  const { user } = useAuth()
  if (!user?.is_platform_admin || user.support) return <ComingSoon title="Page not found" />
  return <Outlet />
}