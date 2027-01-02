import type { Organization, Quote } from '../../lib/types'
import { formatDate } from '../../lib/format'
import CompanyLogo from '../company/CompanyLogo'
import { formatMoney } from './quoteUtils'

/** The page the customer gets. Always black on white, on screen and on paper, whatever the app's theme. */
export default function QuoteDocument({ quote: q, org }: { quote: Quote; org: Organization }) {
  const invoice = !!q.invoice_number
  return (
    <article className="nx-paper" aria-label={invoice ? 'Invoice' : 'Quote'}>
      <header className="nx-paper-row">
        <div>
          <CompanyLogo org={org} size={48} />
          <p className="nx-paper-company">{org.name}</p>
          {q.seller_details && <p className="nx-paper-pre nx-paper-muted">{q.seller_details}</p>}
        </div>
        <div className="nx-paper-right">
          <h2 style={org.brand_color ? { color: org.brand_color } : undefined}>{invoice ? 'Invoice' : 'Quote'}</h2>
          <p>{q.invoice_number ?? q.number}</p>
          <p className="nx-paper-muted">Date: {formatDate(q.invoiced_at ?? q.created_at)}</p>
          {invoice ? (
            <>
              {q.due_date && <p className="nx-paper-muted">Due: {formatDate(q.due_date)}</p>}
              <p className="nx-paper-muted">Quote ref: {q.number}</p>
            </>
          ) : (
            q.valid_until && <p className="nx-paper-muted">Valid until: {formatDate(q.valid_until)}</p>
          )}
          {q.paid_at && <p className="nx-paper-paid">PAID {formatDate(q.paid_at)}</p>}
        </div>
      </header>

      <section>
        <p className="nx-paper-muted">{invoice ? 'Billed to' : 'Prepared for'}</p>
        <p><strong>{q.customer_name}</strong></p>
        {q.customer_company && <p>{q.customer_company}</p>}
        {q.customer_email && <p>{q.customer_email}</p>}
      </section>

      <h3>{q.title}</h3>
      <div className="nx-paper-scroll">
        <table>
          <thead>
            <tr><th>Description</th><th>Qty</th><th>Price</th><th>Amount</th></tr>
          </thead>
          <tbody>
            {q.items.map((i, n) => (
              <tr key={n}>
                <td>{i.description}</td>
                <td>{i.quantity}</td>
                <td>{formatMoney(i.unit_price)}</td>
                <td>{formatMoney(i.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="nx-paper-totals">
        <dt>Subtotal</dt><dd>{formatMoney(q.subtotal)}</dd>
        <dt>Tax ({q.tax_percent}%)</dt><dd>{formatMoney(q.tax)}</dd>
        <dt className="nx-paper-grand">Total</dt><dd className="nx-paper-grand">{formatMoney(q.total)}</dd>
      </dl>
      {q.notes && <p className="nx-paper-pre">{q.notes}</p>}
    </article>
  )
}
