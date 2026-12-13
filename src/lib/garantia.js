// La garantía que le queda a algo que ya se facturó.
//
// Esto NO tiene espejo en api/_lib. El cálculo es solo para mirar: la factura guarda la fecha y
// el texto de la garantía, y de ahí sale la cuenta en pantalla. Un .cjs igual que nadie llama
// sería código muerto, y el día que se separaran del de aquí nadie se enteraría. Lo que sí se
// valida en el servidor es que el texto y el número de serie se guarden recortados, y eso vive
// donde se guardan los renglones (api/_lib/cotizaciones.cjs).
//
// EL CAMPO `warranty` DEL CATÁLOGO ES TEXTO LIBRE y se queda así: el dueño escribe "6 meses",
// "1 año", "90 días" o "Sin garantía" y eso es lo que sale impreso. Aquí se interpreta para
// poder restar fechas, pero si no se entiende no se rompe nada —se enseña el texto tal cual y
// se dice que no se pudo calcular—, que es mucho mejor que obligarlo a elegir de una lista.

const PALABRAS = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, nueve: 9, doce: 12, dieciocho: 18, veinticuatro: 24 };

// Sin tildes y en minúsculas: "1 Año", "1 ano" y "1 año" son lo mismo escritos con prisa.
const plano = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Lo que haya escrito en el número: dígitos o la palabra. "garantia de un año" es tan común
// como "1 año".
function cantidad(txt) {
  const n = txt.match(/(\d+)/);
  if (n) return Number(n[1]);
  for (const [palabra, valor] of Object.entries(PALABRAS)) {
    if (new RegExp(`\\b${palabra}\\b`).test(txt)) return valor;
  }
  return 0;
}

// Qué dice el texto de la garantía.
//
// Devuelve null cuando no hay garantía o no se entiende: quien llama decide qué enseñar. Se
// distinguen los dos casos con `entendido`, porque "Sin garantía" es una respuesta y "6 mesed"
// es una errata, y no se le dice lo mismo al dueño.
export function leerGarantia(texto) {
  const t = plano(texto).trim();
  if (!t) return { entendido: true, hay: false, motivo: 'vacio' };
  if (/\bsin\s+garantia\b|\bno\s+(tiene|hay|aplica)\b|^no$|^ninguna$/.test(t)) return { entendido: true, hay: false, motivo: 'sin' };
  if (/de\s*por\s*vida|vitalicia|lifetime|permanente/.test(t)) return { entendido: true, hay: true, perpetua: true };

  const n = cantidad(t);
  if (n > 0) {
    // Se mira de la unidad más larga a la más corta, porque "1 año (12 meses)" tiene las dos
    // escritas y la que manda es la primera.
    //
    // «año» llega aquí como «ano»: plano() descompone la ñ y le quita la tilde. Por eso no hace
    // falta buscar la ñ, y buscarla sería buscar algo que nunca llega.
    if (/\banos?\b|\byears?\b/.test(t)) return { entendido: true, hay: true, cantidad: n, unidad: 'anos' };
    if (/\bmes(es)?\b|\bmonths?\b/.test(t)) return { entendido: true, hay: true, cantidad: n, unidad: 'meses' };
    if (/\bdias?\b|\bdays?\b/.test(t)) return { entendido: true, hay: true, cantidad: n, unidad: 'dias' };
  }
  return { entendido: false, hay: false, motivo: 'no-entendido' };
}

// --- Fechas ---
//
// Todo a mano con los números del ISO. `new Date('2026-12-11')` se interpreta en UTC y en
// República Dominicana sale el día anterior; ya mordió una vez con la fecha de la tasa del
// Banco Central. Aquí no se construye una fecha local en ningún momento.

const partes = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  return m ? { a: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
};

const dosCifras = (n) => String(n).padStart(2, '0');
const diasDelMes = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();

// Sumar meses a una fecha, recortando al último día del mes cuando el día no existe: el 31 de
// enero más un mes es el 28 de febrero, no el 3 de marzo. Una garantía no puede durar más de lo
// que dice por un capricho del calendario.
function sumarMeses(p, meses) {
  const total = (p.a * 12) + (p.m - 1) + meses;
  const a = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return { a, m, d: Math.min(p.d, diasDelMes(a, m)) };
}

