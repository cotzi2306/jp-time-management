import { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Pencil,
  Trash2,
  Save,
  Clock,
  ShieldCheck,
  Coffee,
  LogIn,
  LogOut
} from 'lucide-react';
import {
  getEmployeeDayTimeline, // tu endpoint actual de logs del día (debe devolver `id`, `check_time`, `status`, `verify_method`)
  createAttendanceLog,
  updateAttendanceLog,
  deleteAttendanceLog
} from '../services/api';

const STATUS_OPTIONS = ['Entrada', 'Inicio Descanso', 'Fin Descanso', 'Salida'];

export default function EmployeeDayDrawer({ isOpen, onClose, employee, targetDate, onDataChanged }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);

  // Estado para agregar nueva checada
  const [showAdd, setShowAdd] = useState(false);
  const [newLog, setNewLog] = useState({ time: '18:00', status: 'Salida', reason: '' });

  // Estado para editar checada existente
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({ time: '', status: '', reason: '' });

  useEffect(() => {
    if (isOpen && employee?.zk_pin && targetDate) {
      loadDayLogs();
      setShowAdd(false);
      setEditingId(null);
    }
  }, [isOpen, employee?.zk_pin, targetDate]);

  const loadDayLogs = async () => {
    setLoading(true);
    try {
      const data = await getEmployeeDayTimeline(employee.zk_pin, targetDate);
      setLogs(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    await createAttendanceLog({
      employee_pin: employee.zk_pin,
      check_time: `${targetDate}T${newLog.time}:00`,
      status: newLog.status,
      reason: newLog.reason || 'Registro manual desde panel'
    });
    setShowAdd(false);
    setNewLog({ time: '18:00', status: 'Salida', reason: '' });
    await loadDayLogs();
    onDataChanged?.();
  };

  const startEdit = (log) => {
    const hhmm = log.time ? log.time.slice(0, 5): '';
    setEditingId(log.id);
    setEditForm({
      time: hhmm,
      status: log.status,
      reason: ''
    });
  };

  const handleUpdate = async (logId) => {
    await updateAttendanceLog(logId, {
      check_time: `${targetDate}T${editForm.time}:00`,
      status: editForm.status,
      reason: editForm.reason || 'Corrección manual desde panel'
    });
    setEditingId(null);
    await loadDayLogs();
    onDataChanged?.();
  };

  const handleDelete = async (logId) => {
    const reason = window.prompt('Motivo de eliminación (para auditoría):', 'Checada duplicada / errónea');
    if (reason === null) return;
    await deleteAttendanceLog(logId, reason || 'Eliminación manual');
    await loadDayLogs();
    onDataChanged?.();
  };

  const getEventIcon = (status) => {
    const s = (status || '').toLowerCase();
    if (s.includes('entrada')) {
      return <LogIn size={18} className="text-emerald-600" />;
    }
    if (s.includes('inicio descanso') || s.includes('fin descanso')) {
      return <Coffee size={18} className="text-amber-600" />;
    }
    if (s.includes('salida')) {
      return <LogOut size={18} className="text-slate-600" />;
    }
    return <Clock size={18} className="text-blue-600" />;
  };

  if (!isOpen || !employee) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex justify-between items-start bg-slate-50">
          <div>
            <h3 className="font-bold text-slate-800 text-lg">{employee.full_name}</h3>
            <p className="text-xs text-slate-500">
              #{employee.zk_pin} · {employee.role || 'Staff'} · <span className="font-semibold text-emerald-700">{targetDate}</span>
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Registros del día
            </span>
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer"
            >
              <Plus size={14} /> Agregar checada
            </button>
          </div>

          {/* Formulario rápido para agregar */}
          {showAdd && (
            <form onSubmit={handleAdd} className="p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-2.5 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  required
                  value={newLog.time}
                  onChange={(e) => setNewLog({ ...newLog, time: e.target.value })}
                  className="border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                />
                <select
                  value={newLog.status}
                  onChange={(e) => setNewLog({ ...newLog, status: e.target.value })}
                  className="border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                >
                  {STATUS_OPTIONS.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <input
                type="text"
                required
                placeholder="Motivo (ej. Olvidó checar salida)"
                value={newLog.reason}
                onChange={(e) => setNewLog({ ...newLog, reason: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white text-xs"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAdd(false)} className="text-xs text-slate-600 px-2.5 py-1 cursor-pointer">Cancelar</button>
                <button type="submit" className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg font-medium cursor-pointer">Guardar</button>
              </div>
            </form>
          )}

          {/* Lista cronológica */}
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8">Cargando registros...</p>
          ) : logs.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-8">Sin checadas registradas este día.</p>
          ) : (
            <div className="space-y-2.5">
              {logs.map((log) => (
                <div key={log.id} className="p-3.5 border border-slate-200 rounded-xl bg-white">
                  {editingId === log.id ? (
                    <div className="space-y-2 text-sm">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="time"
                          value={editForm.time}
                          onChange={(e) => setEditForm({ ...editForm, time: e.target.value })}
                          className="border border-slate-300 rounded-lg px-2 py-1"
                        />
                        <select
                          value={editForm.status}
                          onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                          className="border border-slate-300 rounded-lg px-2 py-1 bg-white"
                        >
                          {STATUS_OPTIONS.map((st) => <option key={st} value={st}>{st}</option>)}
                        </select>
                      </div>
                      <input
                        type="text"
                        placeholder="Motivo de corrección..."
                        value={editForm.reason}
                        onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                        className="w-full border border-slate-300 rounded-lg px-2 py-1 text-xs"
                      />
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditingId(null)} className="text-xs text-slate-500 px-2 py-1 cursor-pointer">Cancelar</button>
                        <button onClick={() => handleUpdate(log.id)} className="text-xs bg-blue-600 text-white px-2.5 py-1 rounded flex items-center gap-1 cursor-pointer">
                          <Save size={12} /> Guardar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          {getEventIcon(log.status)}
                          <span className="font-mono font-bold text-slate-800">
                            {log.time ? log.time.slice(0, 5) : '--:--'}
                          </span>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            {log.status}
                          </span>
                        </div>
                        {log.verify_method === 'Manual' && (
                          <p className="text-[11px] text-amber-600 flex items-center gap-1 mt-1">
                            <ShieldCheck size={12} /> Editado manualmente
                          </p>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <button onClick={() => startEdit(log)} className="p-1.5 text-slate-400 hover:text-blue-600 rounded cursor-pointer" title="Editar">
                          <Pencil size={14} />
                        </button>
                        <button onClick={() => handleDelete(log.id)} className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer" title="Eliminar">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}