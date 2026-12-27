/* La hoja de notas: el tema bíblico que se analiza antes de salir.

   Lo que más se prueba es lo que más puede salir mal:
     - que lo guardado sea TEXTO y que al dibujarlo nada de lo pegado llegue a
       la pantalla como HTML (la hoja se abre en el aparato de todos);
     - que las reglas del servidor sean las dichas: la lee quien tiene cuenta,
       la escribe solo un administrador, el invitado no la ve;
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
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra !== undefined ? '  → ' + extra : ''}`);
  if (!cond) fails++;
};

/* ══ 1 · El servidor, con un almacén en memoria ══════════════════════════ */
const DB = {};
let seq = 1;
const clone = o => JSON.parse(JSON.stringify(o));
function fakeStore() {
  return {
    backend: 'memory',
    async read(spec) { return (DB[spec.name] || []).map(clone); },
    async readFresh(spec) { return (DB[spec.name] || []).map(clone); },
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

/* ══ 2 · Las funciones de la app ═════════════════════════════════════════ */
const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const bloque = desde => {
  const i = src.indexOf(desde);
  if (i === -1) throw new Error('no se encontró: ' + desde);
  let nivel = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') nivel++;
    else if (src[k] === '}' && --nivel === 0) return src.slice(i, k + 1);
  }
  throw new Error('quedó sin cerrar: ' + desde);
};
const take = name => bloque('function ' + name + '(');
const linea = desde => { const i = src.indexOf(desde); if (i === -1) throw new Error('no se encontró: ' + desde); return src.slice(i, src.indexOf('\n', i)); };

const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  take('esc'), linea('var HOJA_LIBROS='), linea('var HOJA_VERS='), linea('var HOJA_REF='), linea('var HOJA_REF_SOLA='),
  take('hojaInline'), take('hojaVersiculos'), take('hojaHTML'), take('ordenarHoja'), take('nodoAHoja'),
  take('hojaLineas'), take('hojaNegrita'),
].join('\n'), ctx);
const { hojaHTML, ordenarHoja, hojaVersiculos, nodoAHoja } = ctx;

/* La barra y el pegado trabajan sobre {value, selectionStart, selectionEnd}:
   se ejecutan con una caja de texto falsa, sin navegador. */
const caja = (value, a, b) => ({ value, selectionStart: a, selectionEnd: b === undefined ? a : b, focus() {} });
ctx.$ = () => ctx.__ta;
ctx.hojaPreview = () => {}; ctx.hojaSub = () => {}; ctx.hojaDraftSet = () => {};
ctx.htmlAHoja = html => nodoAHoja(arbol(html));
const pasteSrc = bloque('$("#hjText").addEventListener("paste"');
const pegarFn = vm.runInContext('(' + pasteSrc.slice(pasteSrc.indexOf('function(e)')) + ')', ctx);
const pegar = (ta, txt, html) => {
  ctx.__ta = ta;
  let prevented = false;
  pegarFn.call(ta, { clipboardData: { getData: k => (k === 'text/html' ? (html || '') : txt) }, preventDefault() { prevented = true; } });
  return { value: ta.value, sel: ta.selectionStart, prevented };
};
const lineas = (ta, pref) => { ctx.__ta = ta; ctx.hojaLineas(pref); return ta.value; };
const negrita = ta => { ctx.__ta = ta; ctx.hojaNegrita(); return ta.value; };

/* Un árbol de nodos mínimo, para probar la conversión sin navegador. Solo lo
   que la prueba necesita: etiquetas, texto, <br>, y nada de atributos. */
function arbol(html) {
  const root = { nodeType: 11, nodeName: '#fragment', childNodes: [] };
  const pila = [root];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>|[^<]+/g;
  let m;
  while ((m = re.exec(html))) {
    const top = pila[pila.length - 1];
    if (m[0][0] !== '<') { top.childNodes.push({ nodeType: 3, nodeName: '#text', nodeValue: m[0] }); continue; }
    const name = m[1].toUpperCase();
    if (m[0][1] === '/') { if (pila.length > 1) pila.pop(); continue; }
    const el = { nodeType: 1, nodeName: name, childNodes: [] };
    top.childNodes.push(el);
    if (name !== 'BR' && name !== 'IMG' && !/\/>$/.test(m[0])) pila.push(el);
  }
  return root;
}

