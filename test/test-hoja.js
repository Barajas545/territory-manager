/* Las hojas de notas: el tema bíblico que se analiza antes de salir.

   Lo que más se prueba es lo que más puede salir mal:
     - que lo guardado sea TEXTO y que al dibujarlo nada de lo pegado llegue a
       la pantalla como HTML (la hoja se abre en el aparato de todos), y que
       lo que sale del editor vuelva al mismo texto (ida y vuelta);
     - que las reglas del servidor sean las dichas: las lee quien tiene
       cuenta, las escribe solo un administrador, el invitado no las ve, y
       dos aparatos no se pisan;
     - que el orden de la lista sea el prometido: pendientes arriba, y al
       ponerle fecha una hoja baja al final;
     - que el formato ligero reconozca lo que de verdad se pega: el artículo
       del ministerio con sus números de párrafo, y los textos bíblicos con
       sus números de versículo, con los ejemplos reales que dio el
       administrador.

   Las funciones se sacan del propio index.html, para que la prueba no pueda
   quedar verificando una versión vieja de la verdad. */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const p = f => path.join(ROOT, 'api', f);

let fails = 0, checks = 0;
const check = (label, cond, extra) => {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${!cond && extra !== undefined ? '  → ' + extra : ''}`);
  if (!cond) fails++;
};

/* ══ 1 · El servidor, con un almacén en memoria ══════════════════════════ */
const DB = {};
let seq = 1;
const clone = o => JSON.parse(JSON.stringify(o));
let fakeStoreRead = async spec => (DB[spec.name] || []).map(clone);
function fakeStore() {
  return {
    backend: 'memory',
    async read(spec) { return fakeStoreRead(spec); },
    async readFresh(spec) { return fakeStoreRead(spec); },
    async create(spec, obj) {
      DB[spec.name] = DB[spec.name] || [];
      const rec = clone(obj); rec._key = 'k' + (seq++);
      DB[spec.name].push(rec);
    },
    async createMany(spec, objs) { for (const o of objs) await this.create(spec, o); },
    async update(spec, key, obj) {
      const rows = DB[spec.name] || [];
      const i = rows.findIndex(r => r._key === key);
      if (i !== -1) { const rec = clone(obj); rec._key = key; rows[i] = rec; }
    },
    async updateMany(spec, entries) { for (const e of entries) await this.update(spec, e.key, e.obj); },
    async remove(spec, keys) { DB[spec.name] = (DB[spec.name] || []).filter(r => keys.indexOf(r._key) === -1); },
  };
}
const storePath = require.resolve(p('_store.js'));
require.cache[storePath] = { id: storePath, filename: storePath, loaded: true,
  exports: { makeStore: fakeStore, colLetter: () => 'A' } };
process.env.AUTH_SECRET = 'local-hoja-test-secret';
const { sign } = require(p('_auth.js'));
const team = require(p('team.js'));
const HJ = require(p('_hoja.js'));

function call(handler, { token = '', body = null } = {}) {
  return new Promise(resolve => {
    const req = { method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body, on() {} };
    const res = { _status: 200, setHeader() {}, status(s) { this._status = s; return this; },
      json(o) { resolve({ status: this._status, body: o }); return this; },
      end() { resolve({ status: this._status, body: null }); return this; } };
    handler(req, res);
  });
}
const T = (token, action, payload) => call(team, { body: Object.assign({ action }, payload || {}), token });

const now = Date.now();
const tonight = (() => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); })();
DB.Users = [
  { id: 'admin1', name: 'Ada Admin', role: 'admin', active: '1', _key: 'u1' },
  { id: 'pub1', name: 'Pablo Publicador', role: 'user', active: '1', _key: 'u2' },
  { id: 'off1', name: 'Otto Off', role: 'user', active: '0', _key: 'u3' },
];
DB.Assignments = [
  { id: 'p-guest', territory: 'T-1', ownerId: 'pub1', assigneeId: '', guestName: 'Gus', guestCode: 'GUEST1',
    houseIds: 'h3', createdAt: '', expiresAt: String(tonight), active: '1', _key: 'a3' },
];
DB.Houses = [{ id: 'h3', HouseAddress: '3 A St', HouseTerritoryNumber: 'T-1', HouseUpdatedAt: '', _key: 'x3' }];
const tok = uid => sign({ uid, exp: now + 3600e3 });
const ADMIN = tok('admin1'), PUB = tok('pub1'), OFF = tok('off1'), GUEST = sign({ g: 'p-guest', exp: now + 3600e3 });
const tic = () => new Promise(res => setTimeout(res, 5));   // que las fechas no coincidan al milisegundo

/* ══ 2 · Las funciones de la app ═════════════════════════════════════════ */
const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const bloque = (desde, en) => {
  const s = en || src;
  const i = s.indexOf(desde);
  if (i === -1) throw new Error('no se encontró: ' + desde);
  let nivel = 0;
  for (let k = s.indexOf('{', i); k < s.length; k++) {
    if (s[k] === '{') nivel++;
    else if (s[k] === '}' && --nivel === 0) return s.slice(i, k + 1);
  }
  throw new Error('quedó sin cerrar: ' + desde);
};
const take = name => bloque('function ' + name + '(');
const linea = desde => { const i = src.indexOf(desde); if (i === -1) throw new Error('no se encontró: ' + desde); return src.slice(i, src.indexOf('\n', i)); };

/* Un árbol de nodos mínimo, para probar la conversión sin navegador. Solo lo
   que la prueba necesita: etiquetas, texto, <br>, entidades, y nada de
   atributos. */
const desent = t => t.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function arbol(html) {
  const root = { nodeType: 11, nodeName: '#fragment', childNodes: [] };
  const pila = [root];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>|[^<]+/g;
  let m;
  while ((m = re.exec(html))) {
    const top = pila[pila.length - 1];
    if (m[0][0] !== '<') { top.childNodes.push({ nodeType: 3, nodeName: '#text', nodeValue: desent(m[0]) }); continue; }
    const name = m[1].toUpperCase();
    if (m[0][1] === '/') { if (pila.length > 1) pila.pop(); continue; }
    const el = { nodeType: 1, nodeName: name, childNodes: [] };
    top.childNodes.push(el);
    if (name !== 'BR' && name !== 'IMG' && !/\/>$/.test(m[0])) pila.push(el);
  }
  return root;
}

const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  take('esc'), linea('var HOJA_LIBROS='), linea('var HOJA_VERS='), linea('var HOJA_REF='), linea('var HOJA_REF_SOLA='),
  take('hojaInline'), take('hojaVersiculos'), take('hojaHTML'), take('ordenarHoja'), take('nodoAHoja'),
  take('hojaPegado'), take('hojasOrden'), take('hojaTitulo'),
].join('\n'), ctx);
ctx.htmlAHoja = html => ctx.nodoAHoja(arbol(html));
const { hojaHTML, ordenarHoja, hojaVersiculos, nodoAHoja, hojaPegado, hojasOrden, hojaTitulo } = ctx;
const vuelta = markup => nodoAHoja(arbol(hojaHTML(markup)));

(async () => {
  /* ══ reglas ══ */
  let r = await T(GUEST, 'listSheets');
  check('el invitado no ve las hojas (401: no tiene cuenta)', r.status === 401, r.status);
  r = await T('', 'listSheets');
  check('sin sesión no hay hojas', r.status === 401, r.status);
  r = await T(OFF, 'listSheets');
  check('una cuenta desactivada tampoco', r.status === 403, r.status);
  r = await T(PUB, 'listSheets');
  check('quien tiene cuenta las lee, vacías al principio', r.status === 200 && Array.isArray(r.body.sheets) && r.body.sheets.length === 0, JSON.stringify(r.body));
  r = await T(PUB, 'saveSheet', { text: 'hola' });
  check('un publicador no escribe', r.status === 403, r.status);
  check('...y no quedó nada guardado', !(DB.NoteSheets || []).length);
  r = await T(ADMIN, 'saveSheet', {});
  check('sin texto es un error, no una hoja vacía', r.status === 400, r.status);
  r = await T(ADMIN, 'saveSheet', { text: 5 });
  check('un texto que no es texto se rechaza', r.status === 400, r.status);
  r = await T(ADMIN, 'saveSheet', { text: '   \n  ' });
  check('solo blancos tampoco crea una hoja', r.status === 400 && !(DB.NoteSheets || []).length, r.status);
  r = await T(ADMIN, 'saveSheet', { title: '"><img src=x onerror=1>', text: '   ' });
  check('un título solo (sin cuerpo) sí vale, y vuelve tal cual: el servidor no sanea, el aparato escapa', r.status === 200 && r.body.sheet.title === '"><img src=x onerror=1>' && r.body.sheet.text === '', JSON.stringify(r.body));
  await T(ADMIN, 'deleteSheet', { id: r.body.sheet.id });
  DB.NoteSheets = [];
  r = await T(ADMIN, 'saveSheet', { title: '  Tema   uno ', text: '\n\n# Tema  \r\n\r\nPárrafo uno.   \r\n' });
  check('el administrador crea una hoja', r.status === 200 && r.body.ok && r.body.sheet.id, JSON.stringify(r.body));
  const h1 = r.body.sheet;
  check('...normalizada: sin \\r, sin espacios al final de renglón ni de hoja', h1.text === '# Tema\n\nPárrafo uno.', JSON.stringify(h1.text));
  check('...con el título limpio', h1.title === 'Tema uno', JSON.stringify(h1.title));
  check('...pendiente, con quién y cuándo (fecha ISO de verdad)', h1.consideredAt === '' && h1.updatedName === 'Ada Admin' && new Date(h1.updatedAt).toISOString() === h1.updatedAt && h1.createdAt === h1.updatedAt);
  check('la lista se llama NoteSheets y es propia (la vieja NoteSheet no se amplió)', HJ.HOJAS_TAB.name === 'NoteSheets' && HJ.LEGACY_TAB.name === 'NoteSheet' && HJ.LEGACY_TAB.cols.length === 5 && DB.NoteSheets.length === 1);
  r = await T(PUB, 'listSheets');
  check('el publicador la lee, con el nombre de quien la guardó', r.body.sheets.length === 1 && r.body.sheets[0].text === '# Tema\n\nPárrafo uno.' && r.body.sheets[0].updatedName === 'Ada Admin');
  check('...y nada más: ni llaves ni quién por id', Object.keys(r.body.sheets[0]).sort().join() === 'consideredAt,createdAt,id,text,title,updatedAt,updatedName', Object.keys(r.body.sheets[0]).join());
  await tic();
  r = await T(ADMIN, 'saveSheet', { id: h1.id, title: 'Tema uno', text: 'Otro texto', base: h1.updatedAt });
  check('guardar con id reemplaza la misma hoja', r.status === 200 && DB.NoteSheets.length === 1 && DB.NoteSheets[0].text === 'Otro texto', r.status);
  check('...y conserva createdAt', r.body.sheet.createdAt === h1.createdAt && r.body.sheet.updatedAt > h1.updatedAt);
  const h1b = r.body.sheet;
  r = await T(ADMIN, 'saveSheet', { id: 'no-existe', text: 'x' });
  check('un id que no existe es 404, no una hoja nueva', r.status === 404 && DB.NoteSheets.length === 1, r.status);
  r = await T(ADMIN, 'saveSheet', { text: 'x'.repeat(HJ.MAX_LEN + 1) });
  check('una hoja más larga que el tope se rechaza con 413', r.status === 413 && DB.NoteSheets.length === 1, r.status);
  await tic();
  r = await T(ADMIN, 'saveSheet', { text: 'x'.repeat(HJ.MAX_LEN) });
  check('justo el tope cabe', r.status === 200, r.status);
  const grande = r.body.sheet;
  check('el tope cabe en una celda de Sheets (50k) y de SharePoint (100k)', HJ.MAX_LEN <= 45000 && HJ.MAX_LEN >= 20000, HJ.MAX_LEN);
  check('el cliente usa el mismo tope', linea('var HOJAS_KEY=').indexOf('HOJA_MAX=' + HJ.MAX_LEN + ';') !== -1);
  await tic();
  r = await T(ADMIN, 'saveSheet', { title: 'x'.repeat(500), text: 'a' });
  check('el título se recorta', r.body.sheet.title.length === HJ.MAX_TITLE);
  const h3 = r.body.sheet;

  /* ══ dos aparatos ══ */
  await tic();
  r = await T(ADMIN, 'saveSheet', { id: h1.id, text: 'v3 de la tableta', base: h1.updatedAt });
  check('guardar sobre una base vieja es un conflicto 409, no un pisotón', r.status === 409 && r.body.conflict === true, r.status);
  check('...que trae la hoja vigente para enseñarla', r.body.sheet && r.body.sheet.text === 'Otro texto');
  check('...y no cambió nada', DB.NoteSheets.find(x => x.id === h1.id).text === 'Otro texto');
  r = await T(ADMIN, 'saveSheet', { id: h1.id, text: 'v3 de la tableta', base: h1.updatedAt, force: true });
  check('con force se reemplaza', r.status === 200 && DB.NoteSheets.find(x => x.id === h1.id).text === 'v3 de la tableta', r.status);
  r = await T(ADMIN, 'saveSheet', { id: h1.id, text: 'v4', base: '' });
  check('base vacía con hoja existente también es conflicto', r.status === 409, r.status);
  r = await T(ADMIN, 'saveSheet', { id: h1.id, text: 'v4 sin base' });
  check('sin base (cliente viejo) se guarda como siempre', r.status === 200 && DB.NoteSheets.find(x => x.id === h1.id).text === 'v4 sin base', r.status);
  check('el cliente manda id, base y force, con la hoja capturada antes de la llamada', /var cur=hojaCur;/.test(take('hojaGuardar')) && /team\("saveSheet",\{id:cur\.id,title:title,text:text,base:hojaBase,force:!!force\}\)/.test(take('hojaGuardar')));
  check('...la base se fija al entrar a editar, o viene del borrador', /hojaBase=draft&&typeof draft\.base==="string"\?draft\.base:hojaCur\.updatedAt;/.test(take('hojaModo')));
  check('...y ante 409 pregunta y reintenta con force', /e\.status===409\)\{\s*if\(confirm\("Alguien guardó otra versión[^"]*"\)\)hojaGuardar\(true\);\s*return;/.test(take('hojaGuardar')));
  check('...ante 404 lo escrito se queda y se guardará como nueva, sin botón Borrar ni hoja fantasma', /e\.status===404\)\{\s*hojaCur\.id="";hojaBase="";\s*hojas=hojas\.filter\(function\(h\)\{return h\.id!==cur\.id;\}\);hojasRemember\(hojas\);\s*var bb=\$\("#hjBorrar"\);if\(bb\)bb\.parentNode\.removeChild\(bb\);/.test(take('hojaGuardar')));
  check('...el botón Guardar llama sin force (no con el evento)', /addEventListener\("click",function\(\)\{hojaGuardar\(false\);\}\)/.test(take('hojaModo')));
  check('el aviso de versión más nueva se queda mientras se edita', /hojaNota="hay una versión más nueva guardada";hojaSub\(\);/.test(take('hojaRefrescar')) && /\+\(hojaNota\?" · "\+hojaNota:""\)/.test(take('hojaSub')) && /hojaNota="";/.test(take('hojaModo')));

  /* ══ considerar: la fecha, y el orden ══ */
  r = await T(PUB, 'setSheetConsidered', { id: h1.id, date: '2026-12-20' });
  check('un publicador no marca consideradas', r.status === 403, r.status);
  r = await T(ADMIN, 'setSheetConsidered', { id: h1.id, date: '20/12/2026' });
  check('una fecha que no es AAAA-MM-DD se rechaza', r.status === 400, r.status);
  r = await T(ADMIN, 'setSheetConsidered', { id: h1.id, date: '2026-13-45' });
  check('...y una imposible también', r.status === 400, r.status);
  r = await T(ADMIN, 'setSheetConsidered', { id: h1.id, date: '2026-02-30' });
  check('...y el 30 de febrero (Date.parse lo volvía 2 de marzo)', r.status === 400, r.status);
  const manana = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10);
  r = await T(ADMIN, 'setSheetConsidered', { id: h1.id, date: manana });
  check('...y una fecha de pasado mañana', r.status === 400, r.status);
  check('la de hoy sí (con margen de un día por la zona horaria)', HJ.esFecha(new Date().toISOString().slice(0, 10)) && HJ.esFecha(new Date(Date.now() + 86400e3).toISOString().slice(0, 10)) && HJ.esFecha('2024-02-29') && !HJ.esFecha('2023-02-29') && !HJ.esFecha('2028-02-29'));
  r = await T(ADMIN, 'setSheetConsidered', { id: 'nada', date: '2026-12-20' });
  check('una hoja que no existe es 404', r.status === 404, r.status);
  const antesU = DB.NoteSheets.find(x => x.id === h1.id).updatedAt;
  r = await T(ADMIN, 'setSheetConsidered', { id: h1.id, date: '2026-12-20' });
  check('el administrador pone la fecha', r.status === 200 && r.body.sheet.consideredAt === '2026-12-20', JSON.stringify(r.body));
  check('...sin tocar updatedAt: considerar no es editar ni dispara conflicto', DB.NoteSheets.find(x => x.id === h1.id).updatedAt === antesU);
  r = await T(PUB, 'listSheets');
  let ids = r.body.sheets.map(x => x.id);
  check('la considerada baja al final; las pendientes, la más reciente arriba', ids.join() === [h3.id, grande.id, h1.id].join(), ids.join() + ' vs ' + [h3.id, grande.id, h1.id].join());
  r = await T(ADMIN, 'setSheetConsidered', { id: grande.id, date: '2026-12-26' });
  r = await T(PUB, 'listSheets');
  ids = r.body.sheets.map(x => x.id);
  check('entre consideradas, la última consideración primero', ids.join() === [h3.id, grande.id, h1.id].join(), ids.join());
  r = await T(ADMIN, 'setSheetConsidered', { id: grande.id, date: '' });
  check('sin fecha vuelve a pendiente', r.status === 200 && r.body.sheet.consideredAt === '');
  r = await T(PUB, 'listSheets');
  check('...y vuelve arriba', r.body.sheets[0].id === h3.id && r.body.sheets[1].id === grande.id && r.body.sheets[2].id === h1.id, r.body.sheets.map(x => x.id).join());
  check('el cliente ordena igual que el servidor', JSON.stringify(hojasOrden([
    { id: 'c', consideredAt: '2026-12-20', updatedAt: '2026-12-26T10:00:00Z' },
    { id: 'a', consideredAt: '', updatedAt: '2026-12-01T10:00:00Z' },
    { id: 'd', consideredAt: '2026-12-25', updatedAt: '2026-12-02T10:00:00Z' },
    { id: 'b', consideredAt: '', updatedAt: '2026-12-10T10:00:00Z' },
  ]).map(x => x.id)) === '["b","a","d","c"]');

  /* ══ borrar ══ */
  r = await T(PUB, 'deleteSheet', { id: h3.id });
  check('un publicador no borra', r.status === 403, r.status);
  r = await T(ADMIN, 'deleteSheet', { id: 'nada' });
  check('borrar lo que no existe es 404', r.status === 404, r.status);
  r = await T(ADMIN, 'deleteSheet', { id: h3.id });
  check('el administrador borra', r.status === 200, r.status);
  check('...marcando, no quitando el renglón', DB.NoteSheets.length === 3 && DB.NoteSheets.find(x => x.id === h3.id).deleted === '1');
  r = await T(PUB, 'listSheets');
  check('...y ya no sale en la lista', r.body.sheets.length === 2 && !r.body.sheets.some(x => x.id === h3.id));
  r = await T(ADMIN, 'saveSheet', { id: h3.id, text: 'revivir' });
  check('...ni se puede escribir sobre ella', r.status === 404, r.status);

  /* ══ la hoja de la primera versión pasa a la lista ══ */
  DB.NoteSheets = [];
  DB.NoteSheet = [{ id: 'viejo', text: '# De antes\n\nTexto', updatedAt: '2026-12-26T20:00:00.000Z', updatedBy: 'admin1', updatedName: 'Ada Admin', _key: 'L1' }];
  r = await T(PUB, 'listSheets');
  check('con la lista nueva vacía, la hoja vieja aparece como primera hoja', r.body.sheets.length === 1 && r.body.sheets[0].text === '# De antes\n\nTexto' && r.body.sheets[0].title === 'Hoja de notas' && r.body.sheets[0].updatedAt === '2026-12-26T20:00:00.000Z', JSON.stringify(r.body.sheets));
  check('...copiada a NoteSheets', DB.NoteSheets.length === 1);
  const mig = r.body.sheets[0].id;
  r = await T(ADMIN, 'deleteSheet', { id: mig });
  r = await T(PUB, 'listSheets');
  check('borrada la migrada, no vuelve a aparecer (la lista ya tuvo renglones)', r.body.sheets.length === 0 && DB.NoteSheets.length === 1);
  DB.NoteSheets = []; DB.NoteSheet = [{ id: 'v', text: '   ', updatedAt: '2026-01-01T00:00:00Z', _key: 'L2' }];
  r = await T(PUB, 'listSheets');
  check('una hoja vieja vacía no se migra', r.body.sheets.length === 0 && DB.NoteSheets.length === 0);
  /* Dos aparatos abren la lista vacía a la vez: cada petición migra, pero se ve una sola hoja. */
  DB.NoteSheets = []; DB.NoteSheet = [{ id: 'v2', text: 'Tema viejo', updatedAt: '2026-06-01T00:00:00.000Z', updatedName: 'Ada Admin', _key: 'L3' }];
  const dos = await Promise.all([T(PUB, 'listSheets'), T(PUB, 'listSheets')]);
  r = await T(PUB, 'listSheets');
  check('dos migraciones a la vez dejan dos renglones pero una sola hoja, con id fijo', dos[0].body.sheets.length === 1 && dos[1].body.sheets.length === 1 && r.body.sheets.length === 1 && r.body.sheets[0].id === 'mv2' && DB.NoteSheets.length === 2, JSON.stringify(r.body.sheets.map(x => x.id)) + ' filas ' + DB.NoteSheets.length);
  r = await T(ADMIN, 'saveSheet', { id: 'mv2', text: 'Tema viejo, editado' });
  r = await T(PUB, 'listSheets');
  check('...y editarla actúa sobre la que se ve', r.body.sheets.length === 1 && r.body.sheets[0].text === 'Tema viejo, editado', JSON.stringify(r.body.sheets));
  /* El almacén falla al leer: es un error, no "no hay hojas". */
  DB.NoteSheets = [{ id: 'viva', title: 'V', text: 'x', consideredAt: '', createdAt: '2026-06-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z', updatedBy: 'admin1', updatedName: 'Ada', deleted: '', _key: 'K9' }];
  let romper = true;
  const storeRead = fakeStoreRead;
  fakeStoreRead = async spec => { if (romper && spec.name === 'NoteSheets') { const e = new Error('throttled'); e.status = 429; throw e; } return storeRead(spec); };
  r = await T(PUB, 'listSheets');
  check('una lectura fallida de NoteSheets contesta error (429), no una lista vacía', r.status === 429, r.status + ' ' + JSON.stringify(r.body));
  check('...y no migró nada', DB.NoteSheets.length === 1);
  r = await T(ADMIN, 'saveSheet', { id: 'viva', text: 'y', base: '2026-06-01T00:00:00.000Z' });
  check('...guardar con la lectura fallida no es 404 "ya no existe"', r.status === 429 && DB.NoteSheets[0].text === 'x', r.status);
  r = await T(ADMIN, 'deleteSheet', { id: 'viva' });
  check('...ni borrar', r.status !== 404 && DB.NoteSheets[0].deleted === '');
  romper = false; fakeStoreRead = storeRead;
  r = await T(PUB, 'listSheets');
  check('...y al volver el almacén, la hoja sigue ahí', r.status === 200 && r.body.sheets.length === 1 && r.body.sheets[0].id === 'viva');

  /* ══ textos hostiles al reloj ══ */
  let t0 = Date.now();
  r = await T(ADMIN, 'saveSheet', { text: ' '.repeat(HJ.MAX_LEN * 2 + 1) });
  check('un cuerpo de más del doble del tope se rechaza sin recorrerlo', r.status === 413 && Date.now() - t0 < 300, (Date.now() - t0) + ' ms, ' + r.status);
  t0 = Date.now();
  const lim = HJ.limpiar(' '.repeat(200000) + 'x');
  check('limpiar es lineal: 200 000 espacios en nada', Date.now() - t0 < 300 && lim === '  x', (Date.now() - t0) + ' ms');
  check('limpiar acorta las rachas interiores a dos espacios y respeta las de dos', HJ.limpiar('a     b  c') === 'a  b  c');
  t0 = Date.now();
  const nb = HJ.limpiar('\u00a0'.repeat(200000) + 'x\n');
  check('...también con blancos que no son el espacio común (nbsp), que no se acortan', Date.now() - t0 < 300 && nb.length === 200001, (Date.now() - t0) + ' ms');
  t0 = Date.now();
  const lento = hojaHTML(' '.repeat(39990) + 'x');
  check('dibujar un renglón de 39 990 espacios tampoco congela', Date.now() - t0 < 300 && lento === '<p>' + ' '.repeat(39990) + 'x</p>', (Date.now() - t0) + ' ms');
  t0 = Date.now();
  hojaHTML(('Juan ' + '1'.repeat(3) + ':' + '2'.repeat(3) + ', ').repeat(3000));
  check('ni muchas citas seguidas', Date.now() - t0 < 500, (Date.now() - t0) + ' ms');

  /* ══ dibujar: nada pegado llega como HTML ══ */
  let h = hojaHTML('<script>alert(1)</script> y <img src=x onerror=alert(1)>');
  check('un <script> pegado sale escapado', h.indexOf('<script') === -1 && h.indexOf('&lt;script') !== -1, h);
  check('un atributo on* nunca sale dentro de una etiqueta', !/<[a-z]+[^>]*\son\w+=/i.test(h), h);
  h = hojaHTML('**<b onclick=x>hola</b>**');
  check('la negrita no abre la puerta a etiquetas propias', h === '<p><b>&lt;b onclick=x&gt;hola&lt;/b&gt;</b></p>', h);
  check('un título también escapa', hojaHTML('# <img src=x onerror=alert(1)>') === '<h1>&lt;img src=x onerror=alert(1)&gt;</h1>', hojaHTML('# <img src=x onerror=alert(1)>'));
  check('un punto de lista también', hojaHTML('- <img src=x onerror=alert(1)>') === '<ul><li>&lt;img src=x onerror=alert(1)&gt;</li></ul>');
  check('y los dos llevan el formato en línea', hojaHTML('## **x** Juan 3:16') === '<h2><b>x</b> <span class="hj-ref">Juan 3:16</span></h2>' && hojaHTML('- **x**') === '<ul><li><b>x</b></li></ul>', hojaHTML('## **x** Juan 3:16'));
  h = hojaHTML('[liga](javascript:alert(1)) http://x');
  check('no se generan ligas', h.indexOf('<a') === -1, h);
  check('las comillas y el & salen escapados', hojaHTML('"a" & \'b\'') === '<p>&quot;a&quot; &amp; &#039;b&#039;</p>', hojaHTML('"a" & \'b\''));
  check('lo pegado como HTML se escapa aunque traiga etiquetas en el texto', hojaPegado('<p>x &lt;img src=x onerror=1&gt;</p>', '', true).html === '<p>x &lt;img src=x onerror=1&gt;</p>', JSON.stringify(hojaPegado('<p>x &lt;img src=x onerror=1&gt;</p>', '', true)));

  /* ══ el formato ligero ══ */
  check('# es h1, ## es h2, ### es h3', hojaHTML('# A\n## B\n### C') === '<h1>A</h1><h2>B</h2><h3>C</h3>', hojaHTML('# A\n## B\n### C'));
  check('#### no es título (se queda como texto)', hojaHTML('#### D') === '<p>#### D</p>');
  check('- hace lista, y renglones seguidos van en la misma', hojaHTML('- a\n- b\n\nc') === '<ul><li>a</li><li>b</li></ul><p>c</p>', hojaHTML('- a\n- b\n\nc'));
  check('• y * también son lista', hojaHTML('• a\n* b') === '<ul><li>a</li><li>b</li></ul>');
  check('un título o un párrafo pegado a la lista la cierra', hojaHTML('- a\n# T\nb') === '<ul><li>a</li></ul><h1>T</h1><p>b</p>' && hojaHTML('- a\nb') === '<ul><li>a</li></ul><p>b</p>', hojaHTML('- a\n# T\nb'));
  check('renglones vacíos no hacen párrafos vacíos', hojaHTML('a\n\n\n\nb') === '<p>a</p><p>b</p>');
  check('**negrita** y _cursiva_', hojaHTML('x **n** _c_ y') === '<p>x <b>n</b> <i>c</i> y</p>', hojaHTML('x **n** _c_ y'));
  check('un guion bajo dentro de palabra no es cursiva', hojaHTML('a_b_c') === '<p>a_b_c</p>', hojaHTML('a_b_c'));
  check('\\r\\n se acepta', hojaHTML('a\r\nb') === '<p>a</p><p>b</p>');
  check('el número de párrafo del artículo va arriba', hojaHTML('1 En un mundo que suele desprestigiar la Biblia') === '<p><sup>1</sup> En un mundo que suele desprestigiar la Biblia</p>', hojaHTML('1 En un mundo que suele desprestigiar la Biblia'));
  check('...también antes de una comilla o un signo de abrir', /^<p><sup>2<\/sup> ¿Cómo/.test(hojaHTML('2 ¿Cómo podemos?')));
  check('...pero "2 personas" no es un párrafo', hojaHTML('2 personas') === '<p>2 personas</p>');
  check('...y también cuando el párrafo empieza con negrita', hojaHTML('2 **Aprendamos textos bíblicos.** No hay duda') === '<p><sup>2</sup> <b>Aprendamos textos bíblicos.</b> No hay duda</p>', hojaHTML('2 **Aprendamos textos bíblicos.** No hay duda'));
  check('...pero "2 Tim. 3:16 dice" al inicio es una cita, no un párrafo', (hojaHTML('2 Tim. 3:16 dice').match(/<sup>/g) || []).length === 0, hojaHTML('2 Tim. 3:16 dice'));

  /* ══ citas ══ */
  const ref = t => (hojaHTML(t).match(/<span class="hj-ref">([^<]*)<\/span>/g) || []).map(x => x.replace(/<[^>]+>/g, ''));
  check('"2 Tim. 3:16; Juan 17:17" son dos citas', ref('(2 Tim. 3:16; Juan 17:17)').join('|') === '2 Tim. 3:16|Juan 17:17', ref('(2 Tim. 3:16; Juan 17:17)').join('|'));
  check('"Luc. 4:16-21; 24:44-46" es una sola', ref('(Luc. 4:16-21; 24:44-46)').join('|') === 'Luc. 4:16-21; 24:44-46', ref('(Luc. 4:16-21; 24:44-46)').join('|'));
  check('"Juan 10:16, 27" entera', ref('(Juan 10:16, 27)').join('|') === 'Juan 10:16, 27');
  check('con nombre completo: "2 Timoteo 3:16"', ref('(2 Timoteo 3:16) Toda').join('|') === '2 Timoteo 3:16');
  check('"Génesis 1:1" con acento', ref('Génesis 1:1').join('|') === 'Génesis 1:1');
  check('una hora "a las 5:30" no es cita', ref('nos vemos a las 5:30').length === 0, ref('nos vemos a las 5:30').join('|'));
  check('"Salimos 10:30" ni "Reunión 7:30" son citas: hace falta un libro', ref('Salimos 10:30 a la Reunión 7:30').length === 0, ref('Salimos 10:30 a la Reunión 7:30').join('|'));
  check('pero "Sal. 83:18", "Salmo 83:18" y "Salmos 83:18" sí', ref('Sal. 83:18 Salmo 83:18 Salmos 83:18').length === 3);
  check('abreviaturas de la TNM: Hech., 1 Cor., Rev., Mat., Prov., Ecl.', ref('Hech. 1:8; 1 Cor. 13:4; Rev. 21:4; Mat. 24:14; Prov. 3:5; Ecl. 9:5').join('|') === 'Hech. 1:8|1 Cor. 13:4|Rev. 21:4|Mat. 24:14|Prov. 3:5|Ecl. 9:5', ref('Hech. 1:8; 1 Cor. 13:4; Rev. 21:4; Mat. 24:14; Prov. 3:5; Ecl. 9:5').join('|'));
  check('nombres enteros: 1 Juan 4:8, Apocalipsis 21:4, Cantar de los Cantares 1:1, Hebreos 11:1', ref('1 Juan 4:8 Apocalipsis 21:4 Cantar de los Cantares 1:1 Hebreos 11:1').length === 4, ref('1 Juan 4:8 Apocalipsis 21:4 Cantar de los Cantares 1:1 Hebreos 11:1').join('|'));
  check('un libro a medias no: "Salida 10:30", "Mateoría 1:1"', ref('Salida 10:30 Mateoría 1:1').length === 0, ref('Salida 10:30 Mateoría 1:1').join('|'));
  check('Ordenar tampoco pone en negrita "(Reunión 7:30) en el salón"', ordenarHoja('(Reunión 7:30) en el salón') === '(Reunión 7:30) en el salón');
  check('la cita no se parte en dos renglones', /\.hj-doc \.hj-ref\{[^}]*white-space:nowrap/.test(src));

  /* ══ versículos, con los textos reales que pegó el administrador ══ */
  check('Lucas 4:16-21 trae del 17 al 21', hojaVersiculos('Lucas 4:16-21').join() === '17,18,19,20,21', hojaVersiculos('Lucas 4:16-21').join());
  check('Juan 10:16, 27 trae el 27', hojaVersiculos('Juan 10:16, 27').join() === '27');
  check('Juan 17:17 no trae ninguno', hojaVersiculos('Juan 17:17').join() === '');
  check('Luc. 4:16–18 también con guion largo', hojaVersiculos('Luc. 4:16–18').join() === '17,18');
  const lucas = '(Lucas 4:16-21) Luego fue a Nazaret, donde se había criado, y, como era su costumbre en sábado, entró en la sinagoga y se puso de pie para leer. 17 Entonces le pasaron el rollo del profeta Isaías. Él lo abrió y encontró el lugar donde estaba escrito: 18 “El espíritu de Jehová está sobre mí, porque él me ungió para anunciarles buenas noticias a los pobres. Me envió para proclamar libertad a los cautivos y recuperación de la vista a los ciegos, para darles libertad a los oprimidos,  19 para predicar el año acepto de Jehová”. 20 Después enrolló el rollo, se lo devolvió al ayudante de la sinagoga y se sentó. Todos los que estaban allí tenían sus ojos fijos en él. 21 Y empezó a hablarles diciendo: “Hoy se cumple este pasaje de las Escrituras que acaban de oír”.';
  let sups = (hojaHTML(lucas).match(/<sup>(\d+)<\/sup>/g) || []).map(x => x.replace(/\D/g, ''));
  check('Lucas 4:16-21: los versículos 17 al 21 salen arriba, aun "19 para" en minúscula', sups.join() === '17,18,19,20,21', sups.join());
  check('...y el renglón se marca como cita', /^<p class="hj-cita">/.test(hojaHTML(lucas)));
  const l24 = '(Lucas 24:44-46) Luego les dijo: “Estas son las palabras que les dije mientras todavía estaba con ustedes: que todas las cosas escritas sobre mí en la Ley de Moisés, en los Profetas y en los Salmos tenían que cumplirse”. 45 Entonces les abrió la mente por completo para que captaran el significado de las Escrituras 46 y les dijo: “Esto es lo que está escrito';
  sups = (hojaHTML(l24).match(/<sup>(\d+)<\/sup>/g) || []).map(x => x.replace(/\D/g, ''));
  check('Lucas 24:44-46: 45 y "46 y les dijo"', sups.join() === '45,46', sups.join());
  sups = (hojaHTML('(Juan 17:17) Santifícalos por medio de la verdad; tu palabra es la verdad.').match(/<sup>/g) || []).length;
  check('un solo versículo: ningún número arriba', sups === 0);
  sups = (hojaHTML('(Mateo 4:1-2) Entonces Jesús fue llevado 2 Después de ayunar 40 días y 40 noches, sintió hambre.').match(/<sup>(\d+)<\/sup>/g) || []).map(x => x.replace(/\D/g, ''));
  check('"40 días" no es un versículo: solo el 2', sups.join() === '2', sups.join());
  sups = (hojaHTML('**(Juan 10:16, 27)** Y tengo otras ovejas 27 Mis ovejas escuchan mi voz').match(/<sup>(\d+)<\/sup>/g) || []).map(x => x.replace(/\D/g, ''));
  check('con la cita en negrita (como la deja Ordenar) funciona igual', sups.join() === '27', sups.join());
  check('un paréntesis que no es cita no marca versículos ni cita', hojaHTML('(ver recuadro) algo 2 Más') === '<p>(ver recuadro) algo 2 Más</p>', hojaHTML('(ver recuadro) algo 2 Más'));
  check('el párrafo del artículo no marca versículos aunque traiga números', (hojaHTML('4 Cuando un publicador le mostró 3 textos 5 Veces').match(/<sup>/g) || []).length === 1);

  /* ══ ordenar ══ */
  const pegado = ['Párrafo 1', '(2 Timoteo 3:16) Toda la Escritura está inspirada por Dios', '(Juan 17:17) Santifícalos por medio de la verdad; tu palabra es la verdad.', 'Párrafo 2', '(Lucas 4:16-21) Luego fue a Nazaret', 'Párrafo 4', '(Juan 10:16) ”Y tengo otras ovejas'].join('\n');
  const ord = ordenarHoja(pegado);
  check('"Párrafo 1" se vuelve subtítulo', ord.split('\n')[0] === '## Párrafo 1', ord.split('\n')[0]);
  check('"(2 Timoteo 3:16) Toda…" pone la cita en negrita', ord.split('\n')[1] === '**(2 Timoteo 3:16)** Toda la Escritura está inspirada por Dios', ord.split('\n')[1]);
  check('...la cita con rango también', ord.split('\n')[4] === '**(Lucas 4:16-21)** Luego fue a Nazaret', ord.split('\n')[4]);
  check('ordenar dos veces no cambia nada', ordenarHoja(ord) === ord);
  check('"(ver recuadro) texto" no se toca', ordenarHoja('(ver recuadro) texto') === '(ver recuadro) texto');
  check('un título ya puesto no se toca', ordenarHoja('# Tema\n- punto') === '# Tema\n- punto');
  check('"Párrafos 2 y 3:" también', ordenarHoja('Párrafos 2 y 3:') === '## Párrafos 2 y 3', ordenarHoja('Párrafos 2 y 3:'));
  check('"Párrafo 2 dice que…" es texto, no subtítulo', ordenarHoja('Párrafo 2 dice que no') === 'Párrafo 2 dice que no');

  /* ══ lo pegado desde una página ══ */
  const html = '<h1>¿Defendemos la Palabra de Dios?</h1><p><sup>1</sup> En un mundo que suele <strong>desprestigiar </strong>la Biblia (<a href="https://wol.jw.org/x">2 Tim. 3:16</a>).</p>' +
    '<p><strong>Aprendamos textos bíblicos.</strong> No hay duda.</p><ul><li>uno</li><li>dos</li></ul><script>alert(1)</script><style>p{}</style><p>Fin<br>otro</p>';
  const conv = nodoAHoja(arbol(html));
  const ls = conv.split('\n').filter(Boolean);
  check('el <h1> es "# "', ls[0] === '# ¿Defendemos la Palabra de Dios?', ls[0]);
  check('el <sup> del párrafo queda como número al inicio, y el <strong> como ** sin el espacio dentro', ls[1] === '1 En un mundo que suele **desprestigiar** la Biblia (2 Tim. 3:16).', ls[1]);
  check('la negrita al inicio del párrafo', ls[2] === '**Aprendamos textos bíblicos.** No hay duda.', ls[2]);
  check('los <li> son "- "', ls[3] === '- uno' && ls[4] === '- dos', ls.slice(3, 5).join('|'));
  check('<script> y <style> desaparecen', conv.indexOf('alert') === -1 && conv.indexOf('p{}') === -1);
  check('entre punto y punto de la lista no queda renglón vacío', conv.indexOf('- uno\n- dos') !== -1, JSON.stringify(conv));
  check('<br> parte el renglón', ls[5] === 'Fin' && ls[6] === 'otro', ls.slice(5).join('|'));
  check('no quedan más de un renglón vacío seguido', !/\n{3}/.test(conv));
  check('<h1> es "# ", <h2> es "## ", <h3> y <h4> son "### "', nodoAHoja(arbol('<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4>')) === '# a\n\n## b\n\n### c\n\n### d', JSON.stringify(nodoAHoja(arbol('<h1>a</h1><h2>b</h2><h3>c</h3><h4>d</h4>'))));
  check('una negrita vacía no deja ****', nodoAHoja(arbol('<p>a<b> </b>b</p>')) === 'a b', JSON.stringify(nodoAHoja(arbol('<p>a<b> </b>b</p>'))));
  check('<em> es _cursiva_', nodoAHoja(arbol('<p>x <em>y</em> z</p>')) === 'x _y_ z');
  check('los <div> del editor son párrafos', nodoAHoja(arbol('<div>a</div><div>b</div><div><br></div><div>c</div>')) === 'a\n\nb\n\nc', JSON.stringify(nodoAHoja(arbol('<div>a</div><div>b</div><div><br></div><div>c</div>'))));

  /* ══ ida y vuelta: lo que el editor enseña vuelve al mismo texto ══ */
  /* La forma canónica: un renglón vacío entre bloques (los puntos de una
     lista van seguidos) y espacios de uno en uno; es lo que deja el editor. */
  const muestra = ['# ¿Defendemos la Palabra de Dios?', '', '1 En un mundo que suele “desprestigiar” la Biblia (2 Tim. 3:16; Juan 17:17).', '', '2 **Aprendamos textos bíblicos.** No hay _duda_ (Luc. 4:16-21).', '', '## Párrafo 2', '', lucas.replace(/^\(/, '**(').replace(/\)/, ')**').replace(/ {2,}/g, ' '), '', '**(Juan 10:16, 27)** Y tengo otras ovejas 27 Mis ovejas', '', '- uno', '- dos & "tres"', '', '### Nota', '', 'Fin.'].join('\n');
  check('el texto guardado sobrevive a dibujarse y volver a leerse del editor', vuelta(muestra) === muestra, JSON.stringify(vuelta(muestra)));
  check('...y dibujarlo otra vez da exactamente lo mismo', hojaHTML(vuelta(muestra)) === hojaHTML(muestra));
  const compacto = ['# T', 'a', '## S', '- x', '- y', 'b'].join('\n');
  check('un texto sin renglones vacíos se dibuja igual antes y después de la vuelta', hojaHTML(vuelta(compacto)) === hojaHTML(compacto) && vuelta(vuelta(compacto)) === vuelta(compacto), JSON.stringify(vuelta(compacto)));
  check('...también con el artículo y los textos reales ordenados', (() => { const m = ordenarHoja(pegado); return hojaHTML(vuelta(m)) === hojaHTML(m) && vuelta(vuelta(m)) === vuelta(m); })(), JSON.stringify(vuelta(ordenarHoja(pegado))));
  check('la negrita que pone el editor (<b> o <strong>) vuelve como **', nodoAHoja(arbol('<p>x <strong>y</strong> <b>z</b></p>')) === 'x **y** **z**');

  /* ══ pegar en el editor ══ */
  check('un pegado que no trae nada deja al navegador hacer lo suyo', hojaPegado('', '', true) === null);
  check('varios renglones pegados entran formados y ordenados', hojaPegado('', 'Párrafo 1\n(Juan 17:17) texto', false).html === '<h2>Párrafo 1</h2><p class="hj-cita"><b>(<span class="hj-ref">Juan 17:17</span>)</b> texto</p>', JSON.stringify(hojaPegado('', 'Párrafo 1\n(Juan 17:17) texto', false)));
  check('una palabra pegada a media línea entra como texto, con sus espacios', JSON.stringify(hojaPegado('', ' Jehová ', false)) === '{"text":" Jehová "}', JSON.stringify(hojaPegado('', ' Jehová ', false)));
  check('...ni se pone en negrita como si fuera renglón', JSON.stringify(hojaPegado('', '(Juan 17:17)', false)) === '{"text":"(Juan 17:17)"}');
  check('al inicio de un renglón sí se ordena aunque sea una sola línea', hojaPegado('', '(Juan 17:17) texto', true).html === '<p class="hj-cita"><b>(<span class="hj-ref">Juan 17:17</span>)</b> texto</p>', JSON.stringify(hojaPegado('', '(Juan 17:17) texto', true)));
  check('HTML de una sola frase a media línea usa el texto plano', JSON.stringify(hojaPegado('<b>negrita </b>', 'x', false)) === '{"text":"x"}');
  check('HTML de varios renglones se convierte y se escapa', hojaPegado('<h1>T</h1><p>a &lt;b&gt;</p>', 'ignorado', false).html === '<h1>T</h1><p>a &lt;b&gt;</p>', JSON.stringify(hojaPegado('<h1>T</h1><p>a &lt;b&gt;</p>', 'ignorado', false)));
  const pasteSrc = bloque('$("#hojaPage").addEventListener("paste"');
  check('en el editor lo formado entra con insertHTML y lo demás con insertText, nunca con innerHTML', /if\(p\.html\)document\.execCommand\("insertHTML",false,p\.html\);\s*else document\.execCommand\("insertText",false,p\.text\);/.test(pasteSrc) && pasteSrc.indexOf('innerHTML') === -1);
  check('...y solo dentro del editor', /var ed=\$\("#hjEditor"\);if\(!ed\|\|!ed\.contains\(e\.target\)\)return;/.test(pasteSrc));

  /* ══ títulos ══ */
  check('sin título se usa el primer título del texto', hojaTitulo('', 'hola\n# **Mi tema**\nx') === 'Mi tema');
  check('...o el primer renglón', hojaTitulo('', '\n\nPrimer renglón del tema\nmás') === 'Primer renglón del tema');
  check('...o "Sin título"', hojaTitulo('  ', '') === 'Sin título');
  check('el título escrito manda', hojaTitulo(' Tema ', '# Otro') === 'Tema');

  /* ══ dónde está en la app ══ */
  const grupo = bloque('function renderTeamCard(');
  const fila = grupo.indexOf('id="tmHoja"');
  check('la fila "Hojas de notas" está en Opciones › Grupo', fila !== -1);
  check('...solo para el administrador', /\(me\.role==="admin"\?\s*'<button class="row" id="tmHoja"/.test(grupo));
  const ramaTermina = d => {
    const i = grupo.indexOf(d); if (i === -1) return false;
    let n = 0;
    for (let k = grupo.indexOf('{', i); k < grupo.length; k++) {
      if (grupo[k] === '{') n++;
      else if (grupo[k] === '}' && --n === 0) return k < fila && /return;\s*$/.test(grupo.slice(i, k));
    }
    return false;
  };
  check('...y no en la versión sencilla ni para el invitado', ramaTermina('if(guestMode){') && ramaTermina('if(simpleMode){'));
  check('la fila abre las hojas', /\$\("#tmHoja"\);if\(hj\)hj\.addEventListener\("click",openHojas\)/.test(grupo));
  check('la pantalla es completa y tapa las hojas (z 120 sobre 101) y el panel está antes del script', /#hojaPage\{position:fixed;top:0;right:0;bottom:0;left:0;inset:0;z-index:120;/.test(src) && src.indexOf('id="hojaPage"') < src.indexOf('<script>\n(function(){'));
  check('el botón Editar, Nueva hoja, Considerada y Borrar solo salen al administrador',
    /\(admin\?'<button class="btn btn-s hj-ft-b" id="hjConsid">/.test(take('hojaModo')) && /id="hjEditBtn">✏️ Editar<\/button>':""\)/.test(take('hojaModo')) &&
    /admin\?'<button class="btn btn-p" id="hjNueva">/.test(take('hojaLista')) && /hojaCur\.id\?'<button class="btn btn-s hj-ft-b" id="hjBorrar">/.test(take('hojaModo')));
  check('al cerrar sesión se van las hojas y el borrador', /hojaForget\(\);/.test(take('signOut')) && /removeItem\(HOJAS_KEY\);localStorage\.removeItem\(HOJA_DRAFT\)/.test(take('hojaForget')));
  check('la lectura y el editor se llenan siempre con hojaHTML', /id="hjRead">'\+\s*\(hojaHTML\(hojaCur\.text\)\|\|/.test(take('hojaModo')) && /data-ph="[^"]*">'\+hojaHTML\(text\)\+'<\/div>'/.test(take('hojaModo')) && take('hojaModo').split('hojaHTML(').length === 3);
  check('lo que se guarda sale del editor por nodoAHoja, no su HTML', /var text=nodoAHoja\(ed\),title=\$\("#hjTitle"\)\.value\.trim\(\);/.test(take('hojaGuardar')) && take('hojaGuardar').indexOf('innerHTML') === -1);
  check('Ordenar en el editor pasa por nodoAHoja → ordenarHoja → hojaHTML', /ed\.innerHTML=hojaHTML\(ordenarHoja\(nodoAHoja\(ed\)\)\)/.test(take('hojaCmd')));
  check('lo guardado en el aparato se valida al leerlo', /typeof h\.text==="string"&&typeof h\.id==="string"/.test(take('hojasCache')) && /j&&typeof j\.text==="string"\?j:null/.test(take('hojaDraft')));
  check('cancelar con cambios pregunta antes, y con "No" se queda', /if\(cambio&&!confirm\([^)]*\)\)return false;/.test(take('hojaCancelar')));
  check('...y el botón Atrás y cerrar respetan ese "No"', /if\(hojaEditing&&!hojaCancelar\(\)\)return;/.test(take('closeHojas')) && /if\(hojaEditing&&!hojaCancelar\(\)\)return;\s*hojaLista\(\);/.test(bloque('$("#hjBack").addEventListener("click"')));
  check('Escape no tira lo que se está escribiendo', /if\(hojaEditing\)return;/.test(bloque('document.addEventListener("keydown",function(e){\n  if(e.key==="Escape"&&hojasAbiertas())')));
  check('un fallo al guardar deja el texto en el editor y rehabilita el botón', /b\.disabled=false;/.test(take('hojaGuardar')) && /\$\("#hjErr"\)\.textContent=e\.message;/.test(take('hojaGuardar')));
  check('si la sesión terminó al guardar, el borrador se vuelve a guardar con la hoja capturada (hojaCur ya es null)', /e\.status===401\)\{hojaDraftSet\(\{id:cur\.id,base:hojaBase,title:title,text:text\}\);/.test(take('hojaGuardar')) && take('hojaGuardar').indexOf('if(e.status===401)') < take('hojaGuardar').indexOf('if(!hojaCur)return;'));
  const forget = take('hojaForget');
  check('al cerrar sesión, lo que se estaba escribiendo queda como borrador (con id y base) y la pantalla se cierra', /if\(hojaEditing&&ed&&hojaCur\)d=\{id:hojaCur\.id,base:hojaBase,title:ti\?ti\.value:"",text:nodoAHoja\(ed\)\};/.test(forget) && /removeItem\(HOJA_DRAFT\)/.test(forget) && forget.indexOf('removeItem(HOJA_DRAFT)') < forget.indexOf('hojaDraftSet(d)') && /pg\.classList\.remove\("open"\)/.test(forget));
  check('un borrador con id de una hoja que no está en la copia del aparato conserva el id', /id:draft&&draft\.id\?String\(draft\.id\):""/.test(take('hojaAbrir')) && /if\(s&&!hojaCur\.updatedAt\)hojaCur=s;/.test(take('hojaRefrescar')));
  const cambio = take('hojaCambio');
  check('el borrador se guarda en el aparato mientras se escribe, con la base, en la pausa', /hojaDraftSet\(\{id:hojaCur\.id,base:hojaBase,title:ti2,text:text\}\)/.test(cambio) && /if\(e\.target\.id==="hjEditor"\|\|e\.target\.id==="hjTitle"\)hojaCambio\(\);/.test(src));
  check('...y el contador también en la pausa, sin recorrer el editor dos veces', /hojaSub\(null,text\.length\);/.test(cambio) && !/^function hojaCambio\(\)\{[^]*?hojaSub\(\);[^]*?setTimeout/.test(cambio));
  check('...una hoja nueva vacía no deja borrador', /if\(!text&&!ti2\.trim\(\)&&!hojaCur\.id\)\{hojaDraftSet\(null\);return;\}/.test(cambio));
  check('la barra no le quita el foco al editor', /addEventListener\("mousedown",function\(e\)\{\s*if\(e\.target\.closest&&e\.target\.closest\("\.hj-tools"\)\)e\.preventDefault\(\);/.test(src));
  check('la pista del editor vacío sobrevive al <br> que deja el navegador', /\.hj-editor:empty::before,\.hj-editor\.hj-vacio::before\{content:attr\(data-ph\)/.test(src) && /classList\.toggle\("hj-vacio",!ed0\.textContent\.trim\(\)/.test(cambio));
  check('sin copia en el aparato, la lista dice "Cargando" y no invita a crear la primera hoja', /hojaCargando=!c;/.test(take('openHojas')) && /if\(!hojas\.length&&hojaCargando\)\{\s*html\+='<div class="hj-empty">Cargando las hojas…<\/div>';/.test(take('hojaLista')) && /hojaCargando=false;\s*\/\*[^]*?\*\/\s*if\(hojaPantalla==="lista"\)\{hojaLista\(\);/.test(take('openHojas')));
  check('la hoja abierta no se redibuja si no cambió (ni pierde el scroll ni el panel de fecha)', /if\(s\.updatedAt===hojaCur\.updatedAt&&s\.consideredAt===hojaCur\.consideredAt&&s\.text===hojaCur\.text&&s\.title===hojaCur\.title\)\{hojaCur=s;hojaSub\(\);return;\}/.test(take('hojaRefrescar')));
  check('el título tiene el mismo tope que el servidor', /id="hjTitle" placeholder="[^"]*" maxlength="120"/.test(take('hojaModo')) && HJ.MAX_TITLE === 120);
  check('la fecha de consideración no admite el futuro en el aparato', /max="'\+todayStr\(\)\+'"/.test(take('hojaFechaPanel')) && /if\(v>todayStr\(\)\)\{toast\(/.test(take('hojaFechaPanel')));
  check('cancelar compara en la forma del editor, no contra el texto crudo', /tmp\.innerHTML=hojaHTML\(hojaCur\.text\);/.test(take('hojaCancelar')) && /nodoAHoja\(ed\)!==nodoAHoja\(tmp\)/.test(take('hojaCancelar')));
  check('el título y el estado se escapan en la lista, en el campo y en la cabecera', /<span class="row-t">'\+esc\(hojaTitulo\(h\.title,h\.text\)\)\+'/.test(take('hojaLista')) && /<span class="row-s">'\+esc\(hojaEstado\(h\)\)\+'/.test(take('hojaLista')) && /data-hoja="'\+esc\(h\.id\)\+'"/.test(take('hojaLista')) && /value="'\+esc\(title\)\+'"/.test(take('hojaModo')) && /\$\("#hjTitleTxt"\)\.textContent=hojaTitulo/.test(take('hojaModo')) && /\$\("#hjSub"\)\.textContent=/.test(take('hojaSub')) && take('hojaSub').indexOf('innerHTML') === -1);
  check('el bloque nuevo no usa sintaxis fuera de ES5 (\\u{…}, =>, let, const, ...)', !/\\u\{|=>|\blet\b|\bconst\b|\.\.\.\w|\?\./.test(src.slice(src.indexOf('/* ═══ HOJAS DE NOTAS ═══'), src.indexOf('RECORDING A VISIT'))));
  check('...y el temporizador se cancela al cambiar de modo', /^function hojaModo\(editar,draft\)\{[\s\S]{0,200}clearTimeout\(hojaDraftT\);/.test(take('hojaModo')));
  check('con un borrador pendiente, la hoja abre en edición', /if\(d&&me&&me\.role==="admin"\)hojaAbrir\(d\.id,d\);else hojaLista\(\);/.test(take('openHojas')));
  check('al abrir, lo que llega distinto del servidor se refresca sin pisar lo que se escribe', /if\(JSON\.stringify\(hojas\)!==antes\|\|cargaba\)hojaRefrescar\(\);/.test(take('openHojas')) && /if\(hojaEditing\)\{[\s\S]*return;\s*\}/.test(take('hojaRefrescar')) && take('hojaRefrescar').indexOf('innerHTML') === -1);
  check('"sin conexión" solo cuando no hubo respuesta', /c&&e\.status===undefined\?"sin conexión/.test(take('openHojas')));
  check('considerar no pasa por el editor y usa una fecha AAAA-MM-DD', /team\("setSheetConsidered",\{id:hojaCur\.id,date:date\}\)/.test(take('hojaFechaPanel')) && /\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(v\)/.test(take('hojaFechaPanel')));
  check('la lista se ordena en el aparato con la misma regla después de guardar o considerar', /hojas=hojasOrden\(hojas\);hojasRemember\(hojas\);/.test(take('hojaPon')) && /hojaPon\(hojaCur\)/.test(take('hojaGuardar')) && /hojaPon\(hojaCur\)/.test(take('hojaFechaPanel')));

  /* ══ CSS: dónde vive cada regla ══ */
  const css = src.slice(src.indexOf('<style>'), src.indexOf('</style>'));
  const iEsc = css.indexOf('/* ══ ESCRITORIO'), iTinta = css.indexOf('/* ══ TINTA'), iHoja = css.indexOf('/* ══ HOJAS DE NOTAS');
  check('el CSS base de las hojas va antes de los bloques de escritorio y tinta', iHoja !== -1 && iHoja < iEsc && iEsc < iTinta);
  const desk = bloque('@media (min-width:1024px){');
  check('las reglas de escritorio de las hojas están dentro del bloque de 1024', desk.indexOf('.hj-editor{min-height:60vh;}') !== -1);
  const tinta = css.slice(iTinta);
  check('las reglas de tinta de las hojas cuelgan de body.eink', (tinta.match(/^[^\s/][^{]*\.hj-[^{]*\{/gm) || []).every(r => r.indexOf('body.eink') === 0) && tinta.indexOf('.hj-ref') !== -1 && tinta.indexOf('.hj-editor') !== -1);
  check('fuera del bloque de tinta ninguna regla usa body.eink con .hj-', !/body\.eink[^{]*\.hj-/.test(css.slice(0, iTinta)));
  const anchos = (css.match(/@media[^{]*\((?:min|max)-width:[^)]*\)[^{]*/g) || []).map(m => m.trim());
  check('no hay más cortes de ancho que 700 y 1024', anchos.length === 2 && anchos.every(m => m === '@media (min-width:700px)' || m === '@media (min-width:1024px)'), anchos.join(' | '));
  check('la letra se escala con una sola variable, declarada en la pantalla', /#hojaPage\{[^}]*--hj-f:17px;\}/.test(css) && /\.hj-doc\{font-size:var\(--hj-f,17px\)/.test(css) && !/\.hj-doc\{--hj-f/.test(css) && /\$\("#hojaPage"\)\.style\.setProperty\("--hj-f",HOJA_TAM\[i\]\+"px"\)/.test(take('hojaFont')));
  check('la barra del editor es pegajosa con respaldo viejo primero', /position:-webkit-sticky;position:sticky;/.test(css));
  check('dentro del bloque de tinta nada prohibido para motores viejos', !/inset:|dvh|aspect-ratio|margin-inline|:has\(|:is\(|:where\(|[^-]gap:/.test(tinta.replace(/\/\*[\s\S]*?\*\//g, '')));

  console.log(fails ? `\n${fails} of ${checks} CHECKS FAILED` : `\nALL ${checks} CHECKS PASSED`);
  process.exit(fails ? 1 : 0);
})();
