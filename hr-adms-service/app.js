const express = require('express');
const logger = require('./logger');
const pool = require('./db');
const app = express();

app.use(express.text({ type: '*/*' }));

app.use((req, res, next) => {
    logger.info(`[ADMS] ${req.method} ${req.originalUrl}`);
    next();
});

const zkStatusMap = {
    '0': 'Entrada',
    '1': 'Salida',
    '2': 'Inicio Descanso',
    '3': 'Fin Descanso'
};

// 1. HANDSHAKE INICIAL
app.get('/iclock/cdata', async (req, res) => {
    const sn = req.query.SN;
    logger.info(`Handshake ADMS recibido del reloj: ${sn}`);

    if (!sn) return res.status(400).send('ERROR');
    await touchDeviceHeartbeat(sn);

    const responseText = [
        `GET OPTION FROM: ${sn}`,
        'Stamp=9999',
        'OpStamp=9999',
        'ErrorDelay=60',
        'Delay=10',
        'TransTimes=00:00;14:05',
        'TransInterval=1',
        'TransFlag=1111000000',
        'TimeZone=-6',
        'Realtime=1',
        'Encrypt=0'
    ].join('\n');

    res.set('Content-Type', 'text/plain');
    res.status(200).send(responseText);
});

// 1.1 REGISTRO (Requerido por Push v3.1.2 / DeviceType=acc)
app.post('/iclock/registry', async (req, res) => {
    const sn = req.query.SN;
    logger.info(`Registro Push v3 recibido de: ${sn}`);
    await touchDeviceHeartbeat(sn);

    res.set('Content-Type', 'text/plain');
    res.status(200).send('RegistryCode=1234567890');
});

// 1.2 CONFIGURACIÓN DE SESIÓN (El reloj la pide justo después de /iclock/registry)
app.post('/iclock/push', async (req, res) => {
    const sn = req.query.SN;
    logger.info(`Solicitud de parámetros Push v3 de: ${sn}`);
    await touchDeviceHeartbeat(sn);

    const pushConfig = [
        'ServerVersion=3.0.1',
        'ServerName=ADMS',
        'PushVersion=3.1.2',
        'ErrorDelay=30',
        'RequestDelay=20',
        'TransTimes=00:00;14:00',
        'TransInterval=1',
        'TransTables=User Transaction',
        'Realtime=1',
        'SessionID=30BFB04B2C8AECC72C01C03BFD549D15',
        'TimeoutSec=10'
    ].join('\n');

    res.set('Content-Type', 'text/plain');
    res.status(200).send(pushConfig);
});


// Helper para parsear líneas clave=valor separadas por tabulador (Push v3.1.2)
function parseKeyValueLine(line) {
    const obj = {};
    for (const pair of line.split('\t')) {
        const idx = pair.indexOf('=');
        if (idx !== -1) {
            const key = pair.slice(0, idx).trim().toLowerCase();
            const val = pair.slice(idx + 1).trim();
            obj[key] = val;
        }
    }
    return obj;
}

const HR_ENGINE_URL = process.env.HR_ENGINE_URL || 'http://hr_engine_python:8000';
const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET;
if (!INTERNAL_API_SECRET) {
  throw new Error('Variable de entorno requerida no definida: INTERNAL_API_SECRET');
}


async function triggerRecalculation(schemaName, employeePin, targetDate) {
    try {
        const res = await fetch(`${HR_ENGINE_URL}/api/v1/internal/recalculate`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Internal-Secret': INTERNAL_API_SECRET
            },
            body: JSON.stringify({
                schema_name: schemaName,
                employee_pin: employeePin,
                target_date: targetDate
            })
        });

        const responseBody = await res.text();

        if (!res.ok) {
            logger.error(
                `[ERROR RECALCULO] HTTP ${res.status} | ` +
                `PIN: ${employeePin} | Fecha: ${targetDate} | ` +
                `Tenant: ${schemaName} | Detalle: ${responseBody}`
            );
        }
    } catch (err) {
        logger.error(
            `[ERROR RECALCULO] PIN: ${employeePin} | ` +
            `Fecha: ${targetDate} | Tenant: ${schemaName} | ` +
            `Detalle: ${err.stack || err.message}`
        );
    }
}


