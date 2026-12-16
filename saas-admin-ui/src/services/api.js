import axios from 'axios';

// Apuntamos al Nginx (puerto 8080) y a la ruta base de Python
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api/v1'
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Sliding expiration: el backend renueva el token en cada petición autenticada
const storeRefreshedToken = (response) => {
  const newToken = response?.headers?.['x-new-token'];
  if (newToken) localStorage.setItem('token', newToken);
};

api.interceptors.response.use(
  (response) => {
    storeRefreshedToken(response);
    return response;
  },
  (error) => {
    storeRefreshedToken(error.response);
    let message = "Error de conexión con el servidor.";
    let code = "NETWORK_ERROR";

    if (error.response) {
      const { status, data } = error.response;
      code = data?.code || `HTTP_${status}`;
      message = data?.message || data?.detail || `Error del servidor (${status})`;

      // Si el token expiró o es inválido, limpiar sesión y mandar al login
      if (status === 401 && window.location.pathname !== '/login') {
        localStorage.removeItem('token');
        window.location.href = '/login';
      }
    } else if (error.request) {
      message = "El servidor no responde. Verifica que los contenedores estén activos.";
    }

    // Emitir evento global para que el componente Toast muestre el error automáticamente
    window.dispatchEvent(
      new CustomEvent('api-error', { detail: { message, code } })
    );

    return Promise.reject(error);
  }
);

export const loginUser = async (email, password) => {
  // El endpoint completo será: http://localhost:8080/api/v1/auth/login
  const response = await api.post('/auth/login', { email, password });
  return response.data;
};

export const getAttendanceSummary = async (startDate, endDate) => {
  // Ya no enviamos el schema_name por URL, el backend lo saca del token
  const response = await api.get(`/attendance/summary`, {
    params: { start_date: startDate, end_date: endDate }
  });
  return response.data;
};

export const getEmployees = async ({ search = '', includeInactive = false } = {}) => {
  const params = {};
  if (search.trim()) params.search = search.trim();
  if (includeInactive) params.include_inactive = true;

  const response = await api.get('/employees', { params });
  return response.data;
};

export const createEmployee = async (payload) => {
  const response = await api.post('/employees', payload);
  return response.data;
};

export const getAllEmployeeSchedules = async () => {
  const response = await api.get('/shifts/schedules');
  return response.data;
};

export const bulkUpdateEmployeeSchedules = async (updates) => {
  const response = await api.put('/shifts/schedules/bulk', { updates });
  return response.data;
};

export const getShifts = async () => {
  const response = await api.get('/shifts');
  return response.data;
};

export const createShift = async (shiftData) => {
  const response = await api.post('/shifts', shiftData);
  return response.data;
};

export const updateShift = async (id, shiftData) => {
  const response = await api.put(`/shifts/${id}`, shiftData);
  return response.data;
};

export const deleteShift = async (id) => {
  const response = await api.delete(`/shifts/${id}`);
  return response.data;
};

export const updateEmployeeSchedule = async (pin, days) => {
  const response = await api.put(`/employees/${pin}/schedule`, { days });
  return response.data;
};

export const copyEmployeeSchedule = async (pin, sourceEmployeePin) => {
  const response = await api.post(`/employees/${pin}/schedule/copy`, {
    source_employee_pin: sourceEmployeePin
  });
  return response.data;
};

export const getAttendanceReport = async (startDate, endDate, excludeNoNss) => {
  const response = await api.get('/reports/attendance', {
    params: { 
      start_date: startDate, 
      end_date: endDate,
      exclude_no_nss: excludeNoNss
    }
  });
  return response.data;
};

export const getEmployeePayrollReport = async (pin, startDate, endDate) => {
  const response = await api.get(`/reports/employee/${pin}`, {
    params: { start_date: startDate, end_date: endDate },
  });
  return response.data;
};

export const getIncidenceTypes = async () => {
  const response = await api.get('/incidences/types');
  return response.data;
};

export const getIncidences = async ({ search, incidence_type_id, target_date, start_date, end_date, limit = 20 } = {}) => {
  const params = { limit };
  if (search) params.search = search;
  if (incidence_type_id) params.incidence_type_id = incidence_type_id;
  if (target_date) params.target_date = target_date;
  if (start_date) params.start_date = start_date;
  if (end_date) params.end_date = end_date;

  const response = await api.get('/incidences', { params });
  return response.data;
};

export const updateIncidence = async (id, data) => {
  const response = await api.put(`/incidences/${id}`, data);
  return response.data;
};

export const deleteIncidence = async (id) => {
  const response = await api.delete(`/incidences/${id}`);
  return response.data;
};

export const createIncidence = async (incidenceData) => {
  const response = await api.post('/incidences', incidenceData);
  return response.data;
};

export const getDailyAttendance = async (targetDate) => {
  const response = await api.get('/dashboard/daily-attendance', {
    params: { target_date: targetDate }
  });
  return response.data;
};

export const getEmployeeDayTimeline = async (pin, targetDate) => {
  const response = await api.get(`/dashboard/daily-attendance/${pin}/timeline`, {
    params: { target_date: targetDate }
  });
  return response.data;
};

export const getEmployeeDetail = async (pin, startDate = null, endDate = null) => {
  const params = {};
  if (startDate && endDate) {
    params.start_date = startDate;
    params.end_date = endDate;
  }
  const response = await api.get(`/employees/${pin}`, { params });
  return response.data;
};

export const updateEmployee = async (pin, employeeData) => {
  const response = await api.put(`/employees/${pin}`, employeeData);
  return response.data;
};

export const createAttendanceLog = async (payload) => {
  const response = await api.post('/attendance/logs', payload);
  return response.data;
};

export const updateAttendanceLog = async (logId, payload) => {
  const response = await api.put(`/attendance/logs/${logId}`, payload);
  return response.data;
};

export const deleteAttendanceLog = async (logId, reason = 'Eliminación manual') => {
  const response = await api.delete(`/attendance/logs/${logId}`, { params: { reason } });
  return response.data;
};

export const getAttendanceAnomalies = async (startDate, endDate) => {
  const response = await api.get('/reports/anomalies', {
    params: { start_date: startDate, end_date: endDate }
  });
  return response.data;
};

export const getDeviceStatus = async () => {
  // Polling en segundo plano: no cuenta como actividad del usuario (no renueva el token)
  const response = await api.get('/devices/status', {
    headers: { 'X-Background-Request': 'true' }
  });
  return response.data;
};