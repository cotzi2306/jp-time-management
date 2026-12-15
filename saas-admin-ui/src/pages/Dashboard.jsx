import { useState, useEffect } from 'react';
import axios from 'axios';
import { Users, CheckCircle, Clock, XCircle, Download, Fingerprint, ScanFace, Search, Calendar, ChevronLeft, ChevronRight, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import Layout from '../components/Layout';
import { format, addDays, subDays, parseISO } from 'date-fns';
import { getDailyAttendance, getEmployeeDayTimeline } from '../services/api';
import EmployeeDayDrawer from '../components/EmployeeDayDrawer';
import { FEATURES } from '../config/features';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8080/api/v1'
});

api.interceptors.request.use((config) => {
  config.headers.Authorization = `Bearer ${localStorage.getItem('token')}`;
  return config;
});

export default function Dashboard() {
  const [metrics, setMetrics] = useState({ total_employees_today: 0, attendances_today: 0, late_arrivals: 0, absent: 0 });
  const [recentLogs, setRecentLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [searchQuery, setSearchQuery] = useState('');
  const [dailyAttendance, setDailyAttendance] = useState([]);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // Estados para el panel lateral de asistencia
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  useEffect(() => {
    const fetchDaily = async () => {
      setLoadingDaily(true);
      try {
        const data = await getDailyAttendance(selectedDate);
        setDailyAttendance(data);
      } catch (err) {
        console.error("Error cargando asistencias del día:", err);
      } finally {
        setLoadingDaily(false);
      }
    };
    fetchDaily();
  }, [selectedDate]);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [metricsRes, logsRes] = await Promise.all([
          api.get('/dashboard/metrics'),
          api.get('/dashboard/recent')
        ]);
        setMetrics(metricsRes.data);
        setRecentLogs(logsRes.data);
      } catch (error) {
        console.error("Error cargando dashboard:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboardData();
  }, []);

  const handleOpenDrawer = async (emp) => {
    setSelectedEmployee(emp);
    setTimeline([]);
    setLoadingTimeline(true);

    try {
      const data = await getEmployeeDayTimeline(
        emp.zk_pin,
        selectedDate
      );

      setTimeline(data);
    } catch (err) {
      console.error("Error cargando línea de tiempo:", err);
      setTimeline([]);
    } finally {
      setLoadingTimeline(false);
    }
  };

  const filteredAttendance = dailyAttendance.filter((emp) =>
    emp.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    emp.zk_pin.toString().includes(searchQuery)
  );

  const handleExportDailyReport = () => {
    if (filteredAttendance.length === 0) {
      alert("No hay registros de asistencia para exportar en esta fecha.");
      return;
    }

    const rows = filteredAttendance.map((emp) => ({
      "Fecha": selectedDate,
      "ID (PIN)": emp.zk_pin,
      "Empleado": emp.full_name,
      "Puesto": emp.role,
      "Departamento": emp.department,
      "Horario Asignado": emp.schedule,
      "Entrada": emp.in_time || "-",
      "Salida": emp.out_time || "-",
      "Descanso (min)": emp.break_minutes > 0 ? emp.break_minutes : 0,
      "Estado": emp.status,
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);

    // Ajustar ancho de columnas para que se vea limpio al abrir en Excel
    worksheet["!cols"] = [
      { wch: 12 }, // Fecha
      { wch: 10 }, // ID
      { wch: 26 }, // Empleado
      { wch: 18 }, // Puesto
      { wch: 18 }, // Departamento
      { wch: 24 }, // Horario
      { wch: 10 }, // Entrada
      { wch: 10 }, // Salida
      { wch: 15 }, // Descanso
      { wch: 20 }, // Estado
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, `Asistencia ${selectedDate}`);
    XLSX.writeFile(workbook, `Reporte_Diario_${selectedDate}.xlsx`);
  };

  const getDailyStatusBadge = (status) => {
    const styles = {
      'Jornada completa': 'bg-emerald-100 text-emerald-700',
      'Presente': 'bg-teal-100 text-teal-700',
      'En descanso': 'bg-sky-100 text-sky-700',
      'Retardo': 'bg-amber-100 text-amber-700',
      'Falta': 'bg-red-100 text-red-700',
      'Falta injustificada': 'bg-red-100 text-red-700',
      'Ausente': 'bg-slate-100 text-slate-600',
      'Vacaciones': 'bg-purple-100 text-purple-700',
      'Descanso': 'bg-slate-100 text-slate-500',
    };
    const cls = styles[status] || 'bg-blue-100 text-blue-700';
    return <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${cls}`}>{status}</span>;
  };

  const getStatusBadge = (status, checkTime) => {
    // Lógica para Entrada (Tarde) asumiendo 9:10 límite
    const isLate = status === 'Entrada' && new Date(checkTime).getHours() >= 9 && new Date(checkTime).getMinutes() > 10;
    
    if (status === 'Entrada' && !isLate) return <span className="px-3 py-1 bg-emerald-100 text-emerald-700 rounded-full text-xs font-medium">Entrada</span>;
    if (status === 'Entrada' && isLate) return <span className="px-3 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-medium">Entrada (Tarde)</span>;
    if (status === 'Salida') return <span className="px-3 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-medium">Salida</span>;
    return <span className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-xs font-medium">{status}</span>;
  };

  const getMethodInfo = (method) => {
    if (method === '15' || method === 'Rostro') return <div className="flex items-center gap-2 text-slate-500"><ScanFace size={16}/> Rostro</div>;
    if (method === '1' || method === 'Huella') return <div className="flex items-center gap-2 text-slate-500"><Fingerprint size={16}/> Huella</div>;
    return <div className="flex items-center gap-2 text-slate-500">Otro</div>;
  };

  const getInitials = (first, last) => `${first?.charAt(0) || ''}${last?.charAt(0) || ''}`.toUpperCase();
  const getRandomColor = (name) => {
    const colors = ['bg-blue-600', 'bg-pink-600', 'bg-orange-500', 'bg-emerald-600', 'bg-purple-600'];
    return colors[name?.length % colors.length || 0];
  };

  const handleShiftDate = (days) => {
    const current = parseISO(selectedDate);
    const nextDate = days > 0 ? addDays(current, days) : subDays(current, Math.abs(days));
    setSelectedDate(format(nextDate, 'yyyy-MM-dd'));
  };

  return (
    <Layout>
      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center"><Users size={24} /></div>
          <div><p className="text-slate-500 text-sm">Empleados Esperados Hoy</p><h3 className="text-2xl font-bold text-slate-800">{metrics.total_employees_today}</h3></div>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-lg flex items-center justify-center"><CheckCircle size={24} /></div>
          <div><p className="text-slate-500 text-sm">Asistencias Hoy</p><h3 className="text-2xl font-bold text-slate-800">{metrics.attendances_today}</h3></div>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-lg flex items-center justify-center"><Clock size={24} /></div>
          <div><p className="text-slate-500 text-sm">Retardos</p><h3 className="text-2xl font-bold text-slate-800">{metrics.late_arrivals}</h3></div>
        </div>
        <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm flex items-center gap-4">
          <div className="w-12 h-12 bg-red-50 text-red-600 rounded-lg flex items-center justify-center"><XCircle size={24} /></div>
          <div><p className="text-slate-500 text-sm">Ausentes</p><h3 className="text-2xl font-bold text-slate-800">{metrics.absent}</h3></div>
        </div>
      </div>

      {/* Asistencias del día */}
      <div className="bg-white border border-slate-100 rounded-xl shadow-sm mb-8 overflow-hidden">
        <div className="p-5 bg-teal-600 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">Asistencias del día</h2>
            <p className="text-teal-100 text-xs">Haz clic en un empleado para ver su registro cronológico</p>
          </div>

          {/* Buscador y Selector de Fecha */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar empleado..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 rounded-lg text-sm text-slate-800 bg-white outline-none focus:ring-2 focus:ring-teal-300 w-56"
              />
            </div>
            <div className="flex items-center bg-white rounded-lg overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => handleShiftDate(-1)}
                title="Día anterior"
                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-teal-700 transition border-r border-slate-200 cursor-pointer"
              >
                <ChevronLeft size={18} />
              </button>

              <div className="relative flex items-center">
                <Calendar size={15} className="absolute left-2.5 text-slate-400 pointer-events-none" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="pl-8 pr-2 py-1.5 text-sm text-slate-800 bg-transparent outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => handleShiftDate(1)}
                title="Día siguiente"
                className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-teal-700 transition border-l border-slate-200 cursor-pointer"
              >
                <ChevronRight size={18} />
              </button>
            </div>
            {FEATURES.betaButtons &&(<button
              type="button"
              onClick={handleExportDailyReport}
              disabled={loadingDaily || filteredAttendance.length === 0}
              className="flex items-center gap-2 px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition shadow-xs cursor-pointer"
            >
              <FileSpreadsheet size={16} />
              Exportar Día
            </button>)}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-teal-50/70 text-slate-700 font-semibold border-b border-teal-100">
              <tr>
                <th className="px-6 py-3">Empleado</th>
                <th className="px-6 py-3">Horario</th>
                <th className="px-6 py-3">Entrada</th>
                <th className="px-6 py-3">Salida</th>
                <th className="px-6 py-3">Descanso</th>
                <th className="px-6 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingDaily ? (
                <tr><td colSpan="6" className="text-center py-8 text-slate-500">Cargando asistencias...</td></tr>
              ) : filteredAttendance.length === 0 ? (
                <tr><td colSpan="6" className="text-center py-8 text-slate-500">No se encontraron empleados.</td></tr>
              ) : (
                filteredAttendance.map((emp) => (
                  <tr key={emp.zk_pin} className="hover:bg-slate-50/80 transition">
                    <td className="px-6 py-3.5">
                      <button
                        onClick={() => handleOpenDrawer(emp)}
                        className="font-semibold text-slate-800 hover:text-teal-600 hover:underline text-left"
                      >
                        {emp.full_name}
                      </button>
                    </td>
                    <td className="px-6 py-3.5 text-slate-600 font-mono text-xs">{emp.schedule}</td>
                    <td className="px-6 py-3.5 font-medium text-slate-700">{emp.in_time || '-'}</td>
                    <td className="px-6 py-3.5 font-medium text-slate-700">{emp.out_time || '-'}</td>
                    <td className="px-6 py-3.5 text-slate-600">
                      {emp.break_minutes > 0 ? `${emp.break_minutes} min` : ''}
                    </td>
                    <td className="px-6 py-3.5">{getDailyStatusBadge(emp.status)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Panel Lateral Derecho */}
      <EmployeeDayDrawer
        isOpen={!!selectedEmployee}
        employee={selectedEmployee}
        targetDate={selectedDate}
        onClose={() => setSelectedEmployee(null)}
        onDataChanged={() => {
          // Actualizar asistencias después de modificar registros
          getDailyAttendance(selectedDate).then(setDailyAttendance);
        }}
      />

      {/* Recent Records Table */}
      <div className="bg-white border border-slate-100 rounded-xl shadow-sm">
        <div className="p-6 border-b border-slate-100 flex justify-between items-center">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Últimos Registros (En Vivo)</h2>
            <p className="text-slate-500 text-sm">Sincronización en tiempo real desde terminales Speedface.</p>
          </div>
          {/* <button className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition text-sm font-medium">
            <Download size={16} /> Exportar
          </button> */}
        </div>
        
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-slate-50/50 text-xs font-semibold text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="px-6 py-4">Empleado</th>
                <th className="px-6 py-4">ID</th>
                <th className="px-6 py-4">Fecha y Hora</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4">Método</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="5" className="text-center py-12 text-slate-500">Cargando eventos...</td></tr>
              ) : recentLogs.map((log, idx) => (
                <tr key={idx} className="hover:bg-slate-50/50 transition">
                  <td className="px-6 py-4 flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full text-white flex items-center justify-center text-sm font-medium ${getRandomColor(log.first_name)}`}>
                      {getInitials(log.first_name, log.last_name)}
                    </div>
                    <div>
                      <p className="font-semibold text-slate-800">{log.first_name} {log.last_name}</p>
                      <p className="text-xs text-slate-500">{log.department || 'General'}</p>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-slate-600 text-sm">#{log.employee_pin}</td>
                  <td className="px-6 py-4 font-medium text-slate-800">
                    {new Date(log.check_time).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                  </td>
                  <td className="px-6 py-4">
                    {getStatusBadge(log.status, log.check_time)}
                  </td>
                  <td className="px-6 py-4">
                    {getMethodInfo(log.verify_method)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        
        {FEATURES.betaButtons &&(<div className="p-4 border-t border-slate-100 flex items-center justify-between text-sm text-slate-500">
          <span>Mostrando {recentLogs.length} de {metrics.attendances_today} registros</span>
          <div className="flex gap-2">
            <button className="px-3 py-1.5 border rounded hover:bg-slate-50">Anterior</button>
            <button className="px-3 py-1.5 border rounded hover:bg-slate-50">Siguiente</button>
          </div>
        </div>)}
      </div>
    </Layout>
  );
}