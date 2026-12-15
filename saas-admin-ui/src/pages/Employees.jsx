import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users, Phone, CalendarDays, Calendar, ChevronLeft,
  Fingerprint, ScanFace, FileText, User, Clock,
  CheckCircle, XCircle, AlertTriangle, Timer, BriefcaseMedical,
  Activity, Pencil, Save, X, RotateCcw, Trash2, Search, UserPlus
} from 'lucide-react';
import Layout from '../components/Layout';
import EmployeeDayDrawer from '../components/EmployeeDayDrawer';
import {
  getEmployees,
  getEmployeeDetail,
  createEmployee,
  updateEmployee,
  getShifts,
  updateEmployeeSchedule,
  copyEmployeeSchedule,
  deleteAttendanceLog
} from '../services/api';

const SALARY_PERIOD_LABELS = {
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
};

const EMPTY_EMPLOYEE_FORM = {
  zk_pin: '',
  first_name: '',
  last_name: '',
  curp: '',
  rfc: '',
  nss: '',
  address: '',
  phone: '',
  email: '',
  birth_date: '',
  nationality: 'Mexicana',
  hire_date: '',
  termination_date: '',
  salary: '',
  salary_period: '',
  working_hours: '',
  workday_type: '',
  position: 'General',
  employee_type: 'Regular',
  has_benefits: false,
  is_active: true,
};

const sanitizeEmployeePayload = (form) => ({
  ...form,
  curp: form.curp?.trim() || null,
  rfc: form.rfc?.trim() || null,
  nss: form.nss?.trim() || null,
  address: form.address?.trim() || null,
  phone: form.phone?.trim() || null,
  email: form.email?.trim() || null,
  birth_date: form.birth_date || null,
  nationality: form.nationality?.trim() || 'Mexican',
  hire_date: form.hire_date || null,
  termination_date: form.termination_date || null,
  salary: form.salary !== '' && form.salary !== null ? parseFloat(form.salary) : null,
  salary_period: form.salary_period || null,
  working_hours: form.working_hours !== '' && form.working_hours !== null ? parseFloat(form.working_hours) : null,
  workday_type: form.workday_type?.trim() || null,
  position: form.position?.trim() || 'General',
  employee_type: form.employee_type || 'Regular',
  has_benefits: Boolean(form.has_benefits),
  is_active: Boolean(form.is_active),
});

