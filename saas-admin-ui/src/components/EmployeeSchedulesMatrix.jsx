import { useState, useEffect } from 'react';
import { Search, Save, RotateCcw, CalendarDays } from 'lucide-react';
import { getAllEmployeeSchedules, bulkUpdateEmployeeSchedules } from '../services/api';

const DAYS = [
  { num: 1, label: 'Lun' },
  { num: 2, label: 'Mar' },
  { num: 3, label: 'Mié' },
  { num: 4, label: 'Jue' },
  { num: 5, label: 'Vie' },
  { num: 6, label: 'Sáb' },
  { num: 7, label: 'Dom' },
];

const encodeCellValue = (dayObj) => {
  if (!dayObj) return '';
  if (dayObj.is_day_off) return 'DAY_OFF';
  return dayObj.shift_id ? String(dayObj.shift_id) : '';
};

const decodeCellValue = (val) => {
  if (val === 'DAY_OFF') return { is_day_off: true, shift_id: null };
  if (!val) return { is_day_off: false, shift_id: null };
  return { is_day_off: false, shift_id: parseInt(val, 10) };
};

export default function EmployeeSchedulesMatrix({ shifts = [] }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  // Guarda solo celdas modificadas: { "pin|day": "DAY_OFF" | "" | "shiftId" }
  const [dirtyMap, setDirtyMap] = useState({});

  const loadMatrix = async () => {
    setLoading(true);
    try {
      const data = await getAllEmployeeSchedules();
      setRows(Array.isArray(data) ? data : []);
      setDirtyMap({});
    } catch (error) {
      console.error('Error cargando matriz de horarios:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMatrix();
  }, []);

  const handleCellChange = (pin, dayNum, newValue) => {
    const key = `${pin}|${dayNum}`;
    const originalRow = rows.find((r) => r.zk_pin === pin);
    const originalVal = encodeCellValue(originalRow?.days?.[String(dayNum)]);

    setDirtyMap((prev) => {
      const next = { ...prev };
      if (newValue === originalVal) {
        delete next[key];
      } else {
        next[key] = newValue;
      }
      return next;
    });
  };

  const handleApplyShiftToWeek = (pin, shiftIdVal) => {
    if (!shiftIdVal) return;
    const originalRow = rows.find((r) => r.zk_pin === pin);

    setDirtyMap((prev) => {
      const next = { ...prev };

      DAYS.forEach((d) => {
        const key = `${pin}|${d.num}`;
        const originalVal = encodeCellValue(originalRow?.days?.[String(d.num)]);
        const currentVal = key in prev ? prev[key] : originalVal;

        // Respeta los días que ya están marcados como Descanso
        if (currentVal === 'DAY_OFF') return;

        if (shiftIdVal === originalVal) {
          delete next[key];
        } else {
          next[key] = shiftIdVal;
        }
      });

      return next;
    });
  };

  const handleSaveAll = async () => {
    const entries = Object.entries(dirtyMap);
    if (entries.length === 0) return;

    setSaving(true);
    try {
      const updates = entries.map(([key, val]) => {
        const [employee_pin, dayStr] = key.split('|');
        const { is_day_off, shift_id } = decodeCellValue(val);
        return {
          employee_pin,
          day_of_week: parseInt(dayStr, 10),
          is_day_off,
          shift_id,
        };
      });

      await bulkUpdateEmployeeSchedules(updates);
      await loadMatrix();
    } catch (error) {
      console.error('Error guardando horarios:', error);
      alert('No se pudieron guardar los cambios de horarios.');
    } finally {
      setSaving(false);
    }
  };

  const filteredRows = rows.filter((emp) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      emp.full_name.toLowerCase().includes(q) ||
      String(emp.zk_pin).toLowerCase().includes(q) ||
      emp.position.toLowerCase().includes(q)
    );
  });

  const pendingCount = Object.keys(dirtyMap).length;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      {/* Encabezado y controles */}
      <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <CalendarDays size={18} className="text-emerald-600 shrink-0" />
          <div className="relative flex-1 max-w-sm">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar empleado, PIN o puesto..."
              className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <>
              <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                {pendingCount} {pendingCount === 1 ? 'cambio pendiente' : 'cambios pendientes'}
              </span>
              <button
                type="button"
                onClick={() => setDirtyMap({})}
                disabled={saving}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={14} /> Descartar
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={pendingCount === 0 || saving}
            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-40 transition cursor-pointer"
          >
            <Save size={15} /> {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </div>

      {/* Tabla Matriz */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs whitespace-nowrap">
          <thead className="bg-slate-50 border-b border-slate-100 text-slate-600 uppercase">
            <tr>
              <th className="px-4 py-3 font-semibold sticky left-0 bg-slate-50 z-10">Empleado</th>
              <th className="px-2 py-3 font-semibold text-center min-w-[145px]">
                Toda la semana
              </th>
              {DAYS.map((d) => (
                <th key={d.num} className="px-2 py-3 font-semibold text-center min-w-[130px]">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="text-center py-10 text-slate-400 text-sm">
                  Cargando horarios...
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-10 text-slate-400 text-sm">
                  No se encontraron empleados.
                </td>
              </tr>
            ) : (
              filteredRows.map((emp) => (
                <tr key={emp.zk_pin} className="hover:bg-slate-50/70 transition">
                  <td className="px-4 py-2.5 sticky left-0 bg-white z-10 border-r border-slate-100">
                    <p className="font-bold text-slate-800 text-sm">{emp.full_name}</p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      #{emp.zk_pin} · {emp.position}
                    </p>
                  </td>
                  <td className="px-2 py-2 border-l border-slate-100">
                    <select
                      value=""
                      onChange={(e) => handleApplyShiftToWeek(emp.zk_pin, e.target.value)}
                      className="w-full border border-blue-200 bg-blue-50/50 text-blue-700 font-medium rounded-md px-2 py-1.5 text-xs outline-none hover:bg-blue-50 cursor-pointer"
                    >
                      <option value="">Aplicar turno...</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  {DAYS.map((d) => {
                    const key = `${emp.zk_pin}|${d.num}`;
                    const isDirty = key in dirtyMap;
                    const currentVal = isDirty
                      ? dirtyMap[key]
                      : encodeCellValue(emp.days?.[String(d.num)]);

                    const cellStyle =
                      currentVal === 'DAY_OFF'
                        ? 'bg-slate-100 text-slate-500 border-slate-200'
                        : currentVal
                          ? 'bg-emerald-50/70 text-emerald-800 border-emerald-200 font-medium'
                          : 'bg-white text-slate-400 border-slate-200';

                    return (
                      <td key={d.num} className="px-2 py-2">
                        <select
                          value={currentVal}
                          onChange={(e) => handleCellChange(emp.zk_pin, d.num, e.target.value)}
                          className={`w-full border rounded-md px-2 py-1.5 text-xs outline-none cursor-pointer transition ${cellStyle} ${
                            isDirty ? 'ring-2 ring-amber-400' : 'focus:border-emerald-500'
                          }`}
                        >
                          <option value="">Sin turno</option>
                          <option value="DAY_OFF">Descanso</option>
                          {shifts.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.name} ({s.shift1_start?.slice(0, 5)}-{s.shift1_end?.slice(0, 5)})
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  })}
                  
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}