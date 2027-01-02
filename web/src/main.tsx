import React from 'react';
import ReactDOM from 'react-dom/client';
// The Integrata UI kit first (tokens, fonts, frame, components), then Statutra's own styles.
import '@integrata/ui/styles.css';
import './styles.css';
import { setLocale, setProduct } from '@integrata/ui';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider, RequireStaff } from './lib/session';
import { Shell } from './components/Shell';
import { Login } from './pages/Login';
import { Signup, VerifyEmail } from './pages/Signup';
import { Platform } from './pages/Platform';
import { Meetings } from './pages/Meetings';
import { MeetingDetail } from './pages/MeetingDetail';
import { MeetingPrint } from './pages/MeetingPrint';
import { RegisterPrint } from './pages/RegisterPrint';
import { CertificatePrint } from './pages/CertificatePrint';
import { Billing } from './pages/Billing';
import { Regulatory } from './pages/Regulatory';
import { Team } from './pages/Team';
import { PlatformRegUpdates } from './pages/PlatformRegUpdates';
import { PlatformWatch } from './pages/PlatformWatch';
import { InvoiceDetail } from './pages/InvoiceDetail';
import { InvoicePrint } from './pages/InvoicePrint';
import { ClientReport } from './pages/ClientReport';
import { Dashboard } from './pages/Dashboard';
import { Calendar } from './pages/Calendar';
import { Clients } from './pages/Clients';
import { ClientDetail } from './pages/ClientDetail';
import { ImportClients } from './pages/ImportClients';
import { Rules } from './pages/admin/Rules';
import { Account } from './pages/Account';
import { Integrations } from './pages/admin/Integrations';
import { Users } from './pages/admin/Users';
import { Audit } from './pages/admin/Audit';
import { Subscription } from './pages/admin/Subscription';
import { PlatformSubscriptions } from './pages/PlatformSubscriptions';
import { Settings } from './pages/admin/Settings';
import { FormPack } from './pages/FormPack';
import { Help } from './pages/Help';
import { Extension } from './pages/Extension';

setProduct('complydesk');
setLocale({ locale: 'en-IN', currency: 'INR', country: 'IN' });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/meetings/:id/print/:doc" element={<RequireStaff><MeetingPrint /></RequireStaff>} />
          <Route path="/clients/:id/registers/:code/print" element={<RequireStaff><RegisterPrint /></RequireStaff>} />
          <Route path="/filings/:id/certificate" element={<RequireStaff><CertificatePrint /></RequireStaff>} />
          <Route path="/billing/invoices/:id/print" element={<RequireStaff><InvoicePrint /></RequireStaff>} />
          <Route path="/admin/subscription/invoice/:id" element={<RequireStaff><InvoicePrint source={(id) => `/subscription/invoices/${id}`} /></RequireStaff>} />
          <Route path="/platform/payments/:id/invoice" element={<RequireStaff><InvoicePrint source={(id) => `/platform/payments/${id}`} /></RequireStaff>} />
          <Route path="/clients/:id/report" element={<RequireStaff><ClientReport /></RequireStaff>} />
          <Route element={<RequireStaff><Shell /></RequireStaff>}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/meetings" element={<Meetings />} />
            <Route path="/meetings/:id" element={<MeetingDetail />} />
            <Route path="/filings/:id/form" element={<FormPack />} />
            <Route path="/extension" element={<Extension />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/regulatory" element={<Regulatory />} />
            <Route path="/team" element={<Team />} />
            <Route path="/platform/updates" element={<PlatformRegUpdates />} />
            <Route path="/platform/watch" element={<PlatformWatch />} />
            <Route path="/billing/invoices/:id" element={<InvoiceDetail />} />
            <Route path="/account" element={<Account />} />
            <Route path="/help" element={<Help />} />
            <Route path="/help/:id" element={<Help />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/clients/import" element={<ImportClients />} />
            <Route path="/clients/:id" element={<ClientDetail />} />
            <Route path="/admin/rules" element={<Rules />} />
            <Route path="/admin/users" element={<Users />} />
            <Route path="/admin/audit" element={<Audit />} />
            <Route path="/admin/integrations" element={<Integrations />} />
            <Route path="/admin/settings" element={<Settings />} />
            <Route path="/admin/subscription" element={<Subscription />} />
            <Route path="/platform" element={<Platform />} />
            <Route path="/platform/rules" element={<Rules platform />} />
            <Route path="/platform/subscriptions" element={<PlatformSubscriptions />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
