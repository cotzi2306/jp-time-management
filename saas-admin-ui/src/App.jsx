// src/App.jsx
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Layout from './components/Layout';
import Employees from './pages/Employees';
import Schedules from './pages/Schedules';
import Reports from './pages/Reports';
import Incidences from './pages/Incidences';
import ErrorToast from './components/ErrorToast';

const ProtectedRoute = () => {
  const token = localStorage.getItem('token');
  return token ? <Outlet /> : <Navigate to="/login" replace />;
};

// Componente placeholder para las otras pantallas del menú
const PlaceholderPage = ({ title }) => (
  <Layout>
    <div className="p-8 bg-white border border-dashed border-slate-300 rounded-xl flex items-center justify-center min-h-[400px]">
      <h2 className="text-2xl text-slate-400 font-medium">Pantalla de {title} en construcción</h2>
    </div>
  </Layout>
);

function App() {
  return (
    <Router>
      <ErrorToast />
      <Routes>
        <Route path="/login" element={<Login />} />
        
        <Route element={<ProtectedRoute />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/schedules" element={<Schedules/>} />
          <Route path="/attendance" element={<PlaceholderPage title="Asistencias" />} />
          <Route path="/reports" element={<Reports/>} />
          <Route path="/breaks" element={<PlaceholderPage title="Descansos" />} />
          <Route path="/incidences" element={<Incidences/>} />
          <Route path="/settings" element={<PlaceholderPage title="Configuración de Dispositivo" />} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Router>
  );
}

export default App;