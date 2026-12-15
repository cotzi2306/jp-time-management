
import pandas as pd
from datetime import timedelta

def process_attendance(records: list) -> list:
    """
    Procesa una lista de registros crudos (diccionarios) y devuelve el resumen por empleado/día.
    """
    if not records:
        return []

    # Convertir a DataFrame para procesamiento rápido
    df = pd.DataFrame(records)
    df['check_time'] = pd.to_datetime(df['check_time'])
    df['date'] = df['check_time'].dt.date

    results = []

    # Agrupar por Empleado y Día
    for (pin, date), group in df.groupby(['employee_pin', 'date']):
        group = group.sort_values('check_time')
        
        # Extraer los eventos (tomamos el primero de cada tipo para evitar dobles checadas accidentales)
        entrada = group[group['status'] == 'Entrada']['check_time'].min()
        salida = group[group['status'] == 'Salida']['check_time'].max()
        inicio_descanso = group[group['status'] == 'Inicio Descanso']['check_time'].min()
        fin_descanso = group[group['status'] == 'Fin Descanso']['check_time'].max()

        # Variables de cálculo
        horas_trabajadas = 0.0
        retardo_minutos = 0
        descanso_minutos = 0
        descanso_interrumpido = False

        if pd.notnull(entrada):
            # Asumiendo horario de entrada 09:00 AM con 10 mins de tolerancia
            horario_esperado = pd.Timestamp(date).replace(hour=9, minute=0, second=0)
            limite_tolerancia = horario_esperado + timedelta(minutes=10)
            
            if entrada > limite_tolerancia:
                retardo = entrada - horario_esperado
                retardo_minutos = retardo.total_seconds() / 60

        if pd.notnull(inicio_descanso) and pd.notnull(fin_descanso):
            descanso = fin_descanso - inicio_descanso
            descanso_minutos = descanso.total_seconds() / 60
            
            # Regla de Descanso de 30 min
            if descanso_minutos < 30:
                descanso_interrumpido = True
                # Penalización o ajuste: si regresa antes, se le descuentan los 30 min completos por política
                descanso_minutos = 30 
        
        if pd.notnull(entrada) and pd.notnull(salida):
            tiempo_total = salida - entrada
            # Restar el tiempo de descanso (mínimo 30 mins si salió a comer)
            minutos_trabajados = (tiempo_total.total_seconds() / 60) - descanso_minutos
            horas_trabajadas = max(0, minutos_trabajados / 60)

        results.append({
            "employee_pin": pin,
            "date": date.isoformat(),
            "entrada": entrada.isoformat() if pd.notnull(entrada) else None,
            "salida": salida.isoformat() if pd.notnull(salida) else None,
            "retardo_minutos": round(retardo_minutos, 2),
            "descanso_minutos": round(descanso_minutos, 2),
            "descanso_interrumpido": descanso_interrumpido,
            "horas_laboradas": round(horas_trabajadas, 2),
            "estatus_dia": "Incompleto" if pd.isnull(salida) else "OK"
        })

    return results