import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { horarioSchema, resumenDeHorario } from './horario';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/horario.cjs');

const esquema = (dias, opens, closes) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: dias, opens, closes });
const LUN_SAB = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LUN_VIE = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

describe('entender el horario escrito a mano', () => {
  it('lee el de esta tienda, que es el que destapó el fallo', () => {
    expect(horarioSchema('Lun a Sáb - 09:00 am a 06:00 pm')).toEqual(esquema(LUN_SAB, '09:00', '18:00'));
  });

  it('da igual cómo se escriban los días y las horas', () => {
    const esperado = esquema(LUN_VIE, '09:00', '18:00');
    for (const t of ['Lunes a Viernes 9:00 am a 6:00 pm', 'Lun-Vie 09:00-18:00', 'lun a vie de 9am a 6pm',
      'LUNES A VIERNES 9 AM A 6 PM', 'Lun a Vie 9:00 a 18:00']) {
      expect(horarioSchema(t), t).toEqual(esperado);
    }
  });

  it('entiende toda la semana dicha de varias maneras', () => {
    const siete = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    for (const t of ['Todos los días 10:00 a 20:00', 'Toda la semana 10:00 a 20:00', 'Lunes a domingo 10:00 a 20:00']) {
      expect(horarioSchema(t).dayOfWeek, t).toEqual(siete);
    }
  });

  it('un día suelto, y dos días que no son un rango', () => {
    expect(horarioSchema('Sábado 8:00 am a 12:00 pm')).toEqual(esquema(['Saturday'], '08:00', '12:00'));
    // "y" no es "a": son dos días, no cinco.
    expect(horarioSchema('Lun y Sáb 9:00 am a 1:00 pm').dayOfWeek).toEqual(['Monday', 'Saturday']);
  });

  it('convierte bien la tarde y la medianoche', () => {
    expect(horarioSchema('Lun a Vie 12:00 am a 11:30 pm')).toEqual(esquema(LUN_VIE, '00:00', '23:30'));
    expect(horarioSchema('Lun a Vie 12:00 pm a 11:00 pm')).toEqual(esquema(LUN_VIE, '12:00', '23:00'));
  });
});

// Esta mitad es la que importa: lo que NO se entiende no se publica. Un horario equivocado en
// los datos estructurados manda gente a una puerta cerrada.
describe('cuándo se calla', () => {
  it('sin am ni pm, un cierre antes de la apertura no se adivina', () => {
    // "9:00 a 6:00" casi seguro son las 6 de la tarde. "Casi seguro" no basta.
    expect(horarioSchema('9:00 a 6:00')).toBeNull();
    expect(horarioSchema('Lun a Vie 9:00 a 6:00')).toBeNull();
  });

  it('un horario partido en dos tramos necesitaría dos bloques', () => {
    expect(horarioSchema('Lun a Vie 9-12 y 2-6')).toBeNull();
  });

  it('sin días o sin horas no hay nada que declarar', () => {
    for (const t of ['9:00 am a 6:00 pm', 'Lun a Vie', 'Lunes a Domingo 24 horas', 'cuando puedo', 'Cerrado', '', '   ']) {
      expect(horarioSchema(t), t).toBeNull();
    }
  });

  it('un rango que da la vuelta a la semana no se supone', () => {
    expect(horarioSchema('Sáb a Lun 9am a 5pm')).toBeNull();
  });

  it('horas imposibles o vacías', () => {
    for (const t of ['Lun a Vie 25:00 a 30:00', 'Lun a Vie 9:99 am a 10:00 am', 'Lun a Vie 9 pm a 6 pm',
      'Lun a Vie 9:00 am a 9:00 am', 'Lun a Vie 13:00 pm a 14:00 pm']) {
      expect(horarioSchema(t), t).toBeNull();
    }
  });

  it('aguanta lo que no es texto', () => {
    for (const v of [null, undefined, 123, {}, []]) expect(horarioSchema(v), String(v)).toBeNull();
  });
});

describe('lo que se le enseña al dueño', () => {
  it('dice en español lo que se entendió', () => {
    expect(resumenDeHorario('Lun a Sáb - 09:00 am a 06:00 pm')).toBe('Lunes a Sábado, de 09:00 a 18:00');
    expect(resumenDeHorario('Sábado 8:00 am a 12:00 pm')).toBe('Sábado, de 08:00 a 12:00');
    expect(resumenDeHorario('Lun y Sáb 9:00 am a 1:00 pm')).toBe('Lunes, Sábado, de 09:00 a 13:00');
  });

  it('vacío cuando no se entendió, que es la señal de que el panel avisa', () => {
    expect(resumenDeHorario('cuando puedo')).toBe('');
    expect(resumenDeHorario('')).toBe('');
  });
});

// Las dos copias tienen que decir lo mismo, o la tienda enseñaría un horario y declararía otro.
describe('la copia del servidor dice lo mismo', () => {
  it('sobre los mismos horarios', () => {
    for (const t of ['Lun a Sáb - 09:00 am a 06:00 pm', 'Lun-Vie 09:00-18:00', 'Todos los días 10:00 a 20:00',
      'Sábado 8:00 am a 12:00 pm', '9:00 a 6:00', 'Lun a Vie 9-12 y 2-6', 'cuando puedo', '',
      'Lunes a Domingo 24 horas', 'Sáb a Lun 9am a 5pm']) {
      expect(servidor.horarioSchema(t), t).toEqual(horarioSchema(t));
      expect(servidor.resumenDeHorario(t), t).toBe(resumenDeHorario(t));
    }
  });
});
