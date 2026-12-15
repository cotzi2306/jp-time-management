import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FilePlus, FileText, CheckCircle, Clock, XCircle,
  BriefcaseMedical, Search, Calendar, RotateCcw,
  ChevronLeft, ChevronRight, Pencil, Trash2
} from 'lucide-react';
import Layout from '../components/Layout';
import {
  getEmployees,
  getIncidenceTypes,
  getIncidences,
  createIncidence,
  updateIncidence,
  deleteIncidence
} from '../services/api';
import { format, parseISO, addDays, subDays } from 'date-fns';

const getInitialForm = () => ({
  employee_pin: '',
  incidence_type_id: '',
  start_date: format(new Date(), 'yyyy-MM-dd'),
  end_date: format(new Date(), 'yyyy-MM-dd'),
  notes: '',
  status: 'Aprobada'
});

export default function Incidences() {
  const [incidences, setIncidences] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [incidenceTypes, setIncidenceTypes] = useState([]);
  const [loading, setLoading] = useState(true);

  const location = useLocation();
  const navigate = useNavigate();

  const pendingEditId = location.state?.editIncidenceId || null;
  const initialSearchPin = location.state?.employeePin || '';

  // Usa initialSearchPin como valor inicial de tu estado de búsqueda
  const [search, setSearch] = useState(initialSearchPin);

  // Filtros de búsqueda
  const [searchText, setSearchText] = useState('');
  const [filterType, setFilterType] = useState('');
  const [dateMode, setDateMode] = useState('single'); // 'single' | 'range'
  const [filterDate, setFilterDate] = useState('');
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');

  // Estado del modal (crear / editar)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState(getInitialForm());

  useEffect(() => {
    const loadCatalogs = async () => {
      try {
        const [empData, typesData] = await Promise.all([
          getEmployees(),
          getIncidenceTypes()
        ]);
        setEmployees(empData);
        setIncidenceTypes(typesData);
      } catch (error) {
        console.error("Error cargando catálogos:", error);
      }
    };
    loadCatalogs();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadIncidences();
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText, filterType, dateMode, filterDate, filterStart, filterEnd]);

  const loadIncidences = async () => {
    setLoading(true);
    try {
      const params = {
        search: searchText.trim() || undefined,
        incidence_type_id: filterType ? parseInt(filterType, 10) : undefined,
        limit: 20
      };

      if (dateMode === 'single' && filterDate) {
        params.target_date = filterDate;
      } else if (dateMode === 'range' && filterStart && filterEnd) {
        params.start_date = filterStart;
        params.end_date = filterEnd;
      }

      const incData = await getIncidences(params);
      setIncidences(incData);
    } catch (error) {
      console.error("Error cargando incidencias:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleShiftDate = (days) => {
    const base = filterDate ? parseISO(filterDate) : new Date();
    const nextDate = days > 0 ? addDays(base, days) : subDays(base, Math.abs(days));
    setFilterDate(format(nextDate, 'yyyy-MM-dd'));
  };

  const handleClearFilters = () => {
    setSearchText('');
    setFilterType('');
    setFilterDate('');
    setFilterStart('');
    setFilterEnd('');
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(getInitialForm());
    setShowModal(true);
  };

  const openEditModal = (inc) => {
    setEditingId(inc.id);
    setFormData({
      employee_pin: String(inc.employee_pin),
      incidence_type_id: String(inc.incidence_type_id),
      start_date: inc.start_date,
      end_date: inc.end_date,
      notes: inc.notes || '',
      status: inc.status
    });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...formData,
        incidence_type_id: parseInt(formData.incidence_type_id, 10)
      };

      if (editingId) {
        await updateIncidence(editingId, payload);
      } else {
        await createIncidence(payload);
      }

      setShowModal(false);
      setEditingId(null);
      await loadIncidences();
    } catch (error) {
      console.error("Error al guardar incidencia:", error);
    }
  };

  useEffect(() => {
    if (!pendingEditId || incidences.length === 0) return;

    const target = incidences.find((inc) => inc.id === pendingEditId);
    if (target) {
      openEditModal(target);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [pendingEditId, incidences]);

  const handleDelete = async (inc) => {
    const confirmMsg = `¿Eliminar la incidencia "${inc.type_name}" de ${inc.first_name} ${inc.last_name}?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      await deleteIncidence(inc.id);
      await loadIncidences();
    } catch (error) {
      console.error("Error al eliminar incidencia:", error);
    }
  };

  const formatPeriod = (start, end) => {
    const startFormatted = format(parseISO(start), 'dd/MM/yyyy');
    if (!end || start === end) return startFormatted;
    return `${startFormatted} - ${format(parseISO(end), 'dd/MM/yyyy')}`;
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'Aprobada':
        return <span className="px-2.5 py-1 bg-emerald-100 text-emerald-700 rounded-full text-xs font-bold flex items-center gap-1 w-fit"><CheckCircle size={12} /> Aprobada</span>;
      case 'Pendiente':
        return <span className="px-2.5 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-bold flex items-center gap-1 w-fit"><Clock size={12} /> Pendiente</span>;
      case 'Rechazada':
        return <span className="px-2.5 py-1 bg-red-100 text-red-700 rounded-full text-xs font-bold flex items-center gap-1 w-fit"><XCircle size={12} /> Rechazada</span>;
      default:
        return <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-bold w-fit">{status}</span>;
    }
  };

  const hasActiveFilters = Boolean(searchText || filterType || filterDate || filterStart || filterEnd);

  return (
    <Layout>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Incidencias Laborales</h1>
          <p className="text-slate-500 text-sm">Registro de permisos, vacaciones y ausentismos</p>
        </div>
        <button
          onClick={openCreateModal}
          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition shadow-sm flex items-center gap-2 cursor-pointer"
        >
          <FilePlus size={18} /> Nueva Incidencia
        </button>
      </div>

      {/* Barra de Búsqueda y Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          {/* Buscador de texto */}
          <div className="relative flex items-center">
            <Search size={15} className="absolute left-3 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar por nombre o ID..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-700 bg-white outline-none focus:border-blue-500 w-52"
            />
          </div>

          {/* Filtro por tipo de incidencia */}
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-700 bg-white outline-none focus:border-blue-500"
          >
            <option value="">Todos los tipos</option>
            {incidenceTypes.map((type) => (
              <option key={type.id} value={type.id}>{type.name}</option>
            ))}
          </select>

          {/* Switch Modo Día / Rango */}
          <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setDateMode('single');
                setFilterStart('');
                setFilterEnd('');
              }}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                dateMode === 'single' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Día
            </button>
            <button
              type="button"
              onClick={() => {
                setDateMode('range');
                setFilterDate('');
              }}
              className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                dateMode === 'range' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Rango
            </button>
          </div>

          {/* Selector de fecha según el modo */}
          {dateMode === 'single' ? (
            <div className="flex items-center border border-slate-300 bg-white rounded-lg overflow-hidden">
              <button
                type="button"
                onClick={() => handleShiftDate(-1)}
                title="Día anterior"
                className="px-2 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-blue-600 transition border-r border-slate-200 cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="relative flex items-center">
                <Calendar size={14} className="absolute left-2.5 text-slate-400 pointer-events-none" />
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="pl-8 pr-2 py-1.5 text-sm text-slate-700 bg-transparent outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => handleShiftDate(1)}
                title="Día siguiente"
                className="px-2 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-blue-600 transition border-l border-slate-200 cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={filterStart}
                onChange={(e) => setFilterStart(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 bg-white outline-none focus:border-blue-500"
              />
              <span className="text-xs text-slate-400">a</span>
              <input
                type="date"
                value={filterEnd}
                onChange={(e) => setFilterEnd(e.target.value)}
                className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 bg-white outline-none focus:border-blue-500"
              />
            </div>
          )}

          {hasActiveFilters && (
            <button
              onClick={handleClearFilters}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              <RotateCcw size={14} /> Limpiar
            </button>
          )}
        </div>

        <span className="text-xs text-slate-400">
          Mostrando hasta 20 registros más recientes
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-50 border-b border-slate-100 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Empleado</th>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Periodo</th>
                <th className="px-4 py-3 font-semibold text-center">Goce de Sueldo</th>
                <th className="px-4 py-3 font-semibold">Estatus</th>
                <th className="px-4 py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan="6" className="text-center py-10 text-slate-500">Cargando registros...</td></tr>
              ) : incidences.length === 0 ? (
                <tr><td colSpan="6" className="text-center py-10 text-slate-500">No se encontraron incidencias.</td></tr>
              ) : (
                incidences.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50 transition">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-800">{inc.first_name} {inc.last_name}</p>
                      <p className="text-xs text-slate-500 line-clamp-1">{inc.notes}</p>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-700">
                      <div className="flex items-center gap-2">
                        <BriefcaseMedical size={14} className="text-blue-500" /> {inc.type_name}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatPeriod(inc.start_date, inc.end_date)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {inc.paid ? (
                        <span className="text-emerald-600 font-bold">Sí</span>
                      ) : (
                        <span className="text-slate-400 font-medium">No</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {getStatusBadge(inc.status)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => openEditModal(inc)}
                          title="Editar incidencia"
                          className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition cursor-pointer"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          onClick={() => handleDelete(inc)}
                          title="Eliminar incidencia"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition cursor-pointer"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Registro / Edición */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="font-bold text-slate-800 flex items-center gap-2">
                <FileText size={18} /> {editingId ? 'Editar Incidencia' : 'Registrar Incidencia'}
              </h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <XCircle size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Empleado</label>
                <select required value={formData.employee_pin} onChange={e => setFormData({ ...formData, employee_pin: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white">
                  <option value="">Selecciona un empleado...</option>
                  {employees.map(emp => (
                    <option key={emp.zk_pin} value={emp.zk_pin}>{emp.first_name} {emp.last_name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Tipo de Incidencia</label>
                <select required value={formData.incidence_type_id} onChange={e => setFormData({ ...formData, incidence_type_id: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white">
                  <option value="">Selecciona el tipo...</option>
                  {incidenceTypes.map(type => (
                    <option key={type.id} value={type.id}>{type.name} {type.paid ? '(Con Goce)' : '(Sin Goce)'}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Desde</label>
                  <input required type="date" value={formData.start_date} onChange={e => setFormData({ ...formData, start_date: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Hasta</label>
                  <input required type="date" value={formData.end_date} onChange={e => setFormData({ ...formData, end_date: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Estatus</label>
                <select value={formData.status} onChange={e => setFormData({ ...formData, status: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white">
                  <option value="Aprobada">Aprobada</option>
                  <option value="Pendiente">Pendiente de autorización</option>
                  <option value="Rechazada">Rechazada</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Motivo / Notas</label>
                <textarea rows="3" value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 resize-none" placeholder="Opcional..."></textarea>
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                {editingId ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const current = incidences.find((i) => i.id === editingId);
                      if (!current) return;
                      await handleDelete(current);
                      setShowModal(false);
                      setEditingId(null);
                    }}
                    className="px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg font-medium transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={16} /> Eliminar
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-50 rounded-lg transition cursor-pointer">
                    Cancelar
                  </button>
                  <button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium transition shadow-sm cursor-pointer">
                    {editingId ? 'Actualizar' : 'Guardar'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}