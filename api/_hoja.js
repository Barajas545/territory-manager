/* Las hojas de notas del grupo.

   Antes de salir a predicar se analiza juntos un tema biblico de alguna de
   nuestras publicaciones. El administrador pega cada tema en una hoja —el
   articulo y los textos que se van a leer— y la abre en cualquier aparato
   donde haya entrado: se pega en la computadora, se lee en la tableta.

   Varias hojas, en una lista: las que faltan por considerar arriba, y cuando
   una se considera se le pone la fecha y pasa al final. Asi la de hoy
   siempre esta a la mano y las pasadas quedan de archivo.

   Se guarda TEXTO, no HTML. Lo que se guarda vuelve a dibujarse en la
   pantalla de todos los que lo abran, y un HTML guardado tal cual seria
   codigo ajeno corriendo en cada aparato. El texto lleva un formato ligero
   (lineas que empiezan con "# " son titulos, "**asi**" es negrita, "- " es
   lista) y la app lo dibuja escapando todo lo demas; ver hojaHTML en
   index.html.

   Lista propia (NoteSheets): _sp.js crea una lista solo cuando falta entera,
   asi que una columna nueva sobre una lista viva no se crea y la primera
   escritura la romperia. Por eso la lista de UNA hoja que hubo antes
   (NoteSheet) no se amplio: se deja como esta y su hoja se copia a la lista
   nueva la primera vez que se lee. Y no va en Settings: esa lista se lee
   entera en cada entrega de numeros.

   Con guion bajo al inicio, para que Vercel la trate como modulo y no ruta. */

const crypto = require('crypto');

const HOJAS_TAB = {
  name: 'NoteSheets',
  cols: ['id', 'title', 'text', 'consideredAt', 'createdAt', 'updatedAt', 'updatedBy', 'updatedName', 'deleted'],
};
/* La lista de la primera version (una sola hoja). Solo se lee, para migrar. */
const LEGACY_TAB = {
  name: 'NoteSheet',
  cols: ['id', 'text', 'updatedAt', 'updatedBy', 'updatedName'],
};

/* Un articulo del ministerio con sus textos ronda las 6 000 letras; esto da
   para seis o siete. SharePoint guarda 100 000 por celda y una celda de
   Sheets 50 000, y el tope queda abajo de las dos. */
const MAX_LEN = 40000;
const MAX_TITLE = 120;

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

const limpiarTitulo = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);

/* Un dia del calendario, no un instante: "2026-12-26". */
/* Una fecha de verdad: AAAA-MM-DD que existe (Date.parse acepta el 30 de
   febrero y lo vuelve 2 de marzo) y que no esta en el futuro —con un dia de
   margen, porque el aparato puede ir un dia por delante del servidor. */
const esFecha = v => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== s) return false;
  return d.getTime() <= Date.now() + 36 * 3600e3;
};

const publica = r => ({
  id: String(r.id || ''), title: String(r.title || ''), text: String(r.text || ''),
  consideredAt: String(r.consideredAt || ''), createdAt: String(r.createdAt || ''),
  updatedAt: String(r.updatedAt || ''), updatedName: String(r.updatedName || ''),
});

/* El orden de la lista, el mismo que usa la app: primero las que faltan por
   considerar (la mas reciente arriba), despues las consideradas, la ultima
   consideracion primero. */
function ordenar(list) {
  const cmp = (a, b) => String(b || '').localeCompare(String(a || ''));
  return list.slice().sort((a, b) => {
    const ca = a.consideredAt ? 1 : 0, cb = b.consideredAt ? 1 : 0;
    if (ca !== cb) return ca - cb;
    if (ca && a.consideredAt !== b.consideredAt) return cmp(a.consideredAt, b.consideredAt);
    return cmp(a.updatedAt, b.updatedAt);
  });
}

/* Un fallo al leer es un fallo: se contesta error y el cliente deja el texto
   en el editor. Tragarselo como "no hay hojas" migraba otra vez la hoja vieja
   y contestaba "ya no existe" a una hoja que si existe. */
const readRows = store => store.read(HOJAS_TAB);
/* Las vivas, una por id: si dos aparatos abrieron la lista vacia a la vez y
   los dos migraron, hay dos renglones con el mismo id y vale el primero. */
const vivas = rows => {
  const seen = {};
  return rows.filter(r => r && r.id && r.deleted !== '1' && !seen[r.id] && (seen[r.id] = true));
};