const sumarDias = (p, dias) => {
  const t = new Date(Date.UTC(p.a, p.m - 1, p.d + dias));
  return { a: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};

const aISO = (p) => `${p.a}-${dosCifras(p.m)}-${dosCifras(p.d)}`;

export function diasEntre(desdeISO, hastaISO) {
  const a = partes(desdeISO);
  const b = partes(hastaISO);
  if (!a || !b) return null;
  return Math.round((Date.UTC(b.a, b.m - 1, b.d) - Date.UTC(a.a, a.m - 1, a.d)) / 86400000);
}

// La fecha en la que se acaba. Se cuenta desde la fecha de la FACTURA, que es lo que el usuario
// pidió: el reloj de la garantía arranca cuando se entregó y se cobró, no cuando se cotizó.
export function vencimientoDeGarantia(fechaFactura, textoGarantia) {
  const p = partes(fechaFactura);
  const g = leerGarantia(textoGarantia);
  if (!p || !g.hay || g.perpetua) return '';
  if (g.unidad === 'dias') return aISO(sumarDias(p, g.cantidad));
  return aISO(sumarMeses(p, g.unidad === 'anos' ? g.cantidad * 12 : g.cantidad));
}

// Todo lo que hace falta para pintar una garantía en pantalla.
//
// `estado` es lo que decide el color: 'vigente', 'por-vencer' (queda un mes o menos, que es
// cuando conviene avisar al cliente), 'vencida', 'perpetua', 'sin' (no tiene) y 'desconocida'
// (el texto no se entendió).
export const DIAS_AVISO = 30;

export function estadoDeGarantia(fechaFactura, textoGarantia, hoy) {
  const g = leerGarantia(textoGarantia);
  const texto = String(textoGarantia || '').trim();
  if (g.perpetua) return { estado: 'perpetua', texto, vence: '', dias: null };
  if (!g.hay) return { estado: g.entendido ? 'sin' : 'desconocida', texto, vence: '', dias: null };

  const vence = vencimientoDeGarantia(fechaFactura, textoGarantia);
  if (!vence) return { estado: 'desconocida', texto, vence: '', dias: null };

  const dias = diasEntre(hoy, vence);
  if (dias === null) return { estado: 'desconocida', texto, vence, dias: null };
  // El día del vencimiento todavía cuenta: una garantía de 6 meses comprada el 13 de junio
  // cubre el 13 de diciembre entero.
  if (dias < 0) return { estado: 'vencida', texto, vence, dias };
  return { estado: dias <= DIAS_AVISO ? 'por-vencer' : 'vigente', texto, vence, dias };
}

// Lo que se lee debajo de la fecha. En meses mientras sean varios, porque "le quedan 5 meses"
// se entiende y "le quedan 158 días" hay que dividirlo de cabeza.
export function describirRestante(dias) {
  if (dias === null || dias === undefined) return '';
  if (dias < 0) {
    const d = Math.abs(dias);
    if (d < 45) return `venció hace ${d} ${d === 1 ? 'día' : 'días'}`;
    const meses = Math.round(d / 30);
    return `venció hace ${meses} ${meses === 1 ? 'mes' : 'meses'}`;
  }
  if (dias === 0) return 'vence hoy';
  if (dias < 45) return `le ${dias === 1 ? 'queda' : 'quedan'} ${dias} ${dias === 1 ? 'día' : 'días'}`;
  const meses = Math.floor(dias / 30);
  return `le quedan unos ${meses} meses`;
}

export const ETIQUETAS_ESTADO = {
  vigente: 'En garantía',
  'por-vencer': 'Por vencer',
  vencida: 'Vencida',
  perpetua: 'De por vida',
  sin: 'Sin garantía',
  desconocida: 'No se pudo calcular',
};

// --- Sacar las garantías de las facturas ---
//
// Una garantía no es una cosa guardada aparte: es un renglón de una factura mirado desde otro
// ángulo. Por eso no hay almacén de garantías ni nada que sincronizar; se arma al vuelo con lo
// que ya está en las facturas, y así nunca puede contradecir al papel.
export function garantiasDeFacturas(facturas, hoy) {
  const filas = [];
  for (const f of Array.isArray(facturas) ? facturas : []) {
    for (const [i, l] of (f.lineas || []).entries()) {
      const g = estadoDeGarantia(f.fecha, l.garantia, hoy);
      // Los renglones sin garantía ninguna no son garantías: un cable de red no tiene que
      // aparecer en esta pantalla ocupando sitio.
      if (g.estado === 'sin') continue;
      filas.push({
        clave: `${f.id}:${i}`,
        facturaId: f.id,
        numero: f.numero,
        fecha: f.fecha,
        cliente: f.cliente,
        clienteId: f.clienteId || '',
        clienteTelefono: f.clienteTelefono || '',
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        serie: l.serie || '',
        ...g,
      });
    }
  }
  // Lo que está a punto de vencerse arriba: es lo único de esta pantalla sobre lo que hay que
  // hacer algo. Las vencidas al final, que solo se consultan cuando alguien reclama.
  const orden = { 'por-vencer': 0, vigente: 1, perpetua: 2, desconocida: 3, vencida: 4 };
  return filas.sort((a, b) => (orden[a.estado] - orden[b.estado]) || ((a.dias ?? 1e9) - (b.dias ?? 1e9)));
}