// Convierte horas decimales (ej. 8.5) a formato HH:MM (ej. 08:30)
const formatHoursToHHMM = (decimalHours) => {
  const numeric = Number(decimalHours) || 0;
  const totalMinutes = Math.round(numeric * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

const dayNames = {
  1: 'Lunes', 2: 'Martes', 3: 'Miércoles',
  4: 'Jueves', 5: 'Viernes', 6: 'Sábado', 7: 'Domingo'
};

export default function Employees() {
  const [employees, setEmployees] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);

  const [drawerDate, setDrawerDate] = useState(null);

  const [selectedPin, setSelectedPin] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const navigate = useNavigate();

  // Pestañas
  const [profileTab, setProfileTab] = useState('personal');
  const [detailTab, setDetailTab] = useState('summary');

  // Filtros de fecha para pestañas derechas (vacío = defaults del backend)
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');

  // Filtros del directorio
  const [searchTerm, setSearchTerm] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  // Modal Nuevo Empleado
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [creatingEmployee, setCreatingEmployee] = useState(false);
  const [createError, setCreateError] = useState('');
  const [newEmployeeForm, setNewEmployeeForm] = useState({ ...EMPTY_EMPLOYEE_FORM });

  // Edición de datos personales
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);

  // Edición de horario semanal
  const [isEditingSchedule, setIsEditingSchedule] = useState(false);
  const [scheduleForm, setScheduleForm] = useState([]);
  const [copySourcePin, setCopySourcePin] = useState('');
  const [bulkShiftId, setBulkShiftId] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);

  const loadEmployees = async (search = searchTerm, includeInactive = showInactive) => {
    setLoading(true);
    try {
      const empData = await getEmployees({ search, includeInactive });
      setEmployees(Array.isArray(empData) ? empData : []);
    } catch (error) {
      console.error("Error cargando empleados:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getShifts()
      .then((data) => setShifts(Array.isArray(data) ? data : []))
      .catch((err) => console.error("Error cargando turnos:", err));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadEmployees(searchTerm, showInactive);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, showInactive]);

  const handleCreateEmployee = async (e) => {
    e.preventDefault();
    setCreatingEmployee(true);
    setCreateError('');
    try {
      await createEmployee(sanitizeEmployeePayload(newEmployeeForm));
      setIsCreateModalOpen(false);
      setNewEmployeeForm({ ...EMPTY_EMPLOYEE_FORM });
      await loadEmployees();
    } catch (error) {
      const msg = error?.response?.data?.message || 'No se pudo registrar el empleado.';
      setCreateError(msg);
    } finally {
      setCreatingEmployee(false);
    }
  };

  const buildWeeklyForm = (currentSchedule = []) => {
    return [1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
      const existing = currentSchedule.find((s) => s.day_of_week === dayNum);
      return {
        day_of_week: dayNum,
        is_day_off: existing ? Boolean(existing.is_day_off) : false,
        shift_id: existing?.shift_id || '',
      };
    });
  };

  const fetchEmployeeDetail = async (pin, start = null, end = null) => {
    setLoadingDetail(true);
    try {
      const data = await getEmployeeDetail(pin, start, end);
      setDetailData(data);
      const p = data?.profile || {};
      setEditForm({
        first_name: p.first_name || '',
        last_name: p.last_name || '',
        curp: p.curp || '',
        rfc: p.rfc || '',
        nss: p.nss || '',
        address: p.address || '',
        phone: p.phone || '',
        email: p.email || '',
        birth_date: p.birth_date || '',
        nationality: p.nationality || 'Mexican',
        hire_date: p.hire_date || '',
        termination_date: p.termination_date || '',
        salary: p.salary ?? '',
        salary_period: p.salary_period || '',
        working_hours: p.working_hours ?? '',
        workday_type: p.workday_type || '',
        position: p.position || 'General',
        employee_type: p.employee_type || 'Regular',
        has_benefits: p.has_benefits ?? false,
        is_active: p.is_active ?? true,
      });
      setScheduleForm(buildWeeklyForm(data?.schedule || []));
    } catch (error) {
      console.error("Error cargando detalles:", error);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSelectEmployee = (pin) => {
    setSelectedPin(pin);
    setProfileTab('personal');
    setDetailTab('summary');
    setFilterStart('');
    setFilterEnd('');
    setIsEditingProfile(false);
    setIsEditingSchedule(false);
    fetchEmployeeDetail(pin);
  };

  const handleApplyDateFilter = () => {
    if (!filterStart || !filterEnd) {
      alert("Selecciona ambas fechas (Desde y Hasta) para filtrar.");
      return;
    }
    fetchEmployeeDetail(selectedPin, filterStart, filterEnd);
  };

  const handleResetDateFilter = () => {
    setFilterStart('');
    setFilterEnd('');
    fetchEmployeeDetail(selectedPin);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const { zk_pin, ...payload } = sanitizeEmployeePayload(editForm);
      await updateEmployee(selectedPin, payload);
      setIsEditingProfile(false);
      await Promise.all([
        fetchEmployeeDetail(selectedPin, filterStart || null, filterEnd || null),
        loadEmployees()
      ]);
    } catch (error) {
      console.error("Error actualizando perfil:", error);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDayChange = (dayNum, field, value) => {
    setScheduleForm((prev) =>
      prev.map((d) =>
        d.day_of_week === dayNum
          ? { ...d, [field]: value, ...(field === 'is_day_off' && value ? { shift_id: '' } : {}) }
          : d
      )
    );
  };

  const handleApplyBulkShift = () => {
    if (!bulkShiftId) return;
    setScheduleForm((prev) =>
      prev.map((d) => (d.is_day_off ? d : { ...d, shift_id: parseInt(bulkShiftId, 10) }))
    );
  };

  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    try {
      const payload = scheduleForm.map((d) => ({
        day_of_week: d.day_of_week,
        is_day_off: d.is_day_off,
        shift_id: d.is_day_off || !d.shift_id ? null : parseInt(d.shift_id, 10),
      }));
      await updateEmployeeSchedule(selectedPin, payload);
      setIsEditingSchedule(false);
      await fetchEmployeeDetail(selectedPin, filterStart || null, filterEnd || null);
    } catch (error) {
      console.error("Error guardando horario:", error);
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleCopySchedule = async () => {
    if (!copySourcePin) return;
    setSavingSchedule(true);
    try {
      await copyEmployeeSchedule(selectedPin, copySourcePin);
      setCopySourcePin('');
      setIsEditingSchedule(false);
      await fetchEmployeeDetail(selectedPin, filterStart || null, filterEnd || null);
    } catch (error) {
      console.error("Error copiando horario:", error);
    } finally {
      setSavingSchedule(false);
    }
  };

  const getInitials = (first, last) =>
    `${first?.charAt(0) || ''}${last?.charAt(0) || ''}`.toUpperCase();

  const formatTime = (timeStr) => {
    if (!timeStr) return '--:--';
    const [hours, minutes] = timeStr.split(':');
    const h = parseInt(hours, 10);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${minutes} ${ampm}`;
  };

  const getStatusBadge = (status) => {
    const styles = {
      'Asistencia': 'bg-emerald-100 text-emerald-700',
      'Jornada completa': 'bg-emerald-100 text-emerald-700',
      'Aprobada': 'bg-emerald-100 text-emerald-700',
      'Retardo': 'bg-amber-100 text-amber-700',
      'Pendiente': 'bg-amber-100 text-amber-700',
      'Falta': 'bg-red-100 text-red-700',
      'Falta injustificada': 'bg-red-100 text-red-700',
      'Rechazada': 'bg-red-100 text-red-700',
      'Descanso': 'bg-slate-100 text-slate-500',
      'Vacaciones': 'bg-purple-100 text-purple-700',
    };
    const cls = styles[status] || 'bg-blue-100 text-blue-700';
    return <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${cls}`}>{status}</span>;
  };

  // ================= VISTA DE PERFIL DETALLADO =================
  if (selectedPin) {
    const profile = detailData?.profile || {};
    const schedule = detailData?.schedule || [];
    const summary = detailData?.summary || {};
    const history = detailData?.attendance_history || [];
    const incidences = detailData?.incidences || [];
    const activity = detailData?.activity || [];

    return (
      <Layout>
        <button
          onClick={() => setSelectedPin(null)}
          className="flex items-center gap-2 text-slate-500 hover:text-slate-800 mb-6 font-medium transition cursor-pointer"
        >
          <ChevronLeft size={20} /> Volver al directorio
        </button>

        {loadingDetail || !detailData ? (
          <div className="flex justify-center py-20 text-slate-500">Cargando perfil del empleado...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

            {/* COLUMNA IZQUIERDA: Tarjeta de Perfil Maestro */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden col-span-1">
              <div className="p-6 flex flex-col items-center text-center border-b border-slate-100">
                <div className="w-20 h-20 bg-slate-800 text-white rounded-full flex items-center justify-center text-2xl font-bold mb-3 shadow-sm">
                  {getInitials(profile.first_name, profile.last_name)}
                </div>
                <h2 className="text-xl font-bold text-slate-800">
                  {profile.first_name} {profile.last_name}
                </h2>
                <p className="text-emerald-600 font-medium text-sm">{profile.position || 'General'}</p>
                <p className="text-slate-400 text-xs mt-0.5">{profile.employee_type || 'Regular'}</p>
              </div>

              {/* Pestañas Izquierdas */}
              <div className="grid grid-cols-2 border-b border-slate-100 bg-slate-50/60 text-sm font-medium">
                <button
                  onClick={() => setProfileTab('personal')}
                  className={`py-3 flex items-center justify-center gap-2 border-b-2 transition cursor-pointer ${
                    profileTab === 'personal'
                      ? 'border-emerald-600 text-emerald-700 bg-white'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <User size={15} /> Datos personales
                </button>
                <button
                  onClick={() => setProfileTab('schedule')}
                  className={`py-3 flex items-center justify-center gap-2 border-b-2 transition cursor-pointer ${
                    profileTab === 'schedule'
                      ? 'border-emerald-600 text-emerald-700 bg-white'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <CalendarDays size={15} /> Horario
                </button>
              </div>

              {/* Contenido Izquierdo */}
              <div className="p-6">
                {profileTab === 'personal' ? (
                  isEditingProfile ? (
                    <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                      <p className="font-bold text-slate-500 uppercase tracking-wider">Información Personal</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">Nombre *</label>
                          <input required value={editForm.first_name} onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Apellido *</label>
                          <input required value={editForm.last_name} onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">CURP</label>
                          <input maxLength={18} value={editForm.curp} onChange={(e) => setEditForm({ ...editForm, curp: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500 font-mono" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">RFC</label>
                          <input maxLength={13} value={editForm.rfc} onChange={(e) => setEditForm({ ...editForm, rfc: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500 font-mono" />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">NSS</label>
                          <input maxLength={20} value={editForm.nss} onChange={(e) => setEditForm({ ...editForm, nss: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500 font-mono" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Teléfono</label>
                          <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <div>
                        <label className="block text-slate-500 mb-1">Correo electrónico</label>
                        <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                      </div>

                      <div>
                        <label className="block text-slate-500 mb-1">Dirección</label>
                        <textarea rows={2} value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">Nacimiento</label>
                          <input type="date" value={editForm.birth_date} onChange={(e) => setEditForm({ ...editForm, birth_date: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Nacionalidad</label>
                          <input value={editForm.nationality} onChange={(e) => setEditForm({ ...editForm, nationality: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <p className="font-bold text-slate-500 uppercase tracking-wider pt-2 border-t border-slate-100">Información Laboral</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">Puesto</label>
                          <input value={editForm.position} onChange={(e) => setEditForm({ ...editForm, position: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 bg-white outline-none focus:border-emerald-500" />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de contrato</label>
                          <select value={newEmployeeForm.employee_type} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, employee_type: e.target.value })} className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 bg-white outline-none focus:border-emerald-500">
                            <option value="">Seleccionar...</option>
                            <option value="Regular">Regular</option>
                            <option value="Prácticas">En prácticas</option>
                            <option value="A prueba">A prueba</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Tipo de jornada</label>
                          <input value={editForm.workday_type} onChange={(e) => setEditForm({ ...editForm, workday_type: e.target.value })} placeholder="Diurna, Mixta..." className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">Fecha de ingreso</label>
                          <input type="date" value={editForm.hire_date} onChange={(e) => setEditForm({ ...editForm, hire_date: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Fecha de baja</label>
                          <input type="date" value={editForm.termination_date} onChange={(e) => setEditForm({ ...editForm, termination_date: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-slate-500 mb-1">Salario ($)</label>
                          <input type="number" step="0.01" value={editForm.salary} onChange={(e) => setEditForm({ ...editForm, salary: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Periodo</label>
                          <select value={editForm.salary_period} onChange={(e) => setEditForm({ ...editForm, salary_period: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 bg-white outline-none focus:border-emerald-500">
                            <option value="">Seleccionar</option>
                            <option value="Semanal">Semanal</option>
                            <option value="Quincenal">Quincenal</option>
                            <option value="Mensual">Mensual</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Horas de trabajo</label>
                          <input type="number" step="0.5" value={editForm.working_hours} onChange={(e) => setEditForm({ ...editForm, working_hours: e.target.value })} className="w-full border border-slate-300 rounded-md px-2 py-1.5 outline-none focus:border-emerald-500" />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.is_active}
                          onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                          className="rounded text-emerald-600"
                        />
                        <span className="text-slate-700 font-medium">Empleado activo</span>
                      </label>

                      <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <button type="button" onClick={() => setIsEditingProfile(false)} className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-md flex items-center gap-1 cursor-pointer">
                          <X size={14} /> Cancelar
                        </button>
                        <button type="submit" disabled={savingProfile} className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md flex items-center gap-1 disabled:opacity-50 cursor-pointer">
                          <Save size={14} /> {savingProfile ? 'Guardando...' : 'Guardar'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="space-y-4 text-sm">
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${profile.is_active === false ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {profile.is_active === false ? 'Inactivo' : 'Activo'}
                        </span>
                        <button onClick={() => setIsEditingProfile(true)} className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1 cursor-pointer">
                          <Pencil size={13} /> Editar datos
                        </button>
                      </div>

                      {/* Información Personal */}
                      <div className="space-y-2.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Información Personal</p>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div><span className="text-slate-400 block">ID Biométrico</span><span className="font-mono font-semibold text-slate-700">#{profile.zk_pin}</span></div>
                          <div><span className="text-slate-400 block">Teléfono</span><span className="font-medium text-slate-700">{profile.phone || '—'}</span></div>
                          <div><span className="text-slate-400 block">CURP</span><span className="font-mono text-slate-700 break-all">{profile.curp || '—'}</span></div>
                          <div><span className="text-slate-400 block">RFC</span><span className="font-mono text-slate-700">{profile.rfc || '—'}</span></div>
                          <div><span className="text-slate-400 block">NSS</span><span className="font-mono text-slate-700">{profile.nss || '—'}</span></div>
                          <div><span className="text-slate-400 block">Nacionalidad</span><span className="text-slate-700">{profile.nationality || '—'}</span></div>
                          <div><span className="text-slate-400 block">Nacimiento</span><span className="text-slate-700">{profile.birth_date || '—'}</span></div>
                          <div><span className="text-slate-400 block">Edad</span><span className="text-slate-700">{profile.age ? `${profile.age} años` : '—'}</span></div>
                        </div>
                        <div className="text-xs">
                          <span className="text-slate-400 block">Correo electrónico</span>
                          <span className="text-slate-700 break-all">{profile.email || '—'}</span>
                        </div>
                        <div className="text-xs">
                          <span className="text-slate-400 block">Dirección</span>
                          <span className="text-slate-700">{profile.address || '—'}</span>
                        </div>
                      </div>

                      {/* Información Laboral */}
                      <div className="space-y-2.5 pt-3 border-t border-slate-100">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Información Laboral</p>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div><span className="text-slate-400 block">Puesto</span><span className="font-medium text-slate-700">{profile.position || 'General'}</span></div>
                          <div><span className="text-slate-400 block">Jornada</span><span className="text-slate-700">{profile.workday_type || '—'}</span></div>
                          <div><span className="text-slate-400 block">Fecha de ingreso</span><span className="text-slate-700">{profile.hire_date || '—'}</span></div>
                          <div><span className="text-slate-400 block">Fecha de baja</span><span className="text-slate-700">{profile.termination_date || '—'}</span></div>
                          <div>
                            <span className="text-slate-400 block">Salario</span>
                            <span className="font-semibold text-slate-700">
                              {profile.salary ? `$${Number(profile.salary).toLocaleString('es-MX', { minimumFractionDigits: 2 })}` : '—'}
                              {profile.salary_period ? ` (${SALARY_PERIOD_LABELS[profile.salary_period] || profile.salary_period})` : ''}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Horas de trabajo</span>
                            <span className="text-slate-700">{profile.working_hours ? `${profile.working_hours} h` : '—'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        Horario Semanal
                      </span>
                      {!isEditingSchedule && (
                        <button
                          onClick={() => {
                            setScheduleForm(buildWeeklyForm(schedule));
                            setIsEditingSchedule(true);
                          }}
                          className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil size={13} /> Editar horario
                        </button>
                      )}
                    </div>

                    {isEditingSchedule ? (
                      <div className="space-y-4">
                        {/* Acciones rápidas */}
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 text-xs">
                          <div className="flex gap-1.5">
                            <select
                              value={copySourcePin}
                              onChange={(e) => setCopySourcePin(e.target.value)}
                              className="flex-1 border border-slate-300 rounded px-2 py-1 bg-white outline-none"
                            >
                              <option value="">Copiar horario de...</option>
                              {employees
                                .filter((e) => e.zk_pin !== selectedPin)
                                .map((e) => (
                                  <option key={e.zk_pin} value={e.zk_pin}>
                                    #{e.zk_pin} {e.first_name} {e.last_name}
                                  </option>
                                ))}
                            </select>
                            <button
                              type="button"
                              onClick={handleCopySchedule}
                              disabled={!copySourcePin || savingSchedule}
                              className="px-2.5 py-1 bg-slate-700 hover:bg-slate-800 text-white rounded disabled:opacity-40 cursor-pointer"
                            >
                              Copiar
                            </button>
                          </div>

                          <div className="flex gap-1.5">
                            <select
                              value={bulkShiftId}
                              onChange={(e) => setBulkShiftId(e.target.value)}
                              className="flex-1 border border-slate-300 rounded px-2 py-1 bg-white outline-none"
                            >
                              <option value="">Aplicar turno a días laborales...</option>
                              {shifts.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={handleApplyBulkShift}
                              disabled={!bulkShiftId}
                              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-40 cursor-pointer"
                            >
                              Aplicar
                            </button>
                          </div>
                        </div>

                        {/* Matriz de los 7 días */}
                        <div className="divide-y divide-slate-100 text-xs">
                          {scheduleForm.map((day) => (
                            <div key={day.day_of_week} className="py-2 flex items-center justify-between gap-2">
                              <span className="font-medium text-slate-700 w-20">{dayNames[day.day_of_week]}</span>

                              <label className="flex items-center gap-1.5 text-slate-500 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={day.is_day_off}
                                  onChange={(e) => handleDayChange(day.day_of_week, 'is_day_off', e.target.checked)}
                                  className="rounded text-emerald-600"
                                />
                                Descanso
                              </label>

                              <select
                                disabled={day.is_day_off}
                                value={day.shift_id}
                                onChange={(e) => handleDayChange(day.day_of_week, 'shift_id', e.target.value)}
                                className="flex-1 border border-slate-300 rounded px-2 py-1 bg-white disabled:bg-slate-100 disabled:text-slate-400 outline-none"
                              >
                                <option value="">Sin turno</option>
                                {shifts.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name} ({s.shift1_start?.slice(0, 5)}-{s.shift1_end?.slice(0, 5)})
                                  </option>
                                ))}
                              </select>
                            </div>
                          ))}
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setIsEditingSchedule(false)}
                            className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveSchedule}
                            disabled={savingSchedule}
                            className="px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-md disabled:opacity-50 cursor-pointer"
                          >
                            {savingSchedule ? 'Guardando...' : 'Guardar horario'}
                          </button>
                        </div>
                      </div>
                    ) : schedule.length === 0 ? (
                      <p className="text-sm text-slate-400 text-center py-4">Sin horario configurado.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100 text-sm">
                        {schedule.map((shift) => (
                          <li key={shift.day_of_week} className="py-2.5 flex items-start justify-between gap-2">
                            <span className={`font-medium ${shift.is_day_off ? 'text-slate-400' : 'text-slate-700'}`}>
                              {dayNames[shift.day_of_week]}
                            </span>
                            {shift.is_day_off ? (
                              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                                Descanso
                              </span>
                            ) : shift.shift1_start ? (
                              <div className="text-right font-mono text-xs text-slate-700 space-y-0.5">
                                {shift.shift_name && (
                                  <p className="font-sans font-semibold text-emerald-700">{shift.shift_name}</p>
                                )}
                                <div>{formatTime(shift.shift1_start)} - {formatTime(shift.shift1_end)}</div>
                                {shift.shift2_start && (
                                  <div className="text-slate-500">
                                    {formatTime(shift.shift2_start)} - {formatTime(shift.shift2_end)}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">Sin turno</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* COLUMNA DERECHA: Panel con 4 Pestañas y Selector de Fechas */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              {/* Barra de Pestañas */}
              <div className="flex overflow-x-auto border-b border-slate-100 bg-slate-50/60 px-2">
                {[
                  { id: 'summary', label: 'Resumen', icon: Activity },
                  { id: 'history', label: 'Historial de asistencia', icon: Calendar },
                  { id: 'incidences', label: 'Incidencias', icon: BriefcaseMedical },
                  { id: 'activity', label: 'Actividad reciente', icon: Clock },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = detailTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setDetailTab(tab.id)}
                      className={`flex items-center gap-2 px-4 py-3.5 text-sm font-medium whitespace-nowrap border-b-2 transition cursor-pointer ${
                        active
                          ? 'border-emerald-600 text-emerald-700 bg-white'
                          : 'border-transparent text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Icon size={16} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Barra de Filtro por Rango de Fechas */}
              <div className="px-6 py-3.5 bg-slate-50/40 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500 font-medium">
                  {filterStart && filterEnd
                    ? `Mostrando del ${filterStart} al ${filterEnd}`
                    : detailTab === 'summary' || detailTab === 'history'
                      ? 'Por defecto: últimos 7 días'
                      : 'Por defecto: últimos 15 registros'}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={filterStart}
                    onChange={(e) => setFilterStart(e.target.value)}
                    className="border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-700 bg-white outline-none focus:border-emerald-500"
                  />
                  <span className="text-xs text-slate-400">a</span>
                  <input
                    type="date"
                    value={filterEnd}
                    onChange={(e) => setFilterEnd(e.target.value)}
                    className="border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-700 bg-white outline-none focus:border-emerald-500"
                  />
                  <button
                    onClick={handleApplyDateFilter}
                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-medium transition cursor-pointer"
                  >
                    Consultar
                  </button>
                  {(filterStart || filterEnd) && (
                    <button
                      onClick={handleResetDateFilter}
                      title="Restablecer filtro"
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-md transition cursor-pointer"
                    >
                      <RotateCcw size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Contenido de la Pestaña Activa */}
              <div className="p-6">
                {/* PESTAÑA 1: RESUMEN */}
                {detailTab === 'summary' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                    <div className="p-4 rounded-xl border border-slate-100 bg-emerald-50/40">
                      <div className="flex items-center gap-2 text-emerald-600 text-xs font-semibold mb-1">
                        <CheckCircle size={15} /> Asistencias
                      </div>
                      <p className="text-2xl font-bold text-slate-800">{summary.asistencias ?? 0}</p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-100 bg-red-50/40">
                      <div className="flex items-center gap-2 text-red-600 text-xs font-semibold mb-1">
                        <XCircle size={15} /> Faltas
                      </div>
                      <p className="text-2xl font-bold text-slate-800">{summary.faltas ?? 0}</p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-100 bg-amber-50/40">
                      <div className="flex items-center gap-2 text-amber-600 text-xs font-semibold mb-1">
                        <AlertTriangle size={15} /> Retardos
                      </div>
                      <p className="text-2xl font-bold text-slate-800">{summary.retardos ?? 0}</p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-100 bg-blue-50/40">
                      <div className="flex items-center gap-2 text-blue-600 text-xs font-semibold mb-1">
                        <Clock size={15} /> Horas trabajadas
                      </div>
                      <p className="text-2xl font-bold font-mono text-slate-800">
                        {formatHoursToHHMM(summary.horas_trabajadas)}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-100 bg-purple-50/40">
                      <div className="flex items-center gap-2 text-purple-600 text-xs font-semibold mb-1">
                        <Timer size={15} /> Horas extra
                      </div>
                      <p className="text-2xl font-bold font-mono text-slate-800">
                        {formatHoursToHHMM(summary.horas_extra)}
                      </p>
                    </div>
                  </div>
                )}

                {/* PESTAÑA 2: HISTORIAL DE ASISTENCIA */}
                {detailTab === 'history' && (
                  <div className="overflow-x-auto border border-slate-100 rounded-lg">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Fecha</th>
                          <th className="px-4 py-3 font-semibold">Horario</th>
                          <th className="px-4 py-3 font-semibold">Entrada</th>
                          <th className="px-4 py-3 font-semibold">Salida</th>
                          <th className="px-4 py-3 font-semibold">Descansos</th>
                          <th className="px-4 py-3 font-semibold">Horas</th>
                          <th className="px-4 py-3 font-semibold">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {history.length === 0 ? (
                          <tr>
                            <td colSpan="7" className="text-center py-8 text-slate-400">
                              No hay historial diario en este periodo.
                            </td>
                          </tr>
                        ) : (
                          history.map((row, idx) => (
                            <tr key={idx} onClick={() => setDrawerDate(row.date)} className="hover:bg-emerald-50/50 transition cursor-pointer" title="Clic para ver o corregir checadas de este día">
                              <td className="px-4 py-3 font-medium text-slate-700">{row.date}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-500">{row.schedule}</td>
                              <td className="px-4 py-3 text-slate-700">{row.in_time || '-'}</td>
                              <td className="px-4 py-3 text-slate-700">{row.out_time || '-'}</td>
                              <td className="px-4 py-3 text-slate-600">
                                {row.break_minutes > 0 ? `${row.break_minutes} min` : '-'}
                              </td>
                              <td className="px-4 py-3 font-mono font-medium text-slate-700">
                                {formatHoursToHHMM(row.regular_hours)}
                              </td>
                              <td className="px-4 py-3">{getStatusBadge(row.status)}</td>
                    
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* PESTAÑA 3: INCIDENCIAS */}
                {detailTab === 'incidences' && (
                  <div className="overflow-x-auto border border-slate-100 rounded-lg">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Tipo</th>
                          <th className="px-4 py-3 font-semibold">Fecha</th>
                          <th className="px-4 py-3 font-semibold">Duración</th>
                          <th className="px-4 py-3 font-semibold">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {incidences.length === 0 ? (
                          <tr>
                            <td colSpan="4" className="text-center py-8 text-slate-400">
                              No hay incidencias registradas.
                            </td>
                          </tr>
                        ) : (
                          incidences.map((inc) => (
                            <tr
                              key={inc.id}
                              onClick={() =>
                                navigate('/incidences', {
                                  state: {
                                    editIncidenceId: inc.id,
                                    employeePin: profile.zk_pin,
                                  },
                                })
                              }
                              title="Clic para editar o eliminar esta incidencia"
                              className="hover:bg-emerald-50/50 transition cursor-pointer"
                            >
                              <td className="px-4 py-3">
                                <p className="font-semibold text-slate-800">{inc.type_name}</p>
                                {inc.notes && <p className="text-xs text-slate-400">{inc.notes}</p>}
                              </td>
                              <td className="px-4 py-3 text-slate-600">
                                {inc.start_date === inc.end_date
                                  ? inc.start_date
                                  : `${inc.start_date} al ${inc.end_date}`}
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-700">
                                {inc.duration_days} {inc.duration_days === 1 ? 'día' : 'días'}
                              </td>
                              <td className="px-4 py-3">{getStatusBadge(inc.status)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* PESTAÑA 4: ACTIVIDAD RECIENTE */}
                {detailTab === 'activity' && (
                  <div className="overflow-x-auto border border-slate-100 rounded-lg">
                    <table className="w-full text-left text-sm whitespace-nowrap">
                      <thead className="bg-slate-50 text-slate-500 text-xs uppercase">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Fecha y Hora</th>
                          <th className="px-4 py-3 font-semibold">Evento</th>
                          <th className="px-4 py-3 font-semibold">Método de autenticación</th>
                          <th className="px-4 py-3 font-semibold text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activity.length === 0 ? (
                          <tr>
                            <td colSpan="4" className="text-center py-8 text-slate-400">
                              No hay checadas recientes.
                            </td>
                          </tr>
                        ) : (
                          activity.map((log, idx) => (
                            <tr key={idx} className="hover:bg-slate-50 transition">
                              <td className="px-4 py-3 font-medium text-slate-700">
                                {new Date(log.check_time).toLocaleString()}
                              </td>
                              <td className="px-4 py-3">
                                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                                  log.status === 'Entrada' ? 'bg-emerald-100 text-emerald-700' :
                                  log.status === 'Salida' ? 'bg-slate-100 text-slate-700' : 'bg-amber-100 text-amber-700'
                                }`}>
                                  {log.status}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-slate-500 flex items-center gap-2">
                                {log.verify_method === '15' ? <ScanFace size={16} /> : <Fingerprint size={16} />}
                                {log.verify_method === '15' ? 'Rostro' : log.verify_method === '1' ? 'Huella' : 'Otro'}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    onClick={() => setDrawerDate(log.check_time.slice(0, 10))}
                                    className="p-1.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                                    title="Editar checada"
                                  >
                                    <Pencil size={14} />
                                  </button>
                                  <button
                                    onClick={async () => {
                                      const reason = window.prompt(
                                        'Motivo de eliminación:',
                                        'Checada duplicada'
                                      );
                                      if (reason === null) return;
                                      try {
                                        await deleteAttendanceLog(
                                          log.id,
                                          reason || 'Eliminación manual'
                                        );
                                        await fetchEmployeeDetail(
                                          selectedPin,
                                          filterStart || null,
                                          filterEnd || null
                                        );
                                      } catch (error) {
                                        console.error('Error eliminando checada:', error);
                                        alert('No se pudo eliminar la checada.');
                                      }
                                    }}
                                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                    title="Eliminar checada"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

          </div>
        )}
        <EmployeeDayDrawer
          isOpen={Boolean(drawerDate)}
          onClose={() => setDrawerDate(null)}
          employee={{
            zk_pin: profile.zk_pin,
            full_name: `${profile.first_name} ${profile.last_name}`,
            role: profile.role
          }}
          targetDate={drawerDate}
          onDataChanged={() => fetchEmployeeDetail(selectedPin, filterStart || null, filterEnd || null)}
        />
      </Layout>
    );
  }

  // ================= VISTA DE DIRECTORIO (GRID) =================
  return (
    <Layout>
      <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Directorio de Empleados</h1>
          <p className="text-slate-500 text-sm">Ordenado por ID de empleado</p>
        </div>
        <button
          onClick={() => {
            setCreateError('');
            setIsCreateModalOpen(true);
          }}
          className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-medium transition shadow-sm flex items-center gap-2 cursor-pointer"
        >
          <UserPlus size={18} /> Nuevo Empleado
        </button>
      </div>

      {/* Barra de búsqueda e interruptor de inactivos */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nombre, PIN o puesto..."
            className="w-full pl-9 pr-8 py-2 border border-slate-200 rounded-lg text-sm outline-none focus:border-emerald-500"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              title="Limpiar búsqueda"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <label className="flex items-center gap-3 cursor-pointer select-none">
          <span className="text-sm font-medium text-slate-600">Mostrar inactivos</span>
          <button
            type="button"
            role="switch"
            aria-checked={showInactive}
            onClick={() => setShowInactive((prev) => !prev)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
              showInactive ? 'bg-emerald-600' : 'bg-slate-200'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                showInactive ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </label>
      </div>

      {loading ? (
        <div className="text-center py-20 text-slate-500">Cargando directorio...</div>
      ) : employees.length === 0 ? (
        <div className="text-center py-20 text-slate-400">
          No se encontraron empleados{searchTerm ? ` para "${searchTerm}"` : ''}.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {employees.map((emp) => {
            const isInactive = emp.is_active === false;
            return (
              <div
                key={emp.zk_pin}
                onClick={() => handleSelectEmployee(emp.zk_pin)}
                className={`bg-white border rounded-xl p-6 cursor-pointer hover:shadow-md transition group ${
                  isInactive
                    ? 'border-slate-200 opacity-65 hover:border-slate-300'
                    : 'border-slate-200 hover:border-emerald-300'
                }`}
              >
                <div className="flex justify-between items-start mb-4">
                  <div className="w-12 h-12 bg-slate-100 text-slate-600 rounded-full flex items-center justify-center text-lg font-bold group-hover:bg-emerald-100 group-hover:text-emerald-600 transition">
                    {getInitials(emp.first_name, emp.last_name)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isInactive && (
                      <span className="text-[11px] font-semibold text-red-600 bg-red-50 border border-red-100 px-2 py-0.5 rounded">
                        Inactivo
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-1 rounded">
                      #{emp.zk_pin}
                    </span>
                  </div>
                </div>
                <h3 className="font-bold text-slate-800 text-lg group-hover:text-emerald-600 transition">
                  {emp.first_name} {emp.last_name}
                </h3>
                <p className="text-slate-500 text-sm">{emp.position || emp.role || 'General'}</p>
                {emp.today_shift && (
                  <p className="mt-3 pt-3 border-t border-slate-100 text-xs text-emerald-700 font-medium">
                    Hoy: {emp.today_shift}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Nuevo Empleado */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h2 className="text-lg font-bold text-slate-800">Registrar Nuevo Empleado</h2>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleCreateEmployee} className="p-6 space-y-5 text-sm overflow-y-auto">
              {createError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs">
                  {createError}
                </div>
              )}

              {/* Identificación y Datos Personales */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Identificación y Datos Personales</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">ID Biométrico (PIN) *</label>
                    <input required value={newEmployeeForm.zk_pin} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, zk_pin: e.target.value })} placeholder="Ej. 1005" className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Nombre *</label>
                    <input required value={newEmployeeForm.first_name} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, first_name: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Apellido *</label>
                    <input required value={newEmployeeForm.last_name} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, last_name: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">CURP</label>
                    <input maxLength={18} value={newEmployeeForm.curp} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, curp: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">RFC</label>
                    <input maxLength={13} value={newEmployeeForm.rfc} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, rfc: e.target.value.toUpperCase() })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 font-mono" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">NSS</label>
                    <input maxLength={20} value={newEmployeeForm.nss} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, nss: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500 font-mono" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Teléfono</label>
                    <input value={newEmployeeForm.phone} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, phone: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Correo electrónico</label>
                    <input type="email" value={newEmployeeForm.email} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, email: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Fecha de nacimiento</label>
                    <input type="date" value={newEmployeeForm.birth_date} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, birth_date: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Nacionalidad</label>
                    <input value={newEmployeeForm.nationality} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, nationality: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Dirección</label>
                  <textarea rows={2} value={newEmployeeForm.address} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, address: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                </div>
              </div>

              {/* Información Laboral */}
              <div className="space-y-3 pt-4 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Información Laboral</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Puesto</label>
                    <input value={newEmployeeForm.position} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, position: e.target.value })} placeholder="Ej. Mesero, Cocina" className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de contrato</label>
                    <select value={newEmployeeForm.employee_type} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, employee_type: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:border-emerald-500">
                      <option value="">Seleccionar...</option>
                      <option value="Regular">Regular</option>
                      <option value="Prácticas">En prácticas</option>
                      <option value="A prueba">A prueba</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Fecha de ingreso</label>
                    <input type="date" value={newEmployeeForm.hire_date} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, hire_date: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de jornada</label>
                    <input value={newEmployeeForm.workday_type} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, workday_type: e.target.value })} placeholder="Diurna, Nocturna, Mixta" className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Salario ($)</label>
                    <input type="number" step="0.01" value={newEmployeeForm.salary} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, salary: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Periodo de pago</label>
                    <select value={newEmployeeForm.salary_period} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, salary_period: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:border-emerald-500">
                      <option value="">Seleccionar...</option>
                      <option value="Semanal">Semanal</option>
                      <option value="Quincenal">Quincenal</option>
                      <option value="Mensual">Mensual</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Horas de trabajo</label>
                    <input type="number" step="0.5" value={newEmployeeForm.working_hours} onChange={(e) => setNewEmployeeForm({ ...newEmployeeForm, working_hours: e.target.value })} placeholder="Ej. 8" className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creatingEmployee}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium disabled:opacity-50 cursor-pointer"
                >
                  {creatingEmployee ? 'Guardando...' : 'Guardar Empleado'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}