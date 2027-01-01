import { useMutation } from '@tanstack/react-query'
import { MailCheck } from 'lucide-react'
import { useT } from '../../i18n'
import { authApi, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'

/** A quiet reminder until the person has opened the confirmation link. Nothing else is locked. */
export default function VerifyEmailBanner() {
  const { user } = useAuth()
  if (!user?.email_verification_available || user.email_verified) return null
  return <Reminder email={user.email} />
}

function Reminder({ email }: { email: string }) {
  const { t } = useT()
  const send = useMutation({ mutationFn: authApi.resendVerification })
  return (
    <div className="print:hidden flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-navy-800 px-4 py-2 text-sm">
      <MailCheck className="h-4 w-4 text-brand" aria-hidden />
      <span>{t('verify.banner', { email })}</span>
      {send.isSuccess ? (
        <span role="status" className="text-brand">
          {t('verify.sent')}{' '}
          {send.data.dev_verify_link && (
            <a href={send.data.dev_verify_link} className="underline">{t('verify.devLink')}</a>
          )}
        </span>
      ) : (
        <button onClick={() => send.mutate()} disabled={send.isPending} className="font-medium text-brand underline disabled:opacity-60">
          {send.isPending ? t('verify.sending') : t('verify.send')}
        </button>
      )}
      {send.isError && <span role="alert" className="text-red-400">{errorMessage(send.error)}</span>}
    </div>
  )
}
