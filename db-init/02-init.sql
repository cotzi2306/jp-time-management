-- db-init/02-init.sql

-- ALTER DATABASE saas_db SET timezone TO 'America/Mexico_City';

-- ============================================================================
-- ESQUEMA PÚBLICO (Gestión del SaaS)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS public;

-- ----------------------------------------------------------------------------
-- Tabla: public.tenants
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    schema_name VARCHAR(50) UNIQUE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- Tabla: public.users
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE, -- NULL permitido solo para superadmins globales
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'tenant_user'
);

-- ----------------------------------------------------------------------------
-- Tabla: public.devices
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.devices (
    serial_number VARCHAR(50) PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name VARCHAR(255),
    location_name VARCHAR(100),
    last_seen_at TIMESTAMP
);

-- Índices del esquema público
CREATE INDEX IF NOT EXISTS idx_users_tenant_id ON public.users (tenant_id);
CREATE INDEX IF NOT EXISTS idx_devices_tenant_id ON public.devices (tenant_id);

-- ============================================================================
-- ESQUEMA DEL CLIENTE: tenant_jardinplaza
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS tenant_jardinplaza;

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.employees
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.employees (
    -- Identificación
    id SERIAL PRIMARY KEY,
    zk_pin VARCHAR(50) UNIQUE NOT NULL,
    -- Información personal
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    curp VARCHAR(18) UNIQUE,
    rfc VARCHAR(13) UNIQUE,
    nss VARCHAR(11) UNIQUE,
    address TEXT,
    phone VARCHAR(20),
    email VARCHAR(150),
    birth_date DATE,
    nationality VARCHAR(100) DEFAULT 'Mexicana',
    -- Información laboral
    hire_date DATE,
    termination_date DATE,
    salary NUMERIC(12,2),
    salary_period VARCHAR(20)
        CHECK (salary_period IN ('Semanal', 'Quincenal', 'Mensual')),
    working_hours NUMERIC(5,2),
    workday_type VARCHAR(50),
    employee_type VARCHAR(30) DEFAULT 'Regular',
    has_benefits BOOLEAN NOT NULL DEFAULT FALSE,
    position VARCHAR(100) DEFAULT 'General',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (termination_date IS NULL OR hire_date IS NULL OR termination_date >= hire_date)
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.attendance_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.attendance_logs (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    check_time TIMESTAMP NOT NULL,
    status VARCHAR(30), -- Entrada, Salida, Inicio Descanso, Fin Descanso
    verify_method VARCHAR(50)
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.incidence_types
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.incidence_types (
    id SERIAL PRIMARY KEY,
    name VARCHAR(60) NOT NULL,
    code VARCHAR(30) UNIQUE NOT NULL,
    affects_attendance BOOLEAN NOT NULL DEFAULT TRUE,
    paid BOOLEAN NOT NULL DEFAULT FALSE,
    requires_authorization BOOLEAN NOT NULL DEFAULT TRUE,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.employee_incidences
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.employee_incidences (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE CASCADE,
    incidence_type_id INTEGER NOT NULL
        REFERENCES tenant_jardinplaza.incidence_types(id)
        ON DELETE RESTRICT,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Aprobada'
        CHECK (status IN ('Pendiente', 'Aprobada', 'Rechazada', 'Cancelada')),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (end_date >= start_date)
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.daily_attendance_summary
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.daily_attendance_summary (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE CASCADE,
    date DATE NOT NULL,
    status VARCHAR(50) NOT NULL, -- Asistencia, Retardo, Falta, Vacaciones, Descanso, Permiso
    in_time TIME,
    out_time TIME,
    late_minutes INTEGER NOT NULL DEFAULT 0,
    break_minutes INTEGER NOT NULL DEFAULT 0,
    incidence_id INTEGER
        REFERENCES tenant_jardinplaza.employee_incidences(id)
        ON DELETE SET NULL,
    regular_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
    overtime_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
    UNIQUE (employee_pin, date)
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.shifts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.shifts (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) UNIQUE NOT NULL, -- ej. 'Matutino', 'Vespertino', 'Cortado'
    shift1_start TIME NOT NULL,
    shift1_end TIME NOT NULL,
    shift2_start TIME,                -- Opcional (solo para turnos cortados)
    shift2_end TIME,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (
        (shift2_start IS NULL AND shift2_end IS NULL)
        OR (shift2_start IS NOT NULL AND shift2_end IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.employee_schedules
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.employee_schedules (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE CASCADE,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7), -- 1=Lunes, 7=Domingo
    is_day_off BOOLEAN NOT NULL DEFAULT FALSE,
    shift_id INTEGER REFERENCES tenant_jardinplaza.shifts(id) ON DELETE SET NULL,
    UNIQUE (employee_pin, day_of_week)
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.attendance_audit_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.attendance_audit_logs (
    id SERIAL PRIMARY KEY,
    log_id INTEGER,                        -- Sin FK para conservar historial si se elimina el log
    employee_pin VARCHAR(50) NOT NULL,
    action VARCHAR(20) NOT NULL CHECK (action IN ('CREATE', 'UPDATE', 'DELETE')),
    old_check_time TIMESTAMP,
    new_check_time TIMESTAMP,
    old_status VARCHAR(30),
    new_status VARCHAR(30),
    reason TEXT,                           -- Motivo capturado por el gerente
    performed_by VARCHAR(100),             -- Usuario/email del JWT
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.tenant_settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.tenant_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    late_tolerance_minutes INTEGER NOT NULL DEFAULT 10,
    overtime_threshold_hours NUMERIC(4,2) NOT NULL DEFAULT 1.00,
    paid_incidence_hours NUMERIC(4,2) NOT NULL DEFAULT 8.00,
    deduct_break_minutes BOOLEAN NOT NULL DEFAULT FALSE,
    max_break_minutes INTEGER NOT NULL DEFAULT 30,
    company_legal_name VARCHAR(255) NOT NULL DEFAULT 'Razón Social Pendiente',
    company_rfc VARCHAR(13) NOT NULL DEFAULT '',
    imss_employer_reg VARCHAR(30) NOT NULL DEFAULT '',
    branch_name VARCHAR(150) NOT NULL DEFAULT 'Matriz',
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.holidays
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.holidays (
    id SERIAL PRIMARY KEY,
    holiday_date DATE UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL,
    is_mandatory BOOLEAN NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.attendance_logs_intern
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.attendance_logs_intern (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    check_time TIMESTAMP NOT NULL,
    status VARCHAR(30),
    verify_method VARCHAR(50),
    source_log_id INTEGER UNIQUE -- Evita duplicar al sincronizar desde attendance_logs
);

-- ----------------------------------------------------------------------------
-- Tabla: tenant_jardinplaza.daily_attendance_summary_intern
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_jardinplaza.daily_attendance_summary_intern (
    id SERIAL PRIMARY KEY,
    employee_pin VARCHAR(50) NOT NULL
        REFERENCES tenant_jardinplaza.employees(zk_pin)
        ON UPDATE CASCADE ON DELETE CASCADE,
    date DATE NOT NULL,
    status VARCHAR(50) NOT NULL,
    in_time TIME,
    out_time TIME,
    late_minutes INTEGER NOT NULL DEFAULT 0,
    break_minutes INTEGER NOT NULL DEFAULT 0,
    incidence_id INTEGER
        REFERENCES tenant_jardinplaza.employee_incidences(id)
        ON DELETE SET NULL,
    regular_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
    overtime_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
    UNIQUE (employee_pin, date)
);

-- ============================================================================
-- ÍNDICES DE RENDIMIENTO (tenant_jardinplaza)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_attendance_logs_pin_time
    ON tenant_jardinplaza.attendance_logs (employee_pin, check_time);

CREATE INDEX IF NOT EXISTS idx_attendance_logs_intern_pin_time
    ON tenant_jardinplaza.attendance_logs_intern (employee_pin, check_time);

CREATE INDEX IF NOT EXISTS idx_employee_incidences_pin_dates
    ON tenant_jardinplaza.employee_incidences (employee_pin, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_daily_summary_date
    ON tenant_jardinplaza.daily_attendance_summary (date);

CREATE INDEX IF NOT EXISTS idx_daily_summary_intern_date
    ON tenant_jardinplaza.daily_attendance_summary_intern (date);

CREATE INDEX IF NOT EXISTS idx_audit_logs_pin_created
    ON tenant_jardinplaza.attendance_audit_logs (employee_pin, created_at);


ALTER TABLE tenant_jardinplaza.attendance_logs
ADD CONSTRAINT uq_attendance_employee_time
UNIQUE (employee_pin, check_time);

-- ============================================================================
-- DATOS INICIALES (INSERTS)
-- ============================================================================

-- Registrar el primer cliente piloto
INSERT INTO public.tenants (name, schema_name)
VALUES ('Jardín Plaza', 'tenant_jardinplaza')
ON CONFLICT (schema_name) DO NOTHING;

-- Tipos de incidencia
INSERT INTO tenant_jardinplaza.incidence_types (name, code, affects_attendance, paid) VALUES
('Falta injustificada', 'ABSENCE', TRUE, FALSE),
('Falta justificada', 'JUSTIFIED_ABSENCE', TRUE, TRUE),
('Vacaciones', 'VACATION', TRUE, TRUE),
('Permiso con goce de sueldo', 'PAID_LEAVE', TRUE, TRUE),
('Permiso sin goce de sueldo', 'UNPAID_LEAVE', TRUE, FALSE),
('Incapacidad médica', 'SICK_LEAVE', TRUE, TRUE),
('Retardo autorizado', 'AUTHORIZED_LATE', TRUE, TRUE),
('Salida anticipada autorizada', 'EARLY_LEAVE', TRUE, TRUE),
('Día festivo', 'HOLIDAY', TRUE, TRUE)
ON CONFLICT (code) DO NOTHING;

-- Horarios iniciales de ejemplo
INSERT INTO tenant_jardinplaza.shifts (name, shift1_start, shift1_end) VALUES
('Matutino', '07:00', '15:00'),
('Vespertino', '11:00', '19:00')
ON CONFLICT (name) DO NOTHING;

-- Configuración inicial del tenant
INSERT INTO tenant_jardinplaza.tenant_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Días festivos 2026 (Ley Federal del Trabajo)
INSERT INTO tenant_jardinplaza.holidays (holiday_date, name) VALUES
('2026-01-01', 'Año Nuevo'),
('2026-02-02', 'Día de la Constitución'),
('2026-03-16', 'Natalicio de Benito Juárez'),
('2026-05-01', 'Día del Trabajo'),
('2026-09-16', 'Día de la Independencia'),
('2026-11-16', 'Revolución Mexicana'),
('2026-12-25', 'Navidad')
ON CONFLICT (holiday_date) DO NOTHING;

-- Insertar usuario de prueba para Miriam (el hash es 'admin123' encriptado con bcrypt)
INSERT INTO public.users (tenant_id, email, password_hash)
VALUES (
    (SELECT id FROM public.tenants WHERE name = 'Jardín Plaza'),
    'miriam@jardinplaza.com',
    '$2b$12$g89x9aTMKzLaEh4m/rOs0OTPIAnVI2nS7cmU76dRjEBNDIXrhpMMy'
)
ON CONFLICT (email) DO NOTHING;


-- Insertar el reloj biométrico de prueba para Jardín Plaza
INSERT INTO public.devices (serial_number, tenant_id, location_name, name)
VALUES (
    'AJE1262500825',
    (SELECT id FROM public.tenants WHERE name = 'Jardín Plaza'),
    'Entrada Principal',
    'SpeedFace-V5L'
)
ON CONFLICT (serial_number) DO NOTHING;