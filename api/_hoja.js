/* La hoja de notas del grupo.

   Antes de salir a predicar se analiza juntos un tema biblico de alguna de
   nuestras publicaciones. El administrador pega aqui el articulo y los textos
   que se van a leer, y la hoja se abre en cualquier aparato donde haya
   entrado: se pega en la computadora, se lee en la tableta.

   Se guarda TEXTO, no HTML. Lo que se guarda vuelve a dibujarse en la
   pantalla de todos los que lo abran, y un HTML guardado tal cual seria
   codigo ajeno corriendo en cada aparato. El texto lleva un formato ligero
   (lineas que empiezan con "# " son titulos, "**asi**" es negrita, "- " es
   lista) y la app lo dibuja escapando todo lo demas; ver hojaHTML en
   index.html.

   Lista propia: _sp.js crea una lista solo cuando falta entera, asi que una
   columna nueva sobre una lista viva no se crea y la primera escritura la
   romperia. Y no va en Settings: esa lista se lee entera en cada entrega de
   numeros, y una hoja de 40 000 letras ahi encareceria cada una de esas
   lecturas.

   Con guion bajo al inicio, para que Vercel la trate como modulo y no ruta. */

const crypto = require('crypto');

const HOJA_TAB = {
  name: 'NoteSheet',
  cols: ['id', 'text', 'updatedAt', 'updatedBy', 'updatedName'],
};

/* Un articulo del ministerio con sus textos ronda las 6 000 letras; esto da
   para seis o siete. SharePoint guarda 100 000 por celda y una celda de
   Sheets 50 000, y el tope queda abajo de las dos. */
const MAX_LEN = 40000;

const newId = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');

/* Saltos de linea de Windows a saltos simples, y sin espacio sobrante al
   final de cada linea ni de la hoja. Lo que se compara y lo que se cuenta es
   siempre la misma forma.

   Todo lineal: un recorte con expresion regular anclada al final (\s+$)
   retrocede en O(n²) ante una racha larga de espacios, y una hoja de 40 000
   espacios colgaba la funcion varios segundos. Las rachas interiores de mas
   de dos espacios se acortan: nadie las quiere, y asi tampoco llegan al
   lector de la app. */
const limpiar = text => String(text || '')
  .replace(/\r\n?/g, '\n')
  .replace(/[ \t]{3,}/g, '  ')
  .split('\n').map(l => l.trimEnd()).join('\n')
  .replace(/^\n+/, '').trimEnd();

async function readRows(store) {
  try { return await store.read(HOJA_TAB); }
  catch (e) { return []; }
}

/* La hoja vigente: la de fecha mas reciente, si por algo quedara mas de una. */
const vigente = rows => rows.filter(r => r && r.id)
  .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0] || null;

async function readSheet(store) {
  const r = vigente(await readRows(store));
  return {
    text: r ? String(r.text || '') : '',
    updatedAt: r ? String(r.updatedAt || '') : '',
    updatedName: r ? String(r.updatedName || '') : '',
  };
}

/* Una sola hoja, reemplazada y no agregada: es lo que se va a leer hoy, no un
   archivo.

   `base` es la fecha de la hoja sobre la que se edito. Si en el servidor hay
   otra mas nueva —alguien guardo desde otro aparato mientras tanto— no se
   pisa a ciegas: se contesta conflicto y el cliente pregunta; con `force`
   se reemplaza. Un cliente que no manda base guarda como siempre.

   Devuelve { tooLong }, { conflict, sheet } o { sheet }. */
async function setSheet(store, text, who, name, nowIso, base, force) {
  /* Antes de tocar el texto: limpiar solo acorta, asi que lo que mide mas del
     doble del tope nunca va a caber, y no hay por que recorrerlo. */
  if (String(text || '').length > MAX_LEN * 2) return { tooLong: true };
  const clean = limpiar(text);
  if (clean.length > MAX_LEN) return { tooLong: true };
  const rows = await readRows(store);
  const existing = vigente(rows);
  if (existing && typeof base === 'string' && !force && String(existing.updatedAt || '') !== base) {
    return { conflict: true, sheet: {
      text: String(existing.text || ''), updatedAt: String(existing.updatedAt || ''),
      updatedName: String(existing.updatedName || ''),
    } };
  }
  const rec = {
    id: existing ? existing.id : newId(),
    text: clean,
    updatedAt: nowIso,
    updatedBy: String(who || ''),
    updatedName: String(name || ''),
  };
  if (existing) await store.update(HOJA_TAB, existing._key, rec);
  else await store.create(HOJA_TAB, rec);
  return { sheet: { text: rec.text, updatedAt: rec.updatedAt, updatedName: rec.updatedName } };
}

module.exports = { HOJA_TAB, MAX_LEN, limpiar, readSheet, setSheet };