(async () => {
  /* ══ reglas ══ */
  let r = await T(GUEST, 'getSheet');
  check('el invitado no ve la hoja', r.status !== 200, r.status);
  r = await T('', 'getSheet');
  check('sin sesión no hay hoja', r.status === 401, r.status);
  r = await T(OFF, 'getSheet');
  check('una cuenta desactivada tampoco', r.status === 403, r.status);
  r = await T(PUB, 'getSheet');
  check('quien tiene cuenta la lee, vacía al principio', r.status === 200 && r.body.sheet.text === '' && r.body.sheet.updatedAt === '', JSON.stringify(r.body));
  r = await T(PUB, 'setSheet', { text: 'hola' });
  check('un publicador no la escribe', r.status === 403, r.status);
  check('...y no quedó nada guardado', !(DB.NoteSheet || []).length);
  r = await T(ADMIN, 'setSheet', {});
  check('sin texto es un error, no una hoja vacía', r.status === 400, r.status);
  r = await T(ADMIN, 'setSheet', { text: 5 });
  check('un texto que no es texto se rechaza', r.status === 400, r.status);
  r = await T(ADMIN, 'setSheet', { text: '\n\n# Tema  \r\n\r\nPárrafo uno.   \r\n' });
  check('el administrador la guarda', r.status === 200 && r.body.ok, JSON.stringify(r.body));
  check('...normalizada: sin \\r, sin espacios al final de renglón ni de hoja',
    r.body.sheet.text === '# Tema\n\nPárrafo uno.', JSON.stringify(r.body.sheet.text));
  check('...con quién y cuándo', r.body.sheet.updatedName === 'Ada Admin' && /^\d{4}-/.test(r.body.sheet.updatedAt));
  check('la lista se llama NoteSheet y es propia', HJ.HOJA_TAB.name === 'NoteSheet' && DB.NoteSheet.length === 1);
  r = await T(PUB, 'getSheet');
  check('el publicador lee lo guardado, con el nombre de quien lo guardó',
    r.body.sheet.text === '# Tema\n\nPárrafo uno.' && r.body.sheet.updatedName === 'Ada Admin');
  check('...y nada más: ni ids ni llaves', Object.keys(r.body.sheet).sort().join() === 'text,updatedAt,updatedName', Object.keys(r.body.sheet).join());
  r = await T(ADMIN, 'setSheet', { text: 'Otro tema' });
  check('guardar otra vez reemplaza: sigue habiendo UNA hoja', DB.NoteSheet.length === 1 && DB.NoteSheet[0].text === 'Otro tema');
  r = await T(ADMIN, 'setSheet', { text: 'x'.repeat(HJ.MAX_LEN + 1) });
  check('una hoja más larga que el tope se rechaza con 413', r.status === 413, r.status);
  check('...y la anterior se queda', DB.NoteSheet[0].text === 'Otro tema');
  r = await T(ADMIN, 'setSheet', { text: 'x'.repeat(HJ.MAX_LEN) });
  check('justo el tope cabe', r.status === 200, r.status);
  check('el tope cabe en una celda de Sheets (50k) y de SharePoint (100k)', HJ.MAX_LEN <= 45000 && HJ.MAX_LEN >= 20000, HJ.MAX_LEN);
  check('el cliente usa el mismo tope', linea('var HOJA_KEY=').indexOf('HOJA_MAX=' + HJ.MAX_LEN) !== -1);
  r = await T(ADMIN, 'setSheet', { text: '' });
  check('vaciar la hoja es válido', r.status === 200 && r.body.sheet.text === '');

  /* ══ dos aparatos ══ */
  const tic = () => new Promise(res => setTimeout(res, 5));   // que las fechas no coincidan al milisegundo
  r = await T(ADMIN, 'setSheet', { text: 'v1' });
  const v1 = r.body.sheet.updatedAt;
  await tic();
  r = await T(ADMIN, 'setSheet', { text: 'v2', base: v1 });
  check('guardar con la base vigente pasa', r.status === 200 && r.body.sheet.text === 'v2', r.status);
  await tic();
  r = await T(ADMIN, 'setSheet', { text: 'v3 de la tableta', base: v1 });
  check('guardar sobre una base vieja es un conflicto 409, no un pisotón', r.status === 409 && r.body.conflict === true, r.status);
  check('...que trae la hoja vigente para enseñarla', r.body.sheet && r.body.sheet.text === 'v2');
  check('...y no cambió nada', DB.NoteSheet.length === 1 && DB.NoteSheet[0].text === 'v2');
  r = await T(ADMIN, 'setSheet', { text: 'v3 de la tableta', base: v1, force: true });
  check('con force se reemplaza', r.status === 200 && DB.NoteSheet[0].text === 'v3 de la tableta', r.status);
  r = await T(ADMIN, 'setSheet', { text: 'v4', base: '' });
  check('base vacía con hoja existente también es conflicto', r.status === 409, r.status);
  r = await T(ADMIN, 'setSheet', { text: 'v4 sin base' });
  check('sin base (cliente viejo) se guarda como siempre', r.status === 200 && DB.NoteSheet[0].text === 'v4 sin base', r.status);
  check('el cliente manda la base y el force', /team\("setSheet",\{text:v,base:hojaBase,force:!!force\}\)/.test(take('hojaGuardar')));
  check('...la base se fija al entrar a editar', /hojaBase=hoja\.updatedAt;/.test(take('hojaModo')));
  check('...y ante 409 pregunta y reintenta con force', /e\.status===409\)\{\s*if\(confirm\("Alguien guardó otra versión[^"]*"\)\)hojaGuardar\(true\);\s*return;/.test(take('hojaGuardar')));
  check('...el botón Guardar llama sin force (no con el evento)', /addEventListener\("click",function\(\)\{hojaGuardar\(false\);\}\)/.test(take('hojaModo')));
  check('el aviso de versión más nueva se queda mientras se edita', /if\(cambio\)hojaNota="hay una versión más nueva guardada";/.test(take('openHoja')) && /\+\(hojaNota\?" · "\+hojaNota:""\)/.test(take('hojaSub')) && /hojaNota="";/.test(take('hojaModo')));

  /* ══ la hoja vigente cuando hay más de una fila ══ */
  DB.NoteSheet = [
    { id: 'a', text: 'vieja', updatedAt: '2026-01-01T00:00:00.000Z', updatedBy: '', updatedName: 'A', _key: 'n1' },
    { id: 'b', text: 'nueva', updatedAt: '2026-02-01T00:00:00.000Z', updatedBy: '', updatedName: 'B', _key: 'n2' },
  ];
  r = await T(PUB, 'getSheet');
  check('con dos filas se lee la más reciente', r.body.sheet.text === 'nueva' && r.body.sheet.updatedName === 'B', JSON.stringify(r.body.sheet));
  r = await T(ADMIN, 'setSheet', { text: 'otra' });
  check('...y se escribe sobre la más reciente', DB.NoteSheet.find(x => x.id === 'b').text === 'otra' && DB.NoteSheet.find(x => x.id === 'a').text === 'vieja');

  /* ══ textos hostiles al reloj ══ */
  let t0 = Date.now();
  r = await T(ADMIN, 'setSheet', { text: ' '.repeat(HJ.MAX_LEN * 2 + 1) });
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
  check('un título también escapa', hojaHTML('# <img src=x onerror=alert(1)>') === '<h2>&lt;img src=x onerror=alert(1)&gt;</h2>', hojaHTML('# <img src=x onerror=alert(1)>'));
  check('un punto de lista también', hojaHTML('- <img src=x onerror=alert(1)>') === '<ul><li>&lt;img src=x onerror=alert(1)&gt;</li></ul>');
  check('y los dos llevan el formato en línea', hojaHTML('## **x** Juan 3:16') === '<h3><b>x</b> <span class="hj-ref">Juan 3:16</span></h3>' && hojaHTML('- **x**') === '<ul><li><b>x</b></li></ul>', hojaHTML('## **x** Juan 3:16'));
  h = hojaHTML('[liga](javascript:alert(1)) http://x');
  check('no se generan ligas', h.indexOf('<a') === -1, h);
  check('las comillas y el & salen escapados', hojaHTML('"a" & \'b\'') === '<p>&quot;a&quot; &amp; &#039;b&#039;</p>', hojaHTML('"a" & \'b\''));

  /* ══ el formato ligero ══ */
  check('# es h2, ## es h3, ### es h4',
    hojaHTML('# A\n## B\n### C') === '<h2>A</h2><h3>B</h3><h4>C</h4>', hojaHTML('# A\n## B\n### C'));
  check('#### no es título (se queda como texto)', hojaHTML('#### D') === '<p>#### D</p>');
  check('- hace lista, y renglones seguidos van en la misma',
    hojaHTML('- a\n- b\n\nc') === '<ul><li>a</li><li>b</li></ul><p>c</p>', hojaHTML('- a\n- b\n\nc'));
  check('• y * también son lista', hojaHTML('• a\n* b') === '<ul><li>a</li><li>b</li></ul>');
  check('un título o un párrafo pegado a la lista la cierra',
    hojaHTML('- a\n# T\nb') === '<ul><li>a</li></ul><h2>T</h2><p>b</p>' && hojaHTML('- a\nb') === '<ul><li>a</li></ul><p>b</p>', hojaHTML('- a\n# T\nb'));
  check('renglones vacíos no hacen párrafos vacíos', hojaHTML('a\n\n\n\nb') === '<p>a</p><p>b</p>');
  check('**negrita** y _cursiva_', hojaHTML('x **n** _c_ y') === '<p>x <b>n</b> <i>c</i> y</p>', hojaHTML('x **n** _c_ y'));
  check('un guion bajo dentro de palabra no es cursiva', hojaHTML('a_b_c') === '<p>a_b_c</p>', hojaHTML('a_b_c'));
  check('\\r\\n se acepta', hojaHTML('a\r\nb') === '<p>a</p><p>b</p>');
  check('el número de párrafo del artículo va arriba',
    hojaHTML('1 En un mundo que suele desprestigiar la Biblia') === '<p><sup>1</sup> En un mundo que suele desprestigiar la Biblia</p>',
    hojaHTML('1 En un mundo que suele desprestigiar la Biblia'));
  check('...también antes de una comilla o un signo de abrir', /^<p><sup>2<\/sup> ¿Cómo/.test(hojaHTML('2 ¿Cómo podemos?')));
  check('...pero "2 personas" no es un párrafo', hojaHTML('2 personas') === '<p>2 personas</p>');
  check('...y también cuando el párrafo empieza con negrita, como "2 **Aprendamos textos bíblicos.**"',
    hojaHTML('2 **Aprendamos textos bíblicos.** No hay duda') === '<p><sup>2</sup> <b>Aprendamos textos bíblicos.</b> No hay duda</p>', hojaHTML('2 **Aprendamos textos bíblicos.** No hay duda'));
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
  check('Luc. 4:16-21 también con guion largo', hojaVersiculos('Luc. 4:16–18').join() === '17,18');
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
  check('un paréntesis que no es cita no marca versículos ni cita',
    hojaHTML('(ver recuadro) algo 2 Más') === '<p>(ver recuadro) algo 2 Más</p>', hojaHTML('(ver recuadro) algo 2 Más'));
  check('el párrafo del artículo no marca versículos aunque traiga números',
    (hojaHTML('4 Cuando un publicador le mostró 3 textos 5 Veces').match(/<sup>/g) || []).length === 1);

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
  check('los espacios de las orillas se van', ordenarHoja('  hola  \n\n') === 'hola\n\n');

  /* ══ lo pegado desde una página ══ */
  const html = '<h1>¿Defendemos la Palabra de Dios?</h1><p><sup>1</sup> En un mundo que suele <strong>desprestigiar </strong>la Biblia (<a href="https://wol.jw.org/x">2 Tim. 3:16</a>).</p>' +
    '<p><strong>Aprendamos textos bíblicos.</strong> No hay duda.</p><ul><li>uno</li><li>dos</li></ul><script>alert(1)</script><style>p{}</style><p>Fin<br>otro</p>';
  const conv = nodoAHoja(arbol(html));
  const ls = conv.split('\n').filter(Boolean);
  check('el <h1> es "# "', ls[0] === '# ¿Defendemos la Palabra de Dios?', ls[0]);
  check('el <sup> del párrafo queda como número al inicio, y el <strong> como ** sin el espacio dentro',
    ls[1] === '1 En un mundo que suele **desprestigiar** la Biblia (2 Tim. 3:16).', ls[1]);
  check('la negrita al inicio del párrafo', ls[2] === '**Aprendamos textos bíblicos.** No hay duda.', ls[2]);
  check('los <li> son "- "', ls[3] === '- uno' && ls[4] === '- dos', ls.slice(3, 5).join('|'));
  check('<script> y <style> desaparecen', conv.indexOf('alert') === -1 && conv.indexOf('p{}') === -1);
  check('entre punto y punto de la lista no queda renglón vacío', conv.indexOf('- uno\n- dos') !== -1, JSON.stringify(conv));
  check('<br> parte el renglón', ls[5] === 'Fin' && ls[6] === 'otro', ls.slice(5).join('|'));
  check('no quedan más de un renglón vacío seguido', !/\n{3}/.test(conv));
  check('<h2> y <h3> son "## ", <h4> es "### "', nodoAHoja(arbol('<h2>a</h2><h3>b</h3><h4>c</h4>')) === '## a\n\n## b\n\n### c', JSON.stringify(nodoAHoja(arbol('<h2>a</h2><h3>b</h3><h4>c</h4>'))));
  check('una negrita vacía no deja ****', nodoAHoja(arbol('<p>a<b> </b>b</p>')) === 'a b', JSON.stringify(nodoAHoja(arbol('<p>a<b> </b>b</p>'))));
  check('<em> es _cursiva_', nodoAHoja(arbol('<p>x <em>y</em> z</p>')) === 'x _y_ z');
  check('lo convertido pasa por Ordenar al pegar', /ins=ordenarHoja\(ins\)/.test(bloque('$("#hjText").addEventListener("paste"')));
  check('...y lo pegado como texto plano también', /if\(!ins\)ins=txt;/.test(bloque('$("#hjText").addEventListener("paste"')));
  check('un pegado que no trae nada deja al navegador hacer lo suyo', pegar(caja('abc', 1), '', '').prevented === false && pegar(caja('abc', 1), '', '').value === 'abc');
  let pg = pegar(caja('texto', 5), 'L1\nL2');
  check('varios renglones pegados al final van en renglones propios, con el cursor al final', pg.value === 'texto\nL1\nL2' && pg.sel === 11 && pg.prevented, JSON.stringify(pg));
  pg = pegar(caja('uno\ndos', 2), 'Párrafo 1\n(Juan 17:17) texto');
  check('...y en medio de un renglón también, ya ordenados', pg.value === 'un\n## Párrafo 1\n**(Juan 17:17)** texto\no\ndos', JSON.stringify(pg.value));
  pg = pegar(caja('dijo que', 5), ' Jehová ');
  check('una palabra pegada a media línea conserva sus espacios y no se ordena', pg.value === 'dijo  Jehová que' && pg.sel === 13, JSON.stringify(pg));
  pg = pegar(caja('dijo que', 5), '(Juan 17:17)');
  check('...ni se pone en negrita como si fuera renglón', pg.value === 'dijo (Juan 17:17)que', JSON.stringify(pg.value));
  pg = pegar(caja('', 0), '(Juan 17:17) texto');
  check('al inicio de un renglón sí se ordena aunque sea una sola línea', pg.value === '**(Juan 17:17)** texto', JSON.stringify(pg.value));
  pg = pegar(caja('a\n', 2), 'Párrafo 2');
  check('...también al inicio del segundo renglón', pg.value === 'a\n## Párrafo 2', JSON.stringify(pg.value));
  pg = pegar(caja('hola mundo', 5, 10), 'x\ny');
  check('con una selección, lo pegado la reemplaza', pg.value === 'hola \nx\ny', JSON.stringify(pg.value));
  pg = pegar(caja('dijo que', 5), 'x', '<b>negrita </b>');
  check('HTML de una sola frase a media línea usa el texto plano, con sus espacios', pg.value === 'dijo xque', JSON.stringify(pg.value));
  pg = pegar(caja('', 0), 'ignorado', '<h1>T</h1><p>a</p>');
  check('HTML de varios renglones se convierte', pg.value === '# T\n\na', JSON.stringify(pg.value));

  /* ══ la barra ══ */
  check('Título sobre un renglón lo pone y lo quita', lineas(caja('a', 0), '# ') === '# a' && lineas(caja('# a', 0), '# ') === 'a');
  check('Título sobre un subtítulo lo cambia', lineas(caja('## B', 1), '# ') === '# B');
  check('Lista sobre varios renglones seleccionados', lineas(caja('a\nb', 0, 3), '- ') === '- a\n- b');
  check('...y los renglones vacíos de la selección no reciben prefijo', lineas(caja('uno\n\ndos', 0, 8), '# ') === '# uno\n\n# dos', JSON.stringify(lineas(caja('uno\n\ndos', 0, 8), '# ')));
  check('...ni cuentan para decidir si se quita', lineas(caja('# uno\n\n# dos', 0, 12), '# ') === 'uno\n\ndos');
  check('Negrita envuelve la selección y la vuelve a quitar', negrita(caja('x y', 0, 3)) === '**x y**' && negrita(caja('**x y**', 0, 7)) === 'x y');
  check('Negrita sobre "**a** y **b**" no deja marcas desparejadas', negrita(caja('**a** y **b**', 0, 13)) === '**a y b**', negrita(caja('**a** y **b**', 0, 13)));
  check('Negrita sin selección no hace nada', negrita(caja('abc', 1)) === 'abc');

  /* ══ dónde está en la app ══ */
  const grupo = bloque('function renderTeamCard(');
  const fila = grupo.indexOf('id="tmHoja"');
  check('la fila "Hoja de notas" está en Opciones › Grupo', fila !== -1);
  check('...solo para el administrador', /\(me\.role==="admin"\?\s*'<button class="row" id="tmHoja"/.test(grupo));
  /* La rama entera, balanceada, y que termine en return antes de llegar a la fila. */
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
  check('la fila abre la hoja', /\$\("#tmHoja"\);if\(hj\)hj\.addEventListener\("click",openHoja\)/.test(grupo));
  check('la hoja es ancha en escritorio y tableta', /<div class="sheet wide" id="sh-hoja">/.test(src));
  check('la hoja está antes del script, para que ✕ y arrastrar se enganchen', src.indexOf('id="sh-hoja"') < src.indexOf('<script>\n(function(){'));
  check('el botón Editar solo sale al administrador', /me&&me\.role==="admin"\?'<button class="btn btn-p" id="hjEditBtn">/.test(take('hojaModo')));
  check('al cerrar sesión se va la hoja y el borrador', /hojaForget\(\);/.test(take('signOut')) && /removeItem\(HOJA_KEY\);localStorage\.removeItem\(HOJA_DRAFT\)/.test(take('hojaForget')));
  check('la hoja se dibuja siempre con hojaHTML, nunca con el texto tal cual',
    /\$\("#hjRead"\)\.innerHTML=hojaHTML\(hoja\.text\)/.test(take('hojaModo')) && /p\.innerHTML=hojaHTML\(\$\("#hjText"\)\.value\)/.test(take('hojaPreview')) &&
    (take('hojaModo') + take('hojaPreview') + take('openHoja')).split('innerHTML=').length === 5);
  check('el guardado en el aparato se valida al leerlo', /typeof j\.text==="string"\?j:null/.test(take('hojaCache')));
  check('cancelar con cambios pregunta antes, y con "No" se queda', /if\(v!==hoja\.text&&!confirm\([^)]*\)\)return;/.test(take('hojaCancelar')));
  check('un fallo al guardar deja el texto en la caja y rehabilita el botón', /b\.disabled=false;/.test(take('hojaGuardar')) && /\$\("#hjErr"\)\.textContent=e\.message;/.test(take('hojaGuardar')));
  check('si la sesión terminó al guardar, el borrador se vuelve a guardar (cerrar sesión lo borra)', /e\.status===401\)\{hojaDraftSet\(v\);/.test(take('hojaGuardar')));
  check('el borrador se guarda en el aparato mientras se escribe', /hojaDraftSet\(\$\("#hjText"\)\.value\)/.test(bloque('$("#hjText").addEventListener("input"')));
  check('...y el temporizador se cancela al cambiar de modo', /^function hojaModo\(editar,texto\)\{[\s\S]{0,200}clearTimeout\(hojaDraftT\);/.test(take('hojaModo')));
  check('al abrir, una versión más nueva del servidor redibuja la lectura', /else if\(cambio\)hojaModo\(false\);/.test(take('openHoja')));
  check('"sin conexión" solo cuando no hubo respuesta', /c&&e\.status===undefined\?"sin conexión/.test(take('openHoja')));
  check('con un borrador pendiente, la hoja abre en edición', /if\(typeof d==="string"\)hojaModo\(true,d\);else hojaModo\(false\);/.test(take('openHoja')));
  check('mientras se edita, una versión más nueva del servidor no pisa la caja', /if\(hojaEditing\)\{if\(cambio\)hojaNota=/.test(take('openHoja')));

  /* ══ CSS: dónde vive cada regla ══ */
  const css = src.slice(src.indexOf('<style>'), src.indexOf('</style>'));
  const iEsc = css.indexOf('/* ══ ESCRITORIO'), iTinta = css.indexOf('/* ══ TINTA'), iHoja = css.indexOf('/* ══ HOJA DE NOTAS');
  check('el CSS base de la hoja va antes de los bloques de escritorio y tinta', iHoja !== -1 && iHoja < iEsc && iEsc < iTinta);
  const desk = bloque('@media (min-width:1024px){');
  check('la vista previa al lado solo existe de 1024 en adelante',
    desk.indexOf('.hj-edit{display:grid;grid-template-columns:1fr 1fr') !== -1 && desk.indexOf('.hj-prev{display:block;}') !== -1);
  check('...y abajo de eso está escondida', css.slice(iHoja, iEsc).indexOf('.hj-prev{display:none;}') !== -1);
  const tinta = css.slice(iTinta);
  check('las reglas de tinta de la hoja cuelgan de body.eink', (tinta.match(/^[^\s/][^{]*\.hj-[^{]*\{/gm) || []).every(r => r.indexOf('body.eink') === 0) && tinta.indexOf('.hj-ref') !== -1);
  check('fuera del bloque de tinta ninguna regla usa body.eink con .hj-', !/body\.eink[^{]*\.hj-/.test(css.slice(0, iTinta)));
  check('no hay más cortes de ancho que 700 y 1024',
    (css.match(/@media \(min-width:\d+px\)/g) || []).every(m => m === '@media (min-width:700px)' || m === '@media (min-width:1024px)'));
  check('la letra se escala con una sola variable', /#sh-hoja\{--hj-f:17px;\}/.test(css) && /\.hj-doc\{font-size:var\(--hj-f,17px\)/.test(css) && !/\.hj-doc\{--hj-f/.test(css) && /style\.setProperty\("--hj-f",HOJA_TAM\[i\]\+"px"\)/.test(take('hojaFont')));

  console.log(fails ? `\n${fails} of ${checks} CHECKS FAILED` : `\nALL ${checks} CHECKS PASSED`);
  process.exit(fails ? 1 : 0);
})();
