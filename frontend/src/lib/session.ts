/** Who a login token is for and which company it opens. Only used to notice that another tab changed either of
 *  them; the server is what actually checks the token. */
export function sessionKey(token: string | null): string {
  if (!token) return ''
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const { sub, org } = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')))
    return `${sub ?? ''}:${org ?? ''}`
  } catch {
    return token // unreadable: treat any change as a different session
  }
}

/** A full load, so nothing from the previous company survives in memory. */
export const reloadApp = () => window.location.assign('/dashboard')