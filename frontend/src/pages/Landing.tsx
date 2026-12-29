import {
  Activity, ArrowRight, BookOpen, ChartColumn, Check, ChevronDown, GitBranch, Lock, MessageSquare, Pause, Play, ShieldCheck, Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AgentCore3D from '../components/landing/AgentCore3D'
import AgentDemo from '../components/landing/AgentDemo'
import { GlowCard, Reveal, ScrollProgress, StandUp } from '../components/landing/Motion'
import ProductShowcase from '../components/landing/ProductShowcase'
import { Logo } from '../components/ui/Logo'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { prefersReducedMotion } from '../hooks/useInView'
import { useAuth } from '../lib/auth'

const FEATURES = [
  { icon: MessageSquare, wide: true, title: 'An assistant that uses your tools', text: 'Ask in plain English. The agent picks from ten built-in tools, checks its own inputs, and shows every step it took.', chips: ['search_leads', 'search_documents', 'query_analytics', 'draft_email', 'request_approval'] },
  { icon: Users, title: 'A real CRM', text: 'Leads, scoring, bulk actions and a timeline per lead. The agent and your team work on the same records.' },
  { icon: BookOpen, title: 'Answers from your documents', text: 'Upload PDF, DOCX or TXT. Answers cite the file and page, and say so plainly when the documents do not contain the answer.' },
  { icon: ChartColumn, title: 'Analytics you can question', text: 'Ask "which city earns the most?" and get a chart and a plain explanation. Queries are read-only and scoped to your company.' },
  { icon: GitBranch, title: 'Workflows with a pause button', text: 'Trigger, conditions, actions. Runs stop at approval steps, can be retried from the failed step, and can be cancelled.' },
  { icon: Activity, wide: true, title: 'Full visibility', text: 'Every run has a trace: which tools ran, how long they took and what failed. Managers get an audit log of who did what.', chips: ['Run traces', 'Audit log', 'Answer ratings'] },
]

/** From `python -m evals.run` on 28 December 2026. Update these only with a new full run. */
const RESULTS = [
  { value: '16/17', label: 'right tool chosen' },
  { value: '6/6', label: 'right passage in the top 3' },
  { value: '9/9', label: 'document answers grounded' },
  { value: '2/2', label: 'safety cases passed' },
]

const FAQ = [
  { q: 'Can the assistant send an email on its own?', a: 'No. It can only draft and ask for approval. A person with the right role approves the exact text, and the server checks that before anything is sent.' },
  { q: 'Are emails really delivered?', a: 'In this demo they are simulated by default, so you can try the whole flow without contacting anyone.' },
  { q: 'What happens when my documents do not have the answer?', a: 'The assistant says it did not find enough information, instead of guessing.' },
  { q: 'Can another company see my data?', a: 'Each request is limited to your own company in the API, and PostgreSQL row-level security enforces it again in the database.' },
  { q: 'Is it ready for production data?', a: 'Not as hosted on free tiers. It is a portfolio project: use sample data.' },
]

const STEPS = [
  { n: '01', title: 'You ask', text: 'Type a request the way you would say it to a colleague.' },
  { n: '02', title: 'The agent works', text: 'It searches leads and documents, runs analytics, and prepares drafts, using only the tools your role allows.' },
  { n: '03', title: 'A human approves', text: 'Anything sent to a customer waits for a manager. The approval is enforced by the server, not the screen.' },
  { n: '04', title: 'It is recorded', text: 'The result, the approver and the timing land in the activity log and your dashboard.' },
]

const GUARDS = [
  'Every company sees only its own data, enforced in the API and again in the database (Row Level Security).',
  'Roles (owner, admin, manager, employee) are checked on the server for every action.',
  'Emails are drafts until approved. The approved text is frozen, so what is sent is exactly what was reviewed.',
  'Text from documents is treated as untrusted. It cannot make the agent change records or send anything.',
  'The agent has no raw database access. Analytics run through a fixed, read-only query layer with timeouts and row limits.',
  'Secrets and personal data are redacted from logs. Login, AI and upload endpoints are rate limited.',
]

const STACK = ['React', 'TypeScript', 'FastAPI', 'LangGraph', 'Groq', 'PostgreSQL', 'pgvector', 'Supabase', 'Tailwind CSS', 'SQLAlchemy', 'Vitest', 'Pytest']

export default function Landing() {
  const { user } = useAuth()
  const [paused, setPaused] = useState(false)
  const [reduced] = useState(prefersReducedMotion)
  useEffect(() => {
    if (!paused) return
    document.documentElement.dataset.motion = 'paused'
    return () => {
      delete document.documentElement.dataset.motion
    }
  }, [paused])
  const primary = user ? { to: '/dashboard', label: 'Open dashboard' } : { to: '/signup', label: 'Create free account' }

  return (
    <div className="min-h-full overflow-x-clip bg-navy-950 text-slate-200">
      <ScrollProgress />
      {!reduced && (
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-pressed={paused}
          aria-label="Pause motion"
          title={paused ? 'Play motion' : 'Pause motion'}
          className="nx-glass fixed bottom-4 right-4 z-40 grid h-11 w-11 cursor-pointer place-items-center rounded-full border border-line text-slate-300 hover:text-white"
        >
          {paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
        </button>
      )}
      <header className="sticky top-0 z-30 px-3 pt-3">
        <nav className="nx-glass mx-auto flex h-14 max-w-6xl items-center gap-4 rounded-2xl border border-line px-3" aria-label="Main">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <Logo size={32} />
            <span className="hidden font-bold tracking-tight text-white min-[420px]:inline">Nexora AI</span>
          </Link>
          <div className="ml-4 hidden items-center gap-6 text-sm text-slate-400 md:flex">
            <a href="#product" className="hover:text-white">Product</a>
            <a href="#features" className="hover:text-white">Features</a>
            <a href="#how" className="hover:text-white">How it works</a>
            <a href="#security" className="hover:text-white">Security</a>
          </div>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            {!user && (
              <Link to="/login" className="whitespace-nowrap rounded-lg px-2 py-2 text-sm text-slate-300 hover:text-white sm:px-3">
                Sign in
              </Link>
            )}
            <Link to={primary.to} className="bg-brand whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold text-black hover:bg-electric sm:px-4">
              {user ? primary.label : 'Get started'}
            </Link>
          </div>
        </nav>
      </header>

      <main>
      {/* ---------------- hero ---------------- */}
      <section className="relative -mt-[68px] overflow-hidden pt-[68px]">
        <div className="nx-aurora pointer-events-none absolute inset-0" aria-hidden />
        <div className="nx-grid-bg pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pb-28 lg:pt-24">
          <div className="min-w-0">
            <Reveal>
              <span className="nx-glass inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-slate-300">
                <span className="h-1.5 w-1.5 rounded-full bg-brand" /> AI agent for business operations
              </span>
            </Reveal>
            <Reveal delay={80}>
              <h1 className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[3.6rem]">
                Run your operations in plain English. <span className="nx-gradient-text">Approve what matters.</span>
              </h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-400">
                Nexora AI searches your CRM and documents, analyses your sales and prepares the follow-up work. Emails to
                customers wait for a person to say yes.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link to={primary.to} className="bg-brand group inline-flex min-h-12 items-center gap-2 rounded-xl px-6 text-sm font-semibold text-black hover:bg-electric">
                  {primary.label}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
                <a href="#product" className="nx-glass inline-flex min-h-12 items-center rounded-xl border border-line px-6 text-sm font-semibold text-slate-200 hover:border-brand">
                  See the product
                </a>
              </div>
            </Reveal>
            <Reveal delay={320}>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-400">
                {['Multi-tenant by design', 'Human approval built in', 'English and Hindi'].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check className="h-4 w-4 text-brand" aria-hidden /> {t}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
          <Reveal delay={200} className="mx-auto w-full min-w-0 max-w-[560px]">
            <AgentCore3D paused={paused} />
          </Reveal>
        </div>
      </section>

      {/* ---------------- product ---------------- */}
      <section id="product" className="mx-auto max-w-5xl scroll-mt-24 px-4 py-20 sm:py-24">
        <Reveal className="text-center">
          <p className="text-sm font-semibold text-brand">The product</p>
          <h2 className="mx-auto mt-2 max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-4xl">One workspace, from the question to the approval.</h2>
        </Reveal>
        <div className="mt-10">
          <StandUp>
            <ProductShowcase />
          </StandUp>
        </div>
      </section>

      {/* ---------------- features ---------------- */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:py-24">
        <Reveal>
          <p className="text-sm font-semibold text-brand">What is inside</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-4xl">
            The work your team repeats every day, in one place.
          </h2>
        </Reveal>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={(i % 3) * 90} className={f.wide ? 'sm:col-span-2' : ''}>
              <GlowCard className="h-full p-6">
                <span className="nx-raise grid h-11 w-11 place-items-center rounded-xl bg-brand text-black">
                  <f.icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-5 text-base font-semibold text-white">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.text}</p>
                {f.chips && (
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {f.chips.map((c) => (
                      <li key={c} className="rounded-full border border-line bg-navy-800 px-2.5 py-1 font-mono text-[11px] text-slate-300">{c}</li>
                    ))}
                  </ul>
                )}
              </GlowCard>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ---------------- how it works ---------------- */}
      <section id="how" className="scroll-mt-24 border-t border-line bg-navy-900/40">
        <div className="mx-auto max-w-6xl px-4 py-24">
          <Reveal>
            <p className="text-sm font-medium text-brand">How it works</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">From a sentence to a recorded result.</h2>
          </Reveal>
          <div className="mt-12 grid items-center gap-12 lg:grid-cols-2">
            <ol className="relative space-y-8">
              <div className="absolute bottom-5 left-[19px] top-5 w-px bg-gradient-to-b from-brand to-transparent" aria-hidden />
              {STEPS.map((s, i) => (
                <li key={s.n} className="list-none">
                  <Reveal delay={i * 100} className="relative flex gap-5">
                    <span className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-navy-950 font-mono text-xs text-brand">{s.n}</span>
                    <div>
                      <h3 className="font-semibold text-white">{s.title}</h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-400">{s.text}</p>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ol>
            <Reveal delay={150} className="min-w-0">
              <div className="nx-frame rounded-2xl">
                <AgentDemo />
              </div>
              <p className="mt-3 text-center text-xs text-slate-500">Illustrative example with sample data.</p>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ---------------- security ---------------- */}
      <section id="security" className="mx-auto grid max-w-6xl scroll-mt-24 gap-12 px-4 py-24 lg:grid-cols-[0.9fr_1.1fr]">
        <Reveal>
          <p className="text-sm font-medium text-brand">Built to be trusted</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">The agent is powerful. Its limits are enforced.</h2>
          <p className="mt-4 leading-relaxed text-slate-400">
            Good guardrails are not prompts that ask the model to behave. They are rules in the server and the database
            that the model cannot talk its way around.
          </p>
          <div className="mt-8 inline-flex items-center gap-3 rounded-xl border border-line bg-navy-900 px-4 py-3">
            <ShieldCheck className="h-5 w-5 text-brand" />
            <span className="text-sm text-slate-300">Approvals are checked by the backend</span>
          </div>
        </Reveal>
        <ul className="space-y-3">
          {GUARDS.map((g, i) => (
            <Reveal key={g} delay={i * 70}>
              <li className="flex gap-3 rounded-xl border border-line bg-navy-900 p-4 text-sm leading-relaxed text-slate-300">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                {g}
              </li>
            </Reveal>
          ))}
        </ul>
      </section>

      {/* ---------------- measured results ---------------- */}
      <section className="border-y border-line bg-navy-900/50" aria-labelledby="results-title">
        <div className="mx-auto max-w-6xl px-4 py-20">
          <Reveal className="text-center">
            <p className="text-sm font-semibold text-brand">Measured, not just claimed</p>
            <h2 id="results-title" className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">How the assistant did on its test set.</h2>
          </Reveal>
          <dl className="mt-12 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {RESULTS.map((r, i) => (
              <Reveal key={r.label} delay={i * 80} className="flex flex-col-reverse justify-end rounded-2xl border border-line bg-navy-900 p-6 text-center">
                <dt className="mt-2 text-sm text-slate-400">{r.label}</dt>
                <dd className="nx-gradient-text text-4xl font-extrabold tracking-tight tabular-nums">{r.value}</dd>
              </Reveal>
            ))}
          </dl>
          <p className="mx-auto mt-6 max-w-2xl text-center text-xs leading-relaxed text-slate-500">
            One run on 28 December 2026 with openai/gpt-oss-120b. These are small test sets, so read them as a check that
            the safeguards work, not as a benchmark.
          </p>
          <ul className="mt-10 flex flex-wrap justify-center gap-2" aria-label="Built with">
            {STACK.map((t) => (
              <li key={t} className="rounded-full border border-line px-3 py-1 font-mono text-xs text-slate-400">{t}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------- questions ---------------- */}
      <section className="mx-auto max-w-3xl px-4 py-20 sm:py-24" aria-labelledby="faq-title">
        <Reveal>
          <h2 id="faq-title" className="text-center text-3xl font-bold tracking-tight text-white sm:text-4xl">Fair questions.</h2>
        </Reveal>
        <div className="mt-10 space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-2xl border border-line bg-navy-900 px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-slate-100 [&::-webkit-details-marker]:hidden">
                {f.q}
                <ChevronDown className="h-4 w-4 shrink-0 text-brand transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <p className="pb-5 text-sm leading-relaxed text-slate-400">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ---------------- CTA ---------------- */}
      <section className="px-4 pb-20">
        <Reveal className="nx-frame relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-line bg-navy-900 px-6 py-16 text-center">
          <div className="nx-aurora pointer-events-none absolute inset-0" aria-hidden />
          <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-60" aria-hidden>
            <div className="nx-floor" />
          </div>
          <div className="relative">
            <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">See it work on sample business data.</h2>
            <p className="mx-auto mt-4 max-w-xl text-slate-400">
              Create an account and your workspace opens ready to explore. Emails are simulated by default.
            </p>
            <Link to={primary.to} className="bg-brand group mt-8 inline-flex min-h-12 items-center gap-2 rounded-xl px-7 text-sm font-semibold text-black hover:bg-electric">
              {primary.label}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </Link>
          </div>
        </Reveal>
      </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-8 text-sm text-slate-500">
          <Logo size={24} />
          <span>Nexora AI · Your Intelligent AI Agent for Business Operations</span>
          <span className="sm:ml-auto">A portfolio project. Free-tier demo, not for production data.</span>
        </div>
      </footer>
    </div>
  )
}