import { useState, useEffect } from 'react';
import { Clock, Plus, Pencil, Trash2, X } from 'lucide-react';
import Layout from '../components/Layout';
import { getShifts, createShift, updateShift, deleteShift } from '../services/api';
import EmployeeSchedulesMatrix from '../components/EmployeeSchedulesMatrix';

const emptyForm = {
  name: '',
  shift1_start: '08:00',
  shift1_end: '16:00',
  has_split: false,
  shift2_start: '',
  shift2_end: '',
};

export default function Schedules() {
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    loadShifts();
  }, []);

  const loadShifts = async () => {
    setLoading(true);
    try {
      setShifts(await getShifts());
    } finally {
      setLoading(false);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowModal(true);
  };

  const openEdit = (shift) => {
    setEditingId(shift.id);
    setForm({
      name: shift.name,
      shift1_start: shift.shift1_start.slice(0, 5),
      shift1_end: shift.shift1_end.slice(0, 5),
      has_split: Boolean(shift.shift2_start),
      shift2_start: shift.shift2_start ? shift.shift2_start.slice(0, 5) : '',
      shift2_end: shift.shift2_end ? shift.shift2_end.slice(0, 5) : '',
    });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      name: form.name,
      shift1_start: form.shift1_start,
      shift1_end: form.shift1_end,
      shift2_start: form.has_split && form.shift2_start ? form.shift2_start : null,
      shift2_end: form.has_split && form.shift2_end ? form.shift2_end : null,
    };

    if (editingId) {
      await updateShift(editingId, payload);
    } else {
      await createShift(payload);
    }
    setShowModal(false);
    loadShifts();
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Eliminar este turno del catálogo?')) return;
    await deleteShift(id);
    loadShifts();
  };

  return (
    <Layout>
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Catálogo de Turnos</h1>
          <p className="text-slate-500 text-sm">Define los bloques horarios reutilizables para asignar a tu personal</p>
        </div>
        <button
          onClick={openCreate}
          className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-medium transition flex items-center gap-2 cursor-pointer"
        >
          <Plus size={18} /> Nuevo Turno
        </button>
      </div>

      {loading ? (
        <div className="text-center py-20 text-slate-500">Cargando turnos...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {shifts.map((s) => (
            <div key={s.id} className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-start mb-3">
                  <h3 className="font-bold text-slate-800 text-lg">{s.name}</h3>
                  <div className="flex gap-1">
                    <button onClick={() => openEdit(s)} className="p-1.5 text-slate-400 hover:text-blue-600 rounded cursor-pointer">
                      <Pencil size={16} />
                    </button>
                    <button onClick={() => handleDelete(s.id)} className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5 text-sm font-mono text-slate-600">
                  <p className="flex items-center gap-2">
                    <Clock size={15} className="text-emerald-600" />
                    {s.shift1_start.slice(0, 5)} - {s.shift1_end.slice(0, 5)}
                  </p>
                  {s.shift2_start && (
                    <p className="flex items-center gap-2 text-slate-500">
                      <Clock size={15} className="text-amber-500" />
                      {s.shift2_start.slice(0, 5)} - {s.shift2_end.slice(0, 5)}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <EmployeeSchedulesMatrix shifts={shifts} />

      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="font-bold text-slate-800">{editingId ? 'Editar Turno' : 'Nuevo Turno'}</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4 text-sm">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nombre del Turno</label>
                <input
                  required
                  placeholder="Ej. Matutino, Vespertino..."
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Entrada</label>
                  <input required type="time" value={form.shift1_start} onChange={(e) => setForm({ ...form, shift1_start: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Salida</label>
                  <input required type="time" value={form.shift1_end} onChange={(e) => setForm({ ...form, shift1_end: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                </div>
              </div>

              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.has_split}
                  onChange={(e) => setForm({ ...form, has_split: e.target.checked })}
                  className="rounded text-emerald-600"
                />
                Turno cortado (segundo bloque)
              </label>

              {form.has_split && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Entrada Bloque 2</label>
                    <input required type="time" value={form.shift2_start} onChange={(e) => setForm({ ...form, shift2_start: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Salida Bloque 2</label>
                    <input required type="time" value={form.shift2_end} onChange={(e) => setForm({ ...form, shift2_end: e.target.value })} className="w-full border border-slate-300 rounded-lg px-3 py-2 outline-none focus:border-emerald-500" />
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer">
                  Cancelar
                </button>
                <button type="submit" className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium cursor-pointer">
                  Guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}