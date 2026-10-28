// Courier booking copy (D:\rr\courier-booking): login, dashboard, booking (NONDOX / DOX, AWB label), the manifest of
// manifests, client billing,
// the masters booking needs, the courier rate master, ODA charges and the booking reports — the rest of the ERP is not here.
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import { useAuth } from './auth/AuthContext.jsx';
import LoginPage from './pages/LoginPage.jsx';
import AppLayout from './layout/AppLayout.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import MasterPage from './pages/masters/MasterPage.jsx';
import ChangePasswordPage from './pages/account/ChangePasswordPage.jsx';
import NotMigratedPage from './pages/NotMigratedPage.jsx';
import BookingPage from './pages/courier/BookingPage.jsx';
import ManifestPage from './pages/courier/ManifestPage.jsx';
import AwbLabelPage from './pages/courier/AwbLabelPage.jsx';
import RateMasterPage from './pages/courier/RateMasterPage.jsx';
import ReportPage from './pages/reports/ReportPage.jsx';
import ReportsHubPage from './pages/reports/ReportsHubPage.jsx';
import ClientBillPage from './pages/invoice/ClientBillPage.jsx';
import ClientBillListPage from './pages/invoice/ClientBillListPage.jsx';
import ClientBillPrintPage from './pages/invoice/ClientBillPrintPage.jsx';
import BillReceivePage from './pages/invoice/BillReceivePage.jsx';
import ClientMasterPage from './pages/masters/ClientMasterPage.jsx';
import EmployeeMasterPage from './pages/masters/EmployeeMasterPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import OdaChargePage from './pages/rates/OdaChargePage.jsx';

function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  // signed in with a default / weak password: nothing else opens until it is changed
  if (user.pwc) return <Navigate to="/password-change" replace />;
  return children;
}

function RequirePasswordChange() {
  const { user, ready } = useAuth();
  if (!ready) return <div style={{ padding: 80, textAlign: 'center' }}><Spin size="large" /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.pwc) return <Navigate to="/" replace />;
  return <ChangePasswordPage forced />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/password-change" element={<RequirePasswordChange />} />
      <Route path="/print/client-bill/:billNo" element={<RequireAuth><ClientBillPrintPage /></RequireAuth>} />
      <Route path="/print/awb/:awbNo" element={<RequireAuth><AwbLabelPage /></RequireAuth>} />
      <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<DashboardPage />} />
        <Route path="courier/booking/nondox" element={<BookingPage key="nondox" docType="NONDOC" />} />
        <Route path="courier/booking/dox" element={<BookingPage key="dox" docType="DOC" />} />
        {/* a booked AWB: the admin may change / cancel it, everyone else reads it */}
        <Route path="courier/booking/edit" element={<BookingPage key="edit" mode="edit" />} />
        <Route path="courier/booking/cancel" element={<BookingPage key="cancel" mode="cancel" />} />
        <Route path="courier/manifest" element={<ManifestPage />} />
        <Route path="invoice/client-bill/new" element={<ClientBillPage />} />
        <Route path="invoice/client-bill/list" element={<ClientBillListPage />} />
        <Route path="invoice/bill-receive" element={<BillReceivePage />} />
        <Route path="masters/clients" element={<ClientMasterPage />} />
        <Route path="masters/employees" element={<EmployeeMasterPage />} />
        <Route path="masters/:key" element={<MasterPage />} />
        <Route path="courier/rates" element={<RateMasterPage />} />
        <Route path="rates/oda" element={<OdaChargePage />} />
        <Route path="reports" element={<ReportsHubPage />} />
        <Route path="reports/:key" element={<ReportPage />} />
        <Route path="account/change-password" element={<ChangePasswordPage />} />
        <Route path="legacy" element={<NotMigratedPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
