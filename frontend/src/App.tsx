import { Suspense, lazy } from 'react'
import { Route, Routes } from 'react-router-dom'
import AppLayout from './components/layout/AppLayout'
import ProtectedRoute from './components/ProtectedRoute'
import { PageLoader } from './components/ui/PageLoader'
import ComingSoon from './pages/ComingSoon'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Signup from './pages/Signup'
import PlatformGuard from './components/platform/PlatformGuard'

// Only the first screens a visitor can land on ship in the main file; every other page loads when it is opened.
const LeadDetail = lazy(() => import('./pages/LeadDetail'))
const Approvals = lazy(() => import('./pages/Approvals'))
const Emails = lazy(() => import('./pages/Emails'))
const Knowledge = lazy(() => import('./pages/Knowledge'))
const Workflows = lazy(() => import('./pages/Workflows'))
const Leads = lazy(() => import('./pages/Leads'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'))
const Settings = lazy(() => import('./pages/Settings'))
const Goals = lazy(() => import('./pages/Goals'))
const Roles = lazy(() => import('./pages/Roles'))
const Teams = lazy(() => import('./pages/Teams'))
const Platform = lazy(() => import('./pages/Platform'))
const PlatformAudit = lazy(() => import('./pages/PlatformAudit'))
const PlatformCompany = lazy(() => import('./pages/PlatformCompany'))
const LeadForms = lazy(() => import('./pages/LeadForms'))
const AcceptInvite = lazy(() => import('./pages/AcceptInvite'))
const PublicForm = lazy(() => import('./pages/PublicForm'))
const Reports = lazy(() => import('./pages/Reports'))
const Quotes = lazy(() => import('./pages/Quotes'))
const QuoteDetail = lazy(() => import('./pages/QuoteDetail'))
const Tasks = lazy(() => import('./pages/Tasks'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const DataQuality = lazy(() => import('./pages/DataQuality'))
const Analytics = lazy(() => import('./pages/Analytics'))
const AIQuality = lazy(() => import('./pages/AIQuality'))
const Observability = lazy(() => import('./pages/Observability'))
const Assistant = lazy(() => import('./pages/Assistant'))

export default function App() {
  return (
    <Suspense fallback={<PageLoader className="p-6" />}>
    <Routes>
      <Route index element={<Landing />} />
      <Route path="login" element={<Login />} />
      <Route path="signup" element={<Signup />} />
      <Route path="forgot-password" element={<ForgotPassword />} />
      <Route path="reset-password" element={<ResetPassword />} />
      <Route path="verify-email" element={<VerifyEmail />} />
      <Route path="f/:slug" element={<PublicForm />} />
      <Route path="invite/:token" element={<AcceptInvite />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="assistant" element={<Assistant />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="knowledge" element={<Knowledge />} />
          <Route path="emails" element={<Emails />} />
          <Route path="workflows" element={<Workflows />} />
          <Route path="lead-forms" element={<LeadForms />} />
          <Route path="ai-quality" element={<AIQuality />} />
          <Route path="observability" element={<Observability />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="leads" element={<Leads />} />
          <Route path="leads/:id" element={<LeadDetail />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="quotes" element={<Quotes />} />
          <Route path="quotes/:id" element={<QuoteDetail />} />
          <Route path="goals" element={<Goals />} />
          <Route path="data-quality" element={<DataQuality />} />
          <Route path="roles" element={<Roles />} />
          <Route path="teams" element={<Teams />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<Settings />} />
          <Route element={<PlatformGuard />}>
            <Route path="platform" element={<Platform />} />
            <Route path="platform/companies/:id" element={<PlatformCompany />} />
            <Route path="platform/audit" element={<PlatformAudit />} />
          </Route>
          <Route path="*" element={<ComingSoon title="Page not found" />} />
        </Route>
      </Route>
    </Routes>
    </Suspense>
  )
}