// 2. RECEPCIÓN DE CHECADAS (Push v3.1.2 rtlog/transaction y ATTLOG clásico)
app.post('/iclock/cdata', async (req, res) => {
    const serialNumber = req.query.SN;
    const table = (req.query.table || '').toLowerCase();
    const rawData = typeof req.body === 'string' ? req.body : '';

    await touchDeviceHeartbeat(serialNumber);

    // Solo procesamos tablas de checadas; el resto (rtstate, options, operlog) responde OK
    if (!['rtlog', 'transaction', 'attlog'].includes(table)) {
        logger.debug(`Trama ignorada (table=${table}) de ${serialNumber}`);
        return res.status(200).send('OK');
    }

    if (!serialNumber || !rawData.trim()) {
        return res.status(200).send('OK');
    }

    const client = await pool.connect();
    const pairsToRecalc = new Set();
    let schemaName = null;

    try {
        const tenantQuery = `
            SELECT t.schema_name 
            FROM public.devices d
            JOIN public.tenants t ON d.tenant_id = t.id
            WHERE TRIM(d.serial_number) = TRIM($1)
        `;
        const tenantResult = await client.query(tenantQuery, [serialNumber]);

        if (tenantResult.rows.length === 0) {
            logger.error(`Reloj desconocido intentando enviar datos: ${serialNumber}`);
            return res.status(401).send('Dispositivo no autorizado');
        }

        schemaName = tenantResult.rows[0].schema_name;
        const lines = rawData.split(/\r?\n/).filter(line => line.trim() !== '');

        for (const line of lines) {
            logger.debug(`[RTLOG RAW]: ${line}`);
            let pin = null;
            let timestamp = null;
            let rawStatus = '0';
            let verifyMethod = '15';

            if (table === 'rtlog' || table === 'transaction') {
                const data = parseKeyValueLine(line);
                pin = data.pin;
                timestamp = data.time;
                rawStatus = data.inoutstatus ?? '0';
                verifyMethod = data.verifytype || '15';

                // Ignorar eventos de puerta o usuarios no registrados (pin vacío o 0)
                if (!pin || pin === '0' || !timestamp) {
                    logger.debug(`Evento ignorado (sin PIN válido): ${line}`);
                    continue;
                }
            } else {
                // Formato clásico ATTLOG: PIN\tYYYY-MM-DD HH:MM:SS\tEstado\tVerificación
                const parts = line.split('\t');
                if (parts.length < 3) continue;
                pin = parts[0].trim();
                timestamp = parts[1].trim();
                rawStatus = parts[2].trim();
                verifyMethod = parts[3] ? parts[3].trim() : '15';
            }

            const statusStr = zkStatusMap[rawStatus] || `Desconocido (${rawStatus})`;

            const insertQuery = `
                INSERT INTO ${schemaName}.attendance_logs (employee_pin, check_time, status, verify_method)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (employee_pin, check_time) DO NOTHING
            `;
            const insertResult = await client.query(insertQuery, [pin, timestamp, statusStr, verifyMethod]);

            if (insertResult.rowCount > 0) {
                logger.info(`Checada registrada (${table}): PIN ${pin} en ${schemaName} - ${statusStr} (${timestamp})`);
                const targetDate = timestamp.slice(0, 10); // YYYY-MM-DD
                pairsToRecalc.add(`${pin}|${targetDate}`);
            } else {
                logger.debug(`Checada duplicada ignorada: PIN ${pin} (${timestamp})`);
            }
        }

        // Responder primero al reloj para liberar su memoria local
        res.set('Content-Type', 'text/plain');
        res.status(200).send('OK');
    } catch (error) {
        logger.error(`Error procesando trama ADMS de ${serialNumber}: ${error.message}`);
        return res.status(500).send('ERROR');
    } finally {
        client.release();
    }

    // Disparar recálculos en segundo plano sin bloquear al reloj
    for (const pair of pairsToRecalc) {
        const [pin, targetDate] = pair.split('|');
        triggerRecalculation(schemaName, pin, targetDate);
    }
});

// Helper para actualizar la última conexión del reloj
async function touchDeviceHeartbeat(sn) {
    if (!sn) return;
    try {
        const result = await pool.query(
            'UPDATE public.devices SET last_seen_at = NOW() WHERE TRIM(serial_number) = TRIM($1)',
            [sn]
        );
        if (result.rowCount === 0) {
            logger.warn(`Heartbeat recibido de SN=${sn}, pero no existe en public.devices`);
        }
    } catch (err) {
        logger.error(`Error actualizando heartbeat de ${sn}: ${err.message}`);
    }
}

// 3. HEARTBEAT: El reloj pregunta periódicamente si hay comandos pendientes
app.get('/iclock/getrequest', async (req, res) => {
    const sn = req.query.SN;
    logger.debug(`Heartbeat recibido de ${sn}`);
    await touchDeviceHeartbeat(sn);

    res.set('Content-Type', 'text/plain');
    res.status(200).send('OK');
});

app.get('/iclock/ping', async (req, res) => {
    await touchDeviceHeartbeat(req.query.SN);
    res.status(200).send('OK');
});

module.exports = app;