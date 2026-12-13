import { useId, useMemo, useState } from 'react';
import { useClientes } from '../../hooks/useClientes';
import { buscarClientes, datosParaDocumento, resumenDeCliente } from '../../lib/clientes';
import ClienteForm from './ClienteForm';

const MAX_SUGERENCIAS = 6;

// Elegir el cliente sin salir del documento.
//
// Lo que se elige se COPIA al papel (datosParaDocumento): nombre, dirección, teléfono y RNC
// quedan escritos dentro de la cotización. El clienteId va también, pero solo para saber de
// dónde salieron; nadie lo relee para pintar el documento. Si mañana el cliente se muda, la
// factura de hoy tiene que seguir diciendo la dirección a la que se entregó.
//
// Y por eso los campos de debajo siguen siendo editables: elegir al cliente te ahorra teclearlo,
// no te ata a él.
export default function SelectorDeCliente({ adminToken, showToast, clienteId, onElegir }) {
  const { clientes, cargando, error, crear } = useClientes(adminToken, showToast);
  const [consulta, setConsulta] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [creando, setCreando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const uid = useId();

  const elegido = clienteId ? clientes.find((c) => c.id === clienteId) : null;
  const sugerencias = useMemo(
    () => (consulta.trim() ? buscarClientes(clientes, consulta).slice(0, MAX_SUGERENCIAS) : clientes.slice(0, MAX_SUGERENCIAS)),
    [clientes, consulta],
  );

  const aplicar = (c) => { onElegir(datosParaDocumento(c)); setConsulta(''); setAbierto(false); };

  const guardarNuevo = async (datos) => {
    setOcupado(true);
    const guardado = await crear(datos);
    setOcupado(false);
    if (guardado && guardado.id) {
      showToast('Cliente guardado');
      setCreando(false);
      aplicar(guardado);
    }
  };

  if (creando) {
    return (
      <div className="selector-cliente selector-cliente-nuevo">
        <h3 className="subsection-title">Nuevo cliente</h3>
        <ClienteForm
          inicial={{ nombre: consulta.trim() }}
          clientes={clientes}
          ocupado={ocupado}
          onGuardar={guardarNuevo}
          onCancelar={() => setCreando(false)}
          textoGuardar="Guardar y usar"
        />
      </div>
    );
  }

  return (
    <div className="selector-cliente">
      <div className="selector-cliente-barra">
        <label className="selector-cliente-buscar" htmlFor={`${uid}-q`}>
          <span>Traer de mis clientes</span>
          <input
            id={`${uid}-q`}
            value={consulta}
            placeholder={cargando ? 'Cargando clientes…' : 'Escribe el nombre, el RNC o el teléfono'}
            onChange={(e) => { setConsulta(e.target.value); setAbierto(true); }}
            onFocus={() => setAbierto(true)}
          />
        </label>
        <button type="button" className="btn-secondary" onClick={() => setCreando(true)}>+ Cliente nuevo</button>
      </div>

      {error && <p className="hint">{error} Puedes escribir los datos a mano aquí abajo.</p>}

      {elegido && !abierto && (
        <p className="selector-cliente-elegido">
          Datos traídos de <strong>{elegido.nombre}</strong>. Puedes corregirlos aquí abajo sin tocar su ficha.
        </p>
      )}

      {abierto && !cargando && (
        sugerencias.length === 0 ? (
          <p className="hint">
            {clientes.length === 0 ? 'Todavía no tienes clientes guardados.' : 'Ninguno coincide.'} Dale a «Cliente nuevo» para guardarlo.
          </p>
        ) : (
          <ul className="selector-cliente-lista">
            {sugerencias.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => aplicar(c)}>
                  <strong>{c.nombre}</strong>
                  {resumenDeCliente(c) && <small>{resumenDeCliente(c)}</small>}
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}
