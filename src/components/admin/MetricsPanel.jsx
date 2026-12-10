import { Fragment, useCallback, useEffect, useState } from 'react';
import { IconoGrafico } from '../Iconos';
import { mensajeDeFallo } from '../../lib/errorApi';
import { calendario, diaYMes } from '../../lib/serieDias';

const PERIODOS = [7, 30, 90];

// El lienzo del grafico. Son unidades internas del SVG, no pixeles: el ancho se estira al del
// panel y la altura la fija el CSS, asi que estos numeros solo deciden la proporcion con la que
// se calculan los puntos.
const ANCHO = 700;
const ALTO = 92;

// Grafico de area de las visitas por dia.
//
// El area y la linea van en SVG estirado (preserveAspectRatio="none"), que es lo que permite que
// ocupe el ancho que haya sin recalcular nada en JS. Pero ese estirado deforma los circulos: a
// 390px de ancho un punto redondo sale ovalado. Por eso los puntos y las fechas NO van dentro
// del SVG, van encima en HTML colocados por porcentaje, que no se deforma nunca.
function GraficoVisitas({ dias }) {
  const n = dias.length;
  const tope = Math.max(1, ...dias.map((d) => d.visita));
  const equis = (i) => (n === 1 ? 0.5 : i / (n - 1));
  const ye = (v) => 1 - v / tope;
  const puntos = dias.map((d, i) => `${equis(i) * ANCHO},${ye(d.visita) * ALTO}`).join(' ');

  // Con 90 dias no caben 90 fechas. Se marca una de cada `paso`, siempre la ultima, y se tira la
  // penultima marca si va a chocar con ella.
  const paso = Math.max(1, Math.ceil(n / 7));
  const conFecha = (i) => i === n - 1 || (i % paso === 0 && n - 1 - i >= paso * 0.6);
  const texto = (d) => (n <= 10 ? d.letra : diaYMes(d.fecha));

  return (
    <>
      <div className="serie-area">
        <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="serieRelleno" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity=".3" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1="0" y1="0" x2={ANCHO} y2="0" className="serie-techo" />
          <polygon points={`0,${ALTO} ${puntos} ${ANCHO},${ALTO}`} fill="url(#serieRelleno)" />
          <polyline points={puntos} className="serie-linea" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* Con 90 dias, 90 puntos son una fila de bolitas pegadas que tapa la linea. Pasado el
            mes se dejan solo los dias que trajeron algun pedido, que son los que vale la pena
            senalar. */}
        <div className="serie-puntos">
          {dias.map((d, i) => ((n <= 31 || d.pedido > 0) ? (
            <i
              key={d.fecha}
              className={`serie-punto ${d.pedido > 0 ? 'con-pedido' : ''}`}
              style={{ left: `${equis(i) * 100}%`, top: `${ye(d.visita) * 100}%` }}
            />
          ) : null))}
        </div>
        <div className="serie-tapiz">
          {dias.map((d) => (
            <span key={d.fecha} title={`${d.fecha}: ${d.visita} visitas, ${d.pedido} pedidos`} />
          ))}
        </div>
      </div>
      {/* Las fechas van centradas bajo su punto, menos las de los extremos: centrada sobre el
          punto 0 la mitad de "11/11" se sale del panel y se ve cortada. Esas dos se pegan al
          borde, que es como se rotulan los ejes de toda la vida. */}
      <div className="serie-fechas">
        {dias.map((d, i) => (conFecha(i)
          ? (
            <span
              key={d.fecha}
              className={i === 0 ? 'al-principio' : (i === n - 1 ? 'al-final' : '')}
              style={i === 0 || i === n - 1 ? undefined : { left: `${equis(i) * 100}%` }}
            >{texto(d)}</span>
          )
          : null))}
      </div>
    </>
  );
}

