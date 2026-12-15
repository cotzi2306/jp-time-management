import { useState, useEffect } from 'react';
import {
  FileSpreadsheet, Calendar, Filter, AlertTriangle,
  User, Search, CheckCircle, XCircle, Clock, Timer,
  BriefcaseMedical, Sun, CalendarDays, FileText
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { jwtDecode } from 'jwt-decode';
import Layout from '../components/Layout';
import {
  getAttendanceReport,
  getAttendanceAnomalies,
  getEmployees,
  getEmployeePayrollReport
} from '../services/api';
import EmployeeDayDrawer from '../components/EmployeeDayDrawer';
import { format, subDays, startOfMonth, endOfMonth, parseISO } from 'date-fns';
import * as XLSX from 'xlsx-js-style';
import { FEATURES } from '../config/features';

// Convierte horas decimales (ej. 8.5) a formato HH:MM (ej. 08:30)
const formatHoursToHHMM = (decimalHours) => {
  const numeric = Number(decimalHours) || 0;
  const totalMinutes = Math.round(numeric * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
};

const formatVerifyMethod = (method) => {
  if (!method || method === '—') return '—';
  const map = { '1': 'Huella', '3': 'Contraseña', '4': 'Tarjeta', '15': 'Rostro', 'Manual': 'Manual' };
  return map[String(method)] || method;
};

const formatDateDMY = (isoDate) => {
  if (!isoDate) return '';
  try {
    return format(parseISO(isoDate), 'dd/MM/yyyy');
  } catch {
    return isoDate;
  }
};

export default function Reports() {
  const [reportData, setReportData] = useState([]);
  const [reportMeta, setReportMeta] = useState(null);
  const [loading, setLoading] = useState(false);

  // Filtros de Fecha
  const [startDate, setStartDate] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));

  // Pestañas: 'payroll' | 'employee' | 'anomalies'
  const [viewMode, setViewMode] = useState('payroll');

  // Estado para Reporte por Empleado
  const [employees, setEmployees] = useState([]);
  const [empSearch, setEmpSearch] = useState('');
  const [showEmpDropdown, setShowEmpDropdown] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [employeeReport, setEmployeeReport] = useState(null);
  const [loadingEmpReport, setLoadingEmpReport] = useState(false);

  // Estado para Anomalías
  const [anomalies, setAnomalies] = useState([]);
  const [loadingAnomalies, setLoadingAnomalies] = useState(false);
  const [drawerTarget, setDrawerTarget] = useState(null);

  // Manipulación del Reporte
  const [excludeNoNss, setExcludeNoNss] = useState(false);
  const [showOvertime, setShowOvertime] = useState(true);
  const [userRole, setUserRole] = useState('tenant_admin');

  const isAdmin = userRole === 'tenant_admin';

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      const decoded = jwtDecode(token);
      setUserRole(decoded.role || 'supervisor');
    }
    loadEmployeesList();
    loadAnomalies();
  }, []);

  const loadEmployeesList = async () => {
    try {
      const data = await getEmployees();
      setEmployees(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error cargando empleados:', error);
    }
  };

  const fetchReport = async () => {
    setLoading(true);
    try {
      const data = await getAttendanceReport(startDate, endDate, excludeNoNss);
      if (data && Array.isArray(data.rows)) {
        setReportData(data.rows);
        setReportMeta(data.meta || null);
      } else {
        setReportData(Array.isArray(data) ? data : []);
        setReportMeta(null);
      }
    } catch (error) {
      console.error('Error generando reporte:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadAnomalies = async () => {
    setLoadingAnomalies(true);
    try {
      const data = await getAttendanceAnomalies(startDate, endDate);
      setAnomalies(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error cargando anomalías:', error);
    } finally {
      setLoadingAnomalies(false);
    }
  };

  const fetchEmployeeReport = async (pin, start = startDate, end = endDate) => {
    if (!pin) return;
    setLoadingEmpReport(true);
    try {
      const data = await getEmployeePayrollReport(pin, start, end);
      setEmployeeReport(data);
    } catch (error) {
      console.error('Error cargando reporte del empleado:', error);
    } finally {
      setLoadingEmpReport(false);
    }
  };

  const handleConsult = () => {
    fetchReport();
    loadAnomalies();
    if (selectedEmployee) {
      fetchEmployeeReport(selectedEmployee.zk_pin, startDate, endDate);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [excludeNoNss]);

  const filteredEmployees = employees.filter((emp) => {
    const term = empSearch.trim().toLowerCase();
    if (!term) return true;
    const fullName = `${emp.first_name} ${emp.last_name}`.toLowerCase();
    return fullName.includes(term) || String(emp.zk_pin).toLowerCase().includes(term);
  });

  const handleSelectEmployee = (emp) => {
    setSelectedEmployee(emp);
    setEmpSearch(`#${emp.zk_pin} - ${emp.first_name} ${emp.last_name}`);
    setShowEmpDropdown(false);
    fetchEmployeeReport(emp.zk_pin, startDate, endDate);
  };

  // Construye las filas del encabezado legal obligatorio para Excel
  const buildHeaderRows = (meta, extraLines = []) => {
    const m = meta || {};
    const periodText = `Del ${formatDateDMY(m.start_date || startDate)} al ${formatDateDMY(m.end_date || endDate)}`;
    const generatedText = m.generated_at || format(new Date(), 'dd/MM/yyyy HH:mm:ss');

    return [
      [`Razón Social: ${m.company_legal_name || 'Sin configurar'}`, `RFC: ${m.company_rfc || 'N/A'}`, `Registro Patronal (IMSS): ${m.imss_employer_reg || 'N/A'}`],
      [`Sucursal / Centro de trabajo: ${m.branch_name || 'Matriz'}`],
      [`Periodo: ${periodText}`, `Fecha y hora de generación: ${generatedText}`],
      ...extraLines,
      [], // Fila en blanco antes de la tabla
    ];
  };

  // Exportar a Excel con encabezado obligatorio
  const handleExportExcel = () => {
    const isEmployeeView = viewMode === 'employee';

    if (isEmployeeView && (!selectedEmployee || !employeeReport?.records?.length)) {
      return alert('Selecciona un empleado con registros en este periodo para exportar.');
    }
    if (!isEmployeeView && reportData.length === 0) {
      return alert('No hay datos para exportar.');
    }

    const meta = (isEmployeeView ? employeeReport.meta : reportMeta) || {};
    const periodText = `Del ${formatDateDMY(meta.start_date || startDate)} al ${formatDateDMY(meta.end_date || endDate)}`;
    const generatedText = meta.generated_at || format(new Date(), 'yyyy-MM-dd HH:mm:ss');

    const thinBorder = {
      top: { style: 'thin', color: { rgb: 'B4C6E7' } },
      bottom: { style: 'thin', color: { rgb: 'B4C6E7' } },
      left: { style: 'thin', color: { rgb: 'B4C6E7' } },
      right: { style: 'thin', color: { rgb: 'B4C6E7' } },
    };

    const headerStyle = {
      fill: { fgColor: { rgb: '4472C4' } },
      font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: thinBorder,
    };

    const makeCellStyle = (isAlt, align = 'center') => ({
      fill: isAlt ? { fgColor: { rgb: 'D9E1F2' } } : undefined,
      font: { name: 'Calibri', sz: 10, color: { rgb: '1E293B' } },
      alignment: { horizontal: align, vertical: 'center', wrapText: true },
      border: thinBorder,
    });

    const metaFont = { font: { name: 'Calibri', sz: 10, color: { rgb: '0F172A' } } };

    const aoa = [
      [`Razón Social: ${meta.company_legal_name || 'Sin configurar'}`, '', '', '', `RFC: ${meta.company_rfc || 'N/A'}`, '', '', `Registro Patronal (IMSS): ${meta.imss_employer_reg || 'N/A'}`],
      [`Sucursal / Centro de trabajo: ${meta.branch_name || 'Matriz'}`],
      [],
      [`Periodo: ${periodText}`],
    ];

    let headers = [];
    let bodyRows = [];
    let colWidths = [];
    let sheetName = 'Reporte Nómina';
    let fileName = `Nomina_${startDate}_al_${endDate}.xlsx`;

    if (isEmployeeView) {
      const emp = employeeReport.employee || selectedEmployee;
      const fullName = emp.full_name || `${selectedEmployee.first_name} ${selectedEmployee.last_name}`;
      aoa.push([`Empleado: #${emp.zk_pin} - ${fullName}`]);
      aoa.push([`Puesto: ${emp.position || 'General'}`, '', '', '', `RFC: ${emp.rfc || 'N/A'}`, '', '', `NSS: ${emp.nss || 'N/A'}`]);
      aoa.push([]);

      headers = [
        'Fecha', 'Día', 'Horario', 'Entrada', 'Salida', 'Descanso (min)',
        'Horas Regulares', ...(showOvertime ? ['Horas Extra'] : []), 'Status', 'Método de Autenticación'
      ];

      bodyRows = employeeReport.records.map((row) => [
        row.date,
        row.day_name,
        row.schedule,
        row.in_time || '-',
        row.out_time || '-',
        row.break_minutes || 0,
        formatHoursToHHMM(row.regular_hours),
        ...(showOvertime ? [formatHoursToHHMM(row.overtime_hours)] : []),
        row.status,
        formatVerifyMethod(row.verify_method),
      ]);

      colWidths = [12, 12, 15, 10, 10, 14, 15, ...(showOvertime ? [13] : []), 20, 20];
      sheetName = `Empleado_${selectedEmployee.zk_pin}`;
      fileName = `Reporte_${selectedEmployee.first_name}_${startDate}_al_${endDate}.xlsx`;
    } else {
      aoa.push([]);

      headers = [
        'ID', 'Nombre', 'RFC', 'NSS', 'Días Trab.', 'Faltas Inj.',
        'Inc / Perm / Vac', 'Hrs Ord.',
        ...(showOvertime ? ['Hrs Ext. Dobles', 'Hrs Ext. Triples'] : []),
        'Domingos Lab.', 'Festivos / Desc. Lab.'
      ];

      bodyRows = reportData.map((row) => [
        `#${row.zk_pin}`,
        `${row.first_name} ${row.last_name}`,
        row.rfc || 'N/A',
        row.nss || 'N/A',
        row.dias_trabajados ?? 0,
        row.faltas_injustificadas > 0 ? row.faltas_injustificadas : '-',
        row.inc_perm_vac || '-',
        formatHoursToHHMM(row.horas_ordinarias),
        ...(showOvertime ? [
          formatHoursToHHMM(row.horas_extra_dobles),
          formatHoursToHHMM(row.horas_extra_triples),
        ] : []),
        row.domingos_laborados > 0 ? row.domingos_laborados : '-',
        row.festivos_descansos_laborados > 0 ? row.festivos_descansos_laborados : '-',
      ]);

      colWidths = [8, 28, 16, 15, 11, 11, 14, 11, ...(showOvertime ? [14, 14] : []), 13, 16];
    }

    const headerRowIdx = aoa.length;
    aoa.push(headers);
    bodyRows.forEach((r) => aoa.push(r));

    const footerStartIdx = aoa.length + 2;
    aoa.push([], []);
    aoa.push([`Fecha y hora de generación: ${generatedText}`]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    for (let r = 0; r < headerRowIdx; r++) {
      for (let c = 0; c < headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (ws[ref]) ws[ref].s = metaFont;
      }
    }
    for (let r = footerStartIdx; r < aoa.length; r++) {
      const ref = XLSX.utils.encode_cell({ r, c: 0 });
      if (ws[ref]) ws[ref].s = metaFont;
    }

    for (let c = 0; c < headers.length; c++) {
      const ref = XLSX.utils.encode_cell({ r: headerRowIdx, c });
      if (ws[ref]) ws[ref].s = headerStyle;
    }

    for (let i = 0; i < bodyRows.length; i++) {
      const r = headerRowIdx + 1 + i;
      const isAlt = i % 2 === 0;
      for (let c = 0; c < headers.length; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (!ws[ref]) ws[ref] = { t: 's', v: '' };
        const align = !isEmployeeView && c === 1 ? 'left' : 'center';
        ws[ref].s = makeCellStyle(isAlt, align);
      }
    }

    ws['!cols'] = colWidths.map((wch) => ({ wch }));
    const rowHeights = [];
    rowHeights[headerRowIdx] = { hpt: 28 };
    for (let i = 0; i < bodyRows.length; i++) {
      rowHeights[headerRowIdx + 1 + i] = { hpt: 19 };
    }
    ws['!rows'] = rowHeights;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, fileName);
  };

  const handleExportPDF = () => {
    const isEmployeeView = viewMode === 'employee';

    if (isEmployeeView && (!selectedEmployee || !employeeReport?.records?.length)) {
      return alert('Selecciona un empleado con registros en este periodo para exportar.');
    }
    if (!isEmployeeView && reportData.length === 0) {
      return alert('No hay datos para exportar.');
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });
    const meta = (isEmployeeView ? employeeReport.meta : reportMeta) || {};
    const periodText = `Del ${formatDateDMY(meta.start_date || startDate)} al ${formatDateDMY(meta.end_date || endDate)}`;
    const generatedText = meta.generated_at || format(new Date(), 'yyyy-MM-dd HH:mm:ss');

    // --- ENCABEZADO DE EMPRESA ---
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);

    doc.text(`Razón Social: ${meta.company_legal_name || 'Sin configurar'}`, 14, 14);
    doc.text(`RFC: ${meta.company_rfc || 'N/A'}`, 125, 14);
    doc.text(`Registro Patronal (IMSS): ${meta.imss_employer_reg || 'N/A'}`, 190, 14);

    doc.text(`Sucursal / Centro de trabajo: ${meta.branch_name || 'Matriz'}`, 14, 20);
    doc.text(`Periodo: ${periodText}`, 14, 28);

    let tableStartY = 34;

    if (isEmployeeView) {
      const emp = employeeReport.employee || selectedEmployee;
      const fullName = emp.full_name || `${selectedEmployee.first_name} ${selectedEmployee.last_name}`;
      doc.setFont('helvetica', 'bold');
      doc.text(`Empleado: #${emp.zk_pin} - ${fullName}`, 14, 34);
      doc.setFont('helvetica', 'normal');
      doc.text(`Puesto: ${emp.position || 'General'}`, 14, 40);
      doc.text(`RFC: ${emp.rfc || 'N/A'}`, 125, 40);
      doc.text(`NSS: ${emp.nss || 'N/A'}`, 190, 40);
      tableStartY = 46;

      const head = [[
        'Fecha', 'Día', 'Horario', 'Entrada', 'Salida', 'Descanso\n(min)',
        'Horas\nRegulares', ...(showOvertime ? ['Horas\nExtra'] : []), 'Status', 'Método de\nAutenticación'
      ]];

      const body = employeeReport.records.map((row) => [
        row.date,
        row.day_name,
        row.schedule,
        row.in_time || '-',
        row.out_time || '-',
        row.break_minutes || 0,
        formatHoursToHHMM(row.regular_hours),
        ...(showOvertime ? [formatHoursToHHMM(row.overtime_hours)] : []),
        row.status,
        formatVerifyMethod(row.verify_method),
      ]);

      autoTable(doc, {
        startY: tableStartY,
        head,
        body,
        theme: 'grid',
        styles: {
          fontSize: 8.5,
          cellPadding: 2.2,
          halign: 'center',
          valign: 'middle',
          textColor: [20, 20, 20],
          lineColor: [180, 198, 231],
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: [68, 114, 196],
          textColor: 255,
          fontStyle: 'bold',
          halign: 'center',
        },
        alternateRowStyles: { fillColor: [217, 225, 242] },
        margin: { left: 14, right: 14 },
      });
    } else {
      const head = [[
        'ID', 'Nombre', 'RFC', 'NSS', 'Días\nTrab.', 'Faltas\nInj.',
        'Inc / Perm\n/ Vac', 'Hrs\nOrd.',
        ...(showOvertime ? ['Hrs Ext.\nDobles', 'Hrs Ext.\nTriples'] : []),
        'Dom.\nLab.', 'Fest / Desc.\nLab.'
      ]];

      const body = reportData.map((row) => [
        `#${row.zk_pin}`,
        `${row.first_name} ${row.last_name}`,
        row.rfc || 'N/A',
        row.nss || 'N/A',
        row.dias_trabajados ?? 0,
        row.faltas_injustificadas > 0 ? row.faltas_injustificadas : '-',
        row.inc_perm_vac || '-',
        formatHoursToHHMM(row.horas_ordinarias),
        ...(showOvertime ? [
          formatHoursToHHMM(row.horas_extra_dobles),
          formatHoursToHHMM(row.horas_extra_triples),
        ] : []),
        row.domingos_laborados > 0 ? row.domingos_laborados : '-',
        row.festivos_descansos_laborados > 0 ? row.festivos_descansos_laborados : '-',
      ]);

      autoTable(doc, {
        startY: tableStartY,
        head,
        body,
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 2,
          halign: 'center',
          valign: 'middle',
          textColor: [20, 20, 20],
          lineColor: [180, 198, 231],
          lineWidth: 0.2,
        },
        columnStyles: {
          1: { halign: 'left', cellWidth: 42 },
        },
        headStyles: {
          fillColor: [68, 114, 196],
          textColor: 255,
          fontStyle: 'bold',
          halign: 'center',
        },
        alternateRowStyles: { fillColor: [217, 225, 242] },
        margin: { left: 14, right: 14 },
      });
    }

    // --- PIE DE PÁGINA ---
    let finalY = (doc.lastAutoTable?.finalY || tableStartY) + 12;
    if (finalY > doc.internal.pageSize.getHeight() - 20) {
      doc.addPage();
      finalY = 20;
    }

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Fecha y hora de generación: ${generatedText}`, 14, finalY);

    const fileName = isEmployeeView
      ? `Reporte_${selectedEmployee.first_name}_${startDate}_al_${endDate}.pdf`
      : `Nomina_${startDate}_al_${endDate}.pdf`;

    doc.save(fileName);
  };

  const setRange = (type) => {
    const today = new Date();
    if (type === 'week') {
      setStartDate(format(subDays(today, 6), 'yyyy-MM-dd'));
      setEndDate(format(today, 'yyyy-MM-dd'));
    } else if (type === 'biweek') {
      setStartDate(format(subDays(today, 15), 'yyyy-MM-dd'));
      setEndDate(format(today, 'yyyy-MM-dd'));
    } else if (type === 'month') {
      setStartDate(format(startOfMonth(today), 'yyyy-MM-dd'));
      setEndDate(format(endOfMonth(today), 'yyyy-MM-dd'));
    }
  };

  const getStatusBadge = (status) => {
    const styles = {
      'Asistencia': 'bg-emerald-100 text-emerald-700',
      'Retardo': 'bg-amber-100 text-amber-700',
      'Falta': 'bg-red-100 text-red-700',
      'Falta injustificada': 'bg-red-100 text-red-700',
      'Descanso': 'bg-slate-100 text-slate-500',
      'Día festivo': 'bg-purple-100 text-purple-700',
      'Festivo Laborado': 'bg-indigo-100 text-indigo-700',
      'Asistencia en Descanso': 'bg-indigo-100 text-indigo-700',
    };
    const cls = styles[status] || 'bg-blue-100 text-blue-700';
    return <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${cls}`}>{status}</span>;
  };

  const cards = employeeReport?.cards || {};

  return (
    <Layout>
      <div className="flex flex-wrap justify-between items-end gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Generador de Reportes</h1>
          <p className="text-slate-500 text-sm">Auditoría de tiempos, incidencias y prenómina</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExportPDF}
            className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-lg font-medium transition shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <FileText size={18} /> Exportar a PDF
          </button>
          <button
            onClick={handleExportExcel}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-lg font-medium transition shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet size={18} /> Exportar a Excel
          </button>
        </div>
      </div>

      {/* Panel de Filtros */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-6 mb-6">
        <div className="flex flex-col md:flex-row gap-8">
          <div className="flex-1">
            <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2">
              <Calendar size={16} /> Periodo a evaluar
            </h3>
            <div className="flex gap-3 mb-3">
              <button onClick={() => setRange('week')} className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs rounded-md font-medium transition cursor-pointer">Últimos 7 días</button>
              {FEATURES.betaButtons &&(<button onClick={() => setRange('biweek')} className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs rounded-md font-medium transition cursor-pointer">Quincena</button>)}
              <button onClick={() => setRange('month')} className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs rounded-md font-medium transition cursor-pointer">Mes Actual</button>
            </div>
            <div className="flex flex-wrap gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Desde</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border border-slate-200 rounded-md px-3 py-1.5 text-sm outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Hasta</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="border border-slate-200 rounded-md px-3 py-1.5 text-sm outline-none focus:border-blue-500" />
              </div>
              <div className="flex items-end">
                <button onClick={handleConsult} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 rounded-md text-sm font-medium transition cursor-pointer">
                  Consultar
                </button>
              </div>
            </div>
          </div>

          {isAdmin && (
            <div className="flex-1 md:border-l md:border-slate-100 md:pl-8">
              <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-2">
                <Filter size={16} /> Ajustes del Reporte
              </h3>
              <div className="space-y-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeNoNss}
                    onChange={(e) => setExcludeNoNss(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span className="text-sm text-slate-700">Excluir empleados sin NSS</span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showOvertime}
                    onChange={(e) => setShowOvertime(e.target.checked)}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span className="text-sm text-slate-700">Incluir cálculo de Horas Extra (Dobles y Triples)</span>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Switch de 3 Pestañas */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex bg-slate-100 p-1 rounded-lg text-sm font-medium">
          <button
            type="button"
            onClick={() => setViewMode('payroll')}
            className={`px-3.5 py-1.5 rounded-md transition cursor-pointer ${
              viewMode === 'payroll' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Reporte General
          </button>

          <button
            type="button"
            onClick={() => setViewMode('employee')}
            className={`px-3.5 py-1.5 rounded-md transition flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'employee' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <User size={15} />
            Reporte por empleado
          </button>

          <button
            type="button"
            onClick={() => setViewMode('anomalies')}
            className={`px-3.5 py-1.5 rounded-md transition flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'anomalies' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <AlertTriangle size={15} />
            Por corregir
            {anomalies.length > 0 && (
              <span className="bg-red-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full">
                {anomalies.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* PESTAÑA 1: REPORTE GENERAL */}
      {viewMode === 'payroll' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-3 font-semibold">ID</th>
                  <th className="px-3 py-3 font-semibold">Nombre</th>
                  <th className="px-3 py-3 font-semibold">RFC</th>
                  <th className="px-3 py-3 font-semibold">NSS</th>
                  <th className="px-3 py-3 font-semibold text-center">Días Trab.</th>
                  <th className="px-3 py-3 font-semibold text-center text-red-600">Faltas Inj.</th>
                  <th className="px-3 py-3 font-semibold text-center text-blue-600">Inc / Perm / Vac</th>
                  <th className="px-3 py-3 font-semibold text-right">Hrs Ord.</th>
                  {showOvertime && (
                    <>
                      <th className="px-3 py-3 font-semibold text-right text-emerald-600">Hrs Ext. Dobles</th>
                      <th className="px-3 py-3 font-semibold text-right text-purple-600">Hrs Ext. Triples</th>
                    </>
                  )}
                  <th className="px-3 py-3 font-semibold text-center">Domingos Lab.</th>
                  <th className="px-3 py-3 font-semibold text-center">Festivos / Desc. Lab.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr><td colSpan="12" className="text-center py-10 text-slate-500">Calculando reporte de nómina...</td></tr>
                ) : reportData.length === 0 ? (
                  <tr><td colSpan="12" className="text-center py-10 text-slate-500">No hay registros para este periodo.</td></tr>
                ) : (
                  reportData.map((row) => (
                    <tr key={row.zk_pin} className="hover:bg-slate-50 transition">
                      <td className="px-3 py-3 font-mono text-xs text-slate-500">#{row.zk_pin}</td>
                      <td className="px-3 py-3">
                        <p className="font-bold text-slate-800">{row.first_name} {row.last_name}</p>
                        <p className="text-xs text-slate-400">{row.position || 'General'}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-600">{row.rfc || <span className="text-slate-300">N/A</span>}</td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-600">{row.nss || <span className="text-slate-300">N/A</span>}</td>
                      <td className="px-3 py-3 text-center font-bold text-slate-700">{row.dias_trabajados ?? 0}</td>
                      <td className="px-3 py-3 text-center font-bold text-red-600">{row.faltas_injustificadas > 0 ? row.faltas_injustificadas : '-'}</td>
                      <td className="px-3 py-3 text-center font-mono text-blue-700 font-medium">
                        {row.inc_perm_vac || '-'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-medium text-slate-700">
                        {formatHoursToHHMM(row.horas_ordinarias)}
                      </td>
                      {showOvertime && (
                        <>
                          <td className="px-3 py-3 text-right font-mono font-bold text-emerald-600">
                            {formatHoursToHHMM(row.horas_extra_dobles)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-bold text-purple-600">
                            {formatHoursToHHMM(row.horas_extra_triples)}
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3 text-center font-medium text-slate-700">
                        {row.domingos_laborados > 0 ? row.domingos_laborados : '-'}
                      </td>
                      <td className="px-3 py-3 text-center font-medium text-indigo-700">
                        {row.festivos_descansos_laborados > 0 ? row.festivos_descansos_laborados : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PESTAÑA 2: REPORTE POR EMPLEADO */}
      {viewMode === 'employee' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
              Buscar empleado por nombre o ID
            </label>
            <div className="relative max-w-md">
              <Search size={16} className="absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={empSearch}
                onFocus={() => setShowEmpDropdown(true)}
                onChange={(e) => {
                  setEmpSearch(e.target.value);
                  setShowEmpDropdown(true);
                }}
                placeholder="Escribe el nombre o PIN (ej. 101 o Juan)..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm outline-none focus:border-blue-500"
              />

              {showEmpDropdown && (
                <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                  {filteredEmployees.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-slate-400">Sin coincidencias.</p>
                  ) : (
                    filteredEmployees.map((emp) => (
                      <button
                        key={emp.zk_pin}
                        type="button"
                        onClick={() => handleSelectEmployee(emp)}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 flex items-center justify-between transition cursor-pointer"
                      >
                        <span className="font-medium text-slate-800">
                          {emp.first_name} {emp.last_name}
                        </span>
                        <span className="text-xs font-mono text-slate-400">#{emp.zk_pin}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {!selectedEmployee ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-slate-400 text-sm">
              Selecciona un empleado en el buscador para ver su reporte detallado del {startDate} al {endDate}.
            </div>
          ) : loadingEmpReport || !employeeReport ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-slate-400 text-sm">
              Cargando reporte de {selectedEmployee.first_name}...
            </div>
          ) : (
            <>
              {/* 9 Tarjetas de Resumen de Nómina */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500 font-semibold flex items-center gap-1.5 mb-1">
                    <CalendarDays size={14} /> Días del periodo
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.dias_periodo ?? 0}</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-emerald-600 font-semibold flex items-center gap-1.5 mb-1">
                    <CheckCircle size={14} /> Días trabajados
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.dias_trabajados ?? 0}</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-red-600 font-semibold flex items-center gap-1.5 mb-1">
                    <XCircle size={14} /> Faltas injustificadas
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.faltas_injustificadas ?? 0}</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-blue-600 font-semibold flex items-center gap-1.5 mb-1">
                    <BriefcaseMedical size={14} /> Inc / Perm / Vac
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.incidencias_total ?? 0}</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-600 font-semibold flex items-center gap-1.5 mb-1">
                    <Clock size={14} /> Horas ordinarias
                  </p>
                  <p className="text-2xl font-bold font-mono text-slate-800">
                    {formatHoursToHHMM(cards.horas_ordinarias)}
                  </p>
                </div>

                {showOvertime && (
                  <>
                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-emerald-600 font-semibold flex items-center gap-1.5 mb-1">
                        <Timer size={14} /> Hrs Extras Dobles
                      </p>
                      <p className="text-2xl font-bold font-mono text-slate-800">
                        {formatHoursToHHMM(cards.horas_extra_dobles)}
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-purple-600 font-semibold flex items-center gap-1.5 mb-1">
                        <Timer size={14} /> Hrs Extras Triples
                      </p>
                      <p className="text-2xl font-bold font-mono text-slate-800">
                        {formatHoursToHHMM(cards.horas_extra_triples)}
                      </p>
                    </div>
                  </>
                )}

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-amber-600 font-semibold flex items-center gap-1.5 mb-1">
                    <Sun size={14} /> Domingos laborados
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.domingos_laborados ?? 0}</p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-indigo-600 font-semibold flex items-center gap-1.5 mb-1">
                    <Calendar size={14} /> Festivos / Desc. lab.
                  </p>
                  <p className="text-2xl font-bold text-slate-800">{cards.festivos_descansos_laborados ?? 0}</p>
                </div>
              </div>

              {/* Tabla Diaria del Empleado (10 columnas) */}
              <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm whitespace-nowrap">
                    <thead className="bg-slate-50 border-b border-slate-100 text-slate-600 text-xs uppercase">
                      <tr>
                        <th className="px-3 py-3 font-semibold">Fecha</th>
                        <th className="px-3 py-3 font-semibold">Día</th>
                        <th className="px-3 py-3 font-semibold">Horario</th>
                        <th className="px-3 py-3 font-semibold">Entrada</th>
                        <th className="px-3 py-3 font-semibold">Salida</th>
                        <th className="px-3 py-3 font-semibold">Descanso</th>
                        <th className="px-3 py-3 font-semibold text-right">Hrs Regulares</th>
                        {showOvertime && (
                          <th className="px-3 py-3 font-semibold text-right text-emerald-600">Hrs Extra</th>
                        )}
                        <th className="px-3 py-3 font-semibold">Status</th>
                        <th className="px-3 py-3 font-semibold">Método Auth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {employeeReport.records?.length === 0 ? (
                        <tr>
                          <td colSpan="10" className="text-center py-10 text-slate-400">
                            No hay registros diarios para este empleado en el periodo seleccionado.
                          </td>
                        </tr>
                      ) : (
                        employeeReport.records.map((row, idx) => (
                          <tr
                            key={idx}
                            onClick={() =>
                              setDrawerTarget({
                                employee: {
                                  zk_pin: selectedEmployee.zk_pin,
                                  full_name: `${selectedEmployee.first_name} ${selectedEmployee.last_name}`,
                                  role: selectedEmployee.position
                                },
                                date: row.date
                              })
                            }
                            title="Clic para ver o corregir checadas de este día"
                            className="hover:bg-blue-50/40 cursor-pointer transition"
                          >
                            <td className="px-3 py-3 font-medium text-slate-700">{row.date}</td>
                            <td className="px-3 py-3 text-slate-600">{row.day_name}</td>
                            <td className="px-3 py-3 font-mono text-xs text-slate-500">{row.schedule}</td>
                            <td className="px-3 py-3 text-slate-700">{row.in_time || '-'}</td>
                            <td className="px-3 py-3 text-slate-700">{row.out_time || '-'}</td>
                            <td className="px-3 py-3 text-slate-600">
                              {row.break_minutes > 0 ? `${row.break_minutes} min` : '-'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-medium text-slate-700">
                              {formatHoursToHHMM(row.regular_hours)}
                            </td>
                            {showOvertime && (
                              <td className="px-3 py-3 text-right font-mono font-bold text-emerald-600">
                                {formatHoursToHHMM(row.overtime_hours)}
                              </td>
                            )}
                            <td className="px-3 py-3">{getStatusBadge(row.status)}</td>
                            <td className="px-3 py-3 text-xs text-slate-500">
                              {formatVerifyMethod(row.verify_method)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* PESTAÑA 3: POR CORREGIR (ANOMALÍAS) */}
      {viewMode === 'anomalies' && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-amber-50 border-b border-amber-100 text-amber-900 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3 font-semibold">Fecha</th>
                  <th className="px-4 py-3 font-semibold">Empleado</th>
                  <th className="px-4 py-3 font-semibold">Anomalías detectadas</th>
                  <th className="px-4 py-3 font-semibold text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingAnomalies ? (
                  <tr><td colSpan="4" className="text-center py-10 text-slate-400">Buscando anomalías...</td></tr>
                ) : anomalies.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="text-center py-10 text-emerald-600 font-medium">
                      Sin anomalías en este periodo. Listo para nómina.
                    </td>
                  </tr>
                ) : (
                  anomalies.map((item, idx) => (
                    <tr
                      key={idx}
                      onClick={() => setDrawerTarget({ employee: item, date: item.date })}
                      className="hover:bg-amber-50/40 cursor-pointer transition"
                    >
                      <td className="px-4 py-3 font-medium text-slate-700">{item.date}</td>
                      <td className="px-4 py-3 font-bold text-slate-800">
                        #{item.zk_pin} {item.full_name}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {item.issues.map((issue, i) => (
                            <span key={i} className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-semibold">
                              {issue}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right text-xs font-semibold text-blue-600">
                        Corregir →
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <EmployeeDayDrawer
        isOpen={Boolean(drawerTarget)}
        onClose={() => setDrawerTarget(null)}
        employee={drawerTarget?.employee}
        targetDate={drawerTarget?.date}
        onDataChanged={handleConsult}
      />
    </Layout>
  );
}