/* La hoja de la primera version, si la hubo, pasa a ser la primera de la
   lista. Solo cuando la lista nueva no tiene NINGUN renglon (ni borrados):
   si ya hubo algo aqui, la migracion ya ocurrio y borrarla fue a proposito. */
async function migrar(store, rows, nowIso) {
  if (rows.length) return rows;
  let old = [];
  try { old = await store.read(LEGACY_TAB); } catch (e) { old = []; }
  const r = old.filter(x => x && x.id && String(x.text || '').trim())
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
  if (!r) return rows;
  const rec = {
    id: 'm' + String(r.id), title: 'Hoja de notas', text: limpiar(r.text), consideredAt: '',
    createdAt: String(r.updatedAt || nowIso), updatedAt: String(r.updatedAt || nowIso),
    updatedBy: String(r.updatedBy || ''), updatedName: String(r.updatedName || ''), deleted: '',
  };
  await store.create(HOJAS_TAB, rec);
  return [rec];
}

async function readSheets(store, nowIso) {
  const rows = await migrar(store, await readRows(store), nowIso);
  return ordenar(vivas(rows).map(publica));
}

const porId = (rows, id) => vivas(rows).find(r => r.id === String(id || '')) || null;

/* Crear (sin id) o reemplazar (con id) una hoja.

   `base` es la fecha de la hoja sobre la que se edito. Si en el servidor hay
   otra mas nueva —alguien guardo desde otro aparato mientras tanto— no se
   pisa a ciegas: se contesta conflicto y el cliente pregunta; con `force`
   se reemplaza. Un cliente que no manda base guarda como siempre.

   Devuelve { tooLong }, { missing }, { conflict, sheet } o { sheet }. */
async function saveSheet(store, data, who, name, nowIso) {
  const raw = String(data.text || '');
  /* Antes de tocar el texto: limpiar solo acorta, asi que lo que mide mas del
     doble del tope nunca va a caber, y no hay por que recorrerlo. */
  if (raw.length > MAX_LEN * 2) return { tooLong: true };
  const clean = limpiar(raw);
  if (clean.length > MAX_LEN) return { tooLong: true };
  if (!clean && !limpiarTitulo(data.title)) return { empty: true };
  const rows = await readRows(store);
  const existing = data.id ? porId(rows, data.id) : null;
  if (data.id && !existing) return { missing: true };
  if (existing && typeof data.base === 'string' && !data.force &&
      String(existing.updatedAt || '') !== data.base) {
    return { conflict: true, sheet: publica(existing) };
  }
  const rec = {
    id: existing ? existing.id : newId(),
    title: limpiarTitulo(data.title),
    text: clean,
    consideredAt: existing ? String(existing.consideredAt || '') : '',
    createdAt: existing ? String(existing.createdAt || nowIso) : nowIso,
    updatedAt: nowIso,
    updatedBy: String(who || ''),
    updatedName: String(name || ''),
    deleted: '',
  };
  if (existing) await store.update(HOJAS_TAB, existing._key, rec);
  else await store.create(HOJAS_TAB, rec);
  return { sheet: publica(rec) };
}

/* La fecha en que se considero ('' la quita y la hoja vuelve a pendiente).
   No cambia updatedAt: considerar no es editar, y no debe disparar un
   conflicto en quien la tenga abierta. */
async function setConsidered(store, id, date) {
  const rows = await readRows(store);
  const existing = porId(rows, id);
  if (!existing) return { missing: true };
  const rec = Object.assign({}, existing, { consideredAt: date ? String(date) : '' });
  delete rec._key;
  await store.update(HOJAS_TAB, existing._key, rec);
  return { sheet: publica(rec) };
}

/* Borrar es marcar: el renglon se queda, por si hay que recuperarlo a mano. */
async function deleteSheet(store, id, nowIso) {
  const rows = await readRows(store);
  const existing = porId(rows, id);
  if (!existing) return { missing: true };
  const rec = Object.assign({}, existing, { deleted: '1', updatedAt: nowIso });
  delete rec._key;
  await store.update(HOJAS_TAB, existing._key, rec);
  return { ok: true };
}

module.exports = {
  HOJAS_TAB, LEGACY_TAB, MAX_LEN, MAX_TITLE, limpiar, limpiarTitulo, esFecha, ordenar,
  readSheets, saveSheet, setConsidered, deleteSheet,
};