// Embudo de venta con contadores propios. Sin servicios de terceros: los numeros salen de la
// misma base de la tienda.
export default function MetricsPanel({ adminToken, showToast }) {
  // `periodo` son los dias que se le piden al API (7/30/90). Ojo con el nombre: mas abajo `dias`
  // es otra cosa, la lista de dias del grafico.
  const [periodo, setPeriodo] = useState(30);
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');

  // No toca el estado antes del await, para que llamarla desde un efecto no encadene renders.
  // El indicador de carga lo encienden los botones de periodo y el de reintentar. OJO: por eso
  // el boton del periodo que ya esta puesto tiene que salir sin hacer nada. Si enciende la carga
  // sin cambiar `periodo`, `cargar` no cambia de identidad, el efecto no vuelve a correr y el
  // panel se queda en "Cargando metricas..." hasta que se cambie de pestanna.
  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/evento?dias=${periodo}`, { headers: { Authorization: `Bearer ${adminToken}` } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudieron cargar las métricas.'));
      // Comprobar la FORMA, no solo el código. Un 200 con un cuerpo distinto al esperado hacía
      // que este panel leyera `datos.totales.visita` sobre un undefined y reventara al pintar;
      // sin barrera eso borraba el panel entero, pestañas incluidas. Es barato comprobarlo aquí
      // y así el fallo se cuenta en vez de explotar.
      if (!data || typeof data.totales !== 'object' || data.totales === null || !Array.isArray(data.serie)) {
        throw new Error('Las métricas llegaron en un formato que no reconozco.');
      }
      setError(''); setDatos(data);
    } catch (e) { setError(e.message); showToast(e.message); }
    finally { setCargando(false); }
  }, [periodo, adminToken, showToast]);

  const reintentar = useCallback(() => { setCargando(true); cargar(); }, [cargar]);
  // Igual que en OrdersPanel: cargar datos al montar, sin tocar el estado antes del await.
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { cargar(); }, [cargar]);

  // Cada paso se compara contra las visitas, no contra el paso anterior: un visitante abre
  // varios productos, y desde la tarjeta se puede llegar al checkout sin abrir el detalle.
  const relativo = (valor, base) => (base > 0 ? Math.round((valor / base) * 1000) / 10 : 0);
  const t = datos ? datos.totales : null;
  const pasos = datos ? [
    { nombre: 'Visitas a la tienda', valor: t.visita, nota: 'base del embudo' },
    { nombre: 'Abrieron un producto', valor: t.producto, nota: t.visita ? `×${(t.producto / t.visita).toFixed(1)} por visita` : null },
    { nombre: 'Llegaron al checkout', valor: t.checkout, nota: `${relativo(t.checkout, t.visita)}% de las visitas` },
    { nombre: 'Pedidos registrados', valor: t.pedido, nota: `${relativo(t.pedido, t.visita)}% de las visitas` },
    { nombre: 'Enviados por WhatsApp', valor: t.whatsapp, nota: `${relativo(t.whatsapp, t.pedido)}% de los pedidos` },
  ] : [];
  const tope = Math.max(1, ...pasos.map((p) => p.valor));
  const dias = datos ? calendario(datos.serie) : [];

  return (
    <div className="metrics-panel">
      <div className="panel-head">
        <div><span className="section-kicker">MÉTRICAS</span><h2>Embudo de venta</h2><p className="admin-subtitle">De dónde salen tus pedidos y dónde se pierden las visitas.</p></div>
        <div className="metrics-periodos" role="group" aria-label="Periodo">
          {PERIODOS.map((d, i) => (
            <button key={d} type="button" className={`metrics-periodo ${periodo === d ? 'active' : ''}`} aria-pressed={periodo === d} aria-label={`${d} días`} onClick={() => { if (periodo === d) return; setCargando(true); setPeriodo(d); }}>{i === 0 ? `${d} días` : d}</button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="orders-error"><div className="error-icon">!</div><h3>Métricas no disponibles</h3><p>{error}</p><button className="btn-secondary" onClick={reintentar}>Reintentar</button></div>
      ) : cargando ? (
        <div className="empty-state" style={{ padding: 30 }}><p>Cargando métricas…</p></div>
      ) : datos.totales.visita === 0 && datos.totales.pedido === 0 ? (
        <div className="empty-state" style={{ padding: 30 }}><div className="glyph"><IconoGrafico size={34} /></div><h3>Todavía no hay datos</h3><p>Los contadores empiezan desde que se publicó esta versión. Vuelve en unos días.</p></div>
      ) : (
        <>
          {/* Una ficha por paso. La cifra manda; la barra es el hilo de abajo. Un paso en cero se
              apaga entero y su hilo se queda a cero: antes se le forzaba un 2% de ancho y salia
              dibujado como una pastilla de color, que parecia un fallo de pintado. */}
          <div className="funnel">
            {pasos.map((p, i) => (
              <Fragment key={p.nombre}>
                {i > 0 && <div className="funnel-flecha" aria-hidden="true">›</div>}
                <div className={`funnel-tile ${p.valor === 0 ? 'vacio' : ''}`}>
                  <span className="funnel-et">{p.nombre}</span>
                  <strong className="funnel-cifra mono">{p.valor.toLocaleString('es-DO')}</strong>
                  {p.nota && <span className="funnel-pie">{p.nota}</span>}
                  <span className="funnel-riel"><i style={{ width: `${(p.valor / tope) * 100}%` }} /></span>
                </div>
              </Fragment>
            ))}
          </div>

          <div className="metrics-resumen">
            <div><strong className="mono">{datos.conversion.visitaAPedido}%</strong><span>de visita a pedido</span></div>
            <div><strong className="mono">{datos.totales.pedido.toLocaleString('es-DO')}</strong><span>pedidos en {periodo} días</span></div>
            <div><strong className="mono">{Math.max(0, datos.totales.pedido - datos.totales.whatsapp).toLocaleString('es-DO')}</strong><span>se quedaron sin enviar</span></div>
          </div>

          {dias.length > 1 && (
            <>
              <div className="metrics-serie-cab">
                <h3 className="subsection-title">Visitas por día</h3>
                <small>máx. {Math.max(...dias.map((d) => d.visita)).toLocaleString('es-DO')}</small>
              </div>
              <GraficoVisitas dias={dias} />
              <p className="hint">Los puntos verdes son los días en que entró algún pedido. Pasa el ratón por encima para ver el día.</p>
            </>
          )}

          <h3 className="subsection-title">Productos más mirados</h3>
          {datos.productos.length === 0 ? (
            <div className="empty-state" style={{ padding: 16 }}><p>Nadie ha abierto un producto todavía.</p></div>
          ) : (
            <div className="vistas-lista">
              {datos.productos.slice(0, 10).map((p) => (
                <div className="vistas-row" key={p.id}>
                  <span>{p.nombre}</span>
                  <div className="vistas-barra"><div style={{ width: `${Math.max(3, (p.vistas / datos.productos[0].vistas) * 100)}%` }} /></div>
                  <strong className="mono">{p.vistas}</strong>
                </div>
              ))}
            </div>
          )}
          <p className="hint">Las vistas por producto son acumuladas, no del periodo elegido.</p>
        </>
      )}
    </div>
  );
}
