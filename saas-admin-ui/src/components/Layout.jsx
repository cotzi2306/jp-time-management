import { useState, useMemo,  useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { jwtDecode } from 'jwt-decode';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  Clock,
  BriefcaseMedical,
  Settings,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Bell
} from 'lucide-react';
import { getDeviceStatus } from '../services/api';
import { FEATURES } from '../config/features';

export default function Layout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem('sidebar_collapsed') === 'true';
  });

  // Leer datos del usuario desde el JWT una sola vez
  const userInfo = useMemo(() => {
    try {
      const token = localStorage.getItem('token');
      if (!token) return { name: 'Usuario', role: 'Admin', initials: 'US' };
      const decoded = jwtDecode(token);
      const name = decoded.name || decoded.email || decoded.sub || 'Usuario';
      const role = decoded.role === 'tenant_admin' ? 'Administrador' : (decoded.role || 'Gerente');
      const initials = name.slice(0, 2).toUpperCase();
      return { name, role, initials };
    } catch {
      return { name: 'Usuario', role: 'Admin', initials: 'US' };
    }
  }, []);

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('sidebar_collapsed', String(next));
      return next;
    });
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/login');
  };

  const menuItems = [
    { name: 'Inicio', path: '/dashboard', icon: LayoutDashboard },
    { name: 'Empleados', path: '/employees', icon: Users },
    /*{ name: 'Asistencias', path: '/attendance', icon: CalendarCheck },*/
    { name: 'Reportes', path: '/reports', icon: CalendarCheck },
    { name: 'Horarios', path: '/schedules', icon: Clock },
    { name: 'Incidencias', path: '/incidences', icon: BriefcaseMedical },
    ...(FEATURES.betaButtons
      ? [{ name: 'Config. Dispositivo', path: '/settings', icon: Settings }]
      : []),
  ];

  const [deviceStatus, setDeviceStatus] = useState({
  name: 'Speedface V5L',
  is_online: false,
  last_seen_at: null
});

useEffect(() => {
  let active = true;

  const checkStatus = async () => {
    try {
      const data = await getDeviceStatus();
      if (active && data) setDeviceStatus(data);
    } catch {
      if (active) setDeviceStatus((prev) => ({ ...prev, is_online: false }));
    }
  };

  checkStatus();
  const interval = setInterval(() => {
    // Pausar el polling mientras la pestaña esté oculta
    if (!document.hidden) checkStatus();
  }, 30000); // Cada 30 segundos

  // Al volver a la pestaña, refrescar el estado de inmediato
  const onVisibilityChange = () => {
    if (!document.hidden) checkStatus();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    active = false;
    clearInterval(interval);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}, []);

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar fijo al alto de la pantalla */}
      <aside
        className={`${
          collapsed ? 'w-20' : 'w-64'
        } h-screen sticky top-0 bg-slate-900 text-slate-200 flex flex-col transition-all duration-200 shrink-0`}
      >
        {/* Header del Sidebar */}
        <div
          className={`h-16 flex items-center border-b border-slate-800 px-4 shrink-0 ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!collapsed && (
            <span className="font-bold text-white tracking-tight truncate">
              HR Admin
            </span>
          )}
          <button
            onClick={toggleSidebar}
            title={collapsed ? 'Expandir menú' : 'Ocultar menú'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>
        </div>

        {/* Navegación */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={collapsed ? item.name : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  collapsed ? 'justify-center' : ''
                } ${
                  isActive
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Icon size={20} className="shrink-0" />
                {!collapsed && <span className="truncate">{item.name}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Footer fijo: Información del Usuario + Cerrar Sesión */}
        <div className="p-3 border-t border-slate-800 shrink-0 space-y-2">
          <div
            className={`flex items-center gap-3 px-2 py-1.5 ${
              collapsed ? 'justify-center' : ''
            }`}
            title={collapsed ? `${userInfo.name} (${userInfo.role})` : undefined}
          >
            <div className="w-9 h-9 rounded-full bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 flex items-center justify-center text-xs font-bold shrink-0">
              {userInfo.initials}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">
                  {userInfo.name}
                </p>
                <p className="text-xs text-slate-400 truncate">
                  {userInfo.role}
                </p>
              </div>
            )}
          </div>

          <button
            onClick={handleLogout}
            title={collapsed ? 'Cerrar sesión' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-slate-400 hover:text-red-400 hover:bg-slate-800 transition cursor-pointer ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <LogOut size={18} className="shrink-0" />
            {!collapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Contenedor Derecho: Topbar + Contenido Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 shrink-0 sticky top-0 z-10">
          <h1 className="text-xl font-bold text-slate-800 capitalize">
            {menuItems.find((m) => m.path === location.pathname)?.name || 'Panel'}
          </h1>
          <div className="flex items-center gap-6">
            <div
              title={
                deviceStatus.last_seen_at
                  ? `Última conexión: ${new Date(deviceStatus.last_seen_at).toLocaleString()}`
                  : 'Sin conexión registrada aún'
              }
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full border ${
                deviceStatus.is_online
                  ? 'bg-emerald-50 border-emerald-100'
                  : 'bg-red-50 border-red-100'
              }`}
            >
              <div
                className={`w-2 h-2 rounded-full ${
                  deviceStatus.is_online ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'
                }`}
              ></div>
              <span
                className={`text-xs font-medium ${
                  deviceStatus.is_online ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {deviceStatus.name}: {deviceStatus.is_online ? 'Conectado' : 'Desconectado'}
              </span>
            </div>
            {/*<button className="text-slate-400 hover:text-slate-600 relative cursor-pointer">
              <Bell size={20} />
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white"></span>
            </button>*/}
          </div>
        </header>

        {/* Contenido Principal */}
        <main className="flex-1 p-6 md:p-8 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}