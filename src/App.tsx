import { can, type Cap } from '@shared/permissions';
import { type ReactNode } from 'react';
import { Navigate, Outlet, Route, BrowserRouter, Routes } from 'react-router-dom';
import { CreditLedger } from '@/components/CreditLedger';
import { Layout } from '@/components/Layout';
import { PosCheckout } from '@/components/PosCheckout';
import { ShiftZReport } from '@/components/ShiftZReport';
import { AppProvider, useApp } from '@/context/AppState';
import { useI18n } from '@/i18n/useI18n';
import { DashboardPage } from '@/pages/Dashboard';
import { ExpensesPage } from '@/pages/ExpensesPage';
import { InventoryPage } from '@/pages/Inventory';
import { LoginPage } from '@/pages/LoginPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { StaffPage } from '@/pages/StaffPage';

function Gate({ children }: { children: ReactNode }) {
  const { ready, user } = useApp();
  const { t } = useI18n();
  if (!ready) return <div className="grid min-h-screen place-items-center">{t('common.loading')}</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function Allow({ cap, children }: { cap: Cap; children: ReactNode }) {
  const { user } = useApp();
  if (!user || !can(user.role, cap)) return <Navigate to="/" replace />;
  return children;
}

function Home() {
  const { user } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'CASHIER' ? '/pos' : '/dashboard'} replace />;
}

function Reports() {
  const { user } = useApp();
  if (!user || user.role === 'CASHIER') return <Navigate to="/pos" replace />;
  return <DashboardPage />;
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<Gate><Outlet /></Gate>}>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route path="dashboard" element={<Reports />} />
              <Route path="pos" element={<PosCheckout />} />
              <Route path="inventory" element={<Allow cap="inventory"><InventoryPage /></Allow>} />
              <Route path="ledger" element={<Allow cap="ledger"><CreditLedger /></Allow>} />
              <Route path="shifts" element={<ShiftZReport />} />
              <Route path="expenses" element={<Allow cap="expenses"><ExpensesPage /></Allow>} />
              <Route path="staff" element={<Allow cap="staff"><StaffPage /></Allow>} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
