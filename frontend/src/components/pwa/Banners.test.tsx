import { Download, Smartphone } from 'lucide-react'
import { useInstallPrompt } from '../../pwa/useInstallPrompt'
import { useToast } from '../ui/Toast'
import { Button } from '../ui/Button'

function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

/** Shown in Settings. Chrome/Edge/Android get a real one-click install; iOS Safari never exposes that
 *  API, so it gets the "Add to Home Screen" steps instead; everyone already installed sees that instead. */
export default function InstallCard() {
  const { canInstall, installed, install } = useInstallPrompt()
  const toast = useToast()

  if (installed) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-300">
        <Smartphone className="size-5 text-emerald-400" aria-hidden /> Nexora is installed on this device.
      </p>
    )
  }

  if (canInstall) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-300">Install Nexora for a full-screen app and a home-screen icon.</p>
        <Button
          onClick={async () => {
            const outcome = await install()
            if (outcome === 'accepted') toast.success('Nexora installed')
          }}
        >
          <Download className="size-4" aria-hidden /> Install app
        </Button>
      </div>
    )
  }

  if (isIOS()) {
    return (
      <p className="text-sm text-slate-300">
        On iPhone or iPad: open this page in Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
      </p>
    )
  }

  return <p className="text-sm text-slate-400">Open this page in Chrome or Edge to install it as an app, or use your browser’s menu for an “Install app” or “Add to Home Screen” option.</p>
}