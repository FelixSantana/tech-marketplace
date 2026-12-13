// La ruta de los clientes. Cuelga de /api/orders?recurso=clientes, por lo mismo que las
// cotizaciones y las facturas: el plan de Vercel permite 12 funciones y están contadas.
//
// Todo esto es del dueño. El reparto de orders-handler comprueba el token antes de llegar aquí.
//
// BORRAR UN CLIENTE NO TOCA SUS PAPELES. Las cotizaciones y las facturas llevan los datos
// copiados dentro, así que siguen diciendo a quién se le vendió aunque el cliente se borre de
// la lista. Eso es lo que se quiere: un documento no puede cambiar porque alguien limpie una
// agenda.

const { kvGet, kvSet } = require('../_lib/kv.cjs');
const { CLIENTES_KEY, MAX_CLIENTES, crearCliente, actualizarCliente } = require('../_lib/clientes.cjs');

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

// Ordenados por nombre, que es como se busca a un cliente en una lista. Los que se acaban de
// crear no tienen por qué estar arriba: no son novedades, son una agenda.
const porNombre = (lista) => [...lista].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));

module.exports = async function clientes(req, res, body) {
  const lista = (await kvGet(CLIENTES_KEY)) || [];

  if (req.method === 'GET') return res.status(200).json({ clientes: porNombre(lista) });

  if (req.method === 'POST') {
    if (lista.length >= MAX_CLIENTES) {
      return res.status(400).json({ error: 'DEMASIADOS', message: `No puedes guardar más de ${MAX_CLIENTES} clientes.` });
    }
    const cliente = crearCliente(body);
    if (!cliente) return res.status(400).json({ error: 'NOMBRE_REQUERIDO', message: 'Escribe al menos el nombre del cliente.' });
    lista.push(cliente);
    await kvSet(CLIENTES_KEY, lista);
    return res.status(201).json({ ok: true, cliente });
  }

  const id = texto(body && body.id, 100);
  if (!id) return res.status(400).json({ error: 'ID_REQUERIDO' });
  const indice = lista.findIndex((c) => c && c.id === id);
  if (indice < 0) return res.status(404).json({ error: 'CLIENTE_NO_ENCONTRADO', message: 'Ese cliente ya no está en la lista.' });

  if (req.method === 'DELETE') {
    lista.splice(indice, 1);
    await kvSet(CLIENTES_KEY, lista);
    return res.status(200).json({ ok: true });
  }

  if (req.method === 'PUT') {
    const cliente = actualizarCliente(lista[indice], body);
    if (!cliente) return res.status(400).json({ error: 'NOMBRE_REQUERIDO', message: 'Escribe al menos el nombre del cliente.' });
    lista[indice] = cliente;
    await kvSet(CLIENTES_KEY, lista);
    return res.status(200).json({ ok: true, cliente });
  }

  return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
};
