/* El modo de tinta electrónica.

   La pantalla de una Onyx Boox es de 16 grises y lenta. Medido: el verde, el
   naranja, el rojo y el gris con que la app dice el estado de una casa salen
   todos del MISMO tono, y cada animación deja su fantasma.

   El modo es una clase, body.eink, y lo que más importa probar no es que se
   vea bien —eso se mira— sino las dos cosas que no se ven:

   1. QUE NO LLEGUE A UN TELÉFONO. Toda la congregación trabaja en teléfono y
      solo el administrador tiene la tableta. Cada regla del bloque tiene que
      colgar de la clase, y la clase no se puede poner sola en un teléfono: la
      primera versión de la adivinanza buscaba "Max 3" en el nombre del
      aparato, y eso también es un Xiaomi "Mi Max 3".

   2. QUE SE PUEDA APAGAR. Con ?tinta=1 en la dirección, apagar el modo desde
      Opciones no servía: la recarga volvía a leer la dirección y lo encendía
      otra vez. */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');

let fails = 0, checks = 0;
const check = (label, cond, extra) => {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra !== undefined ? '  → ' + extra : ''}`);
  if (!cond) fails++;
};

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

const cssTodo = src.slice(src.indexOf('<style>'), src.indexOf('</style>'));
const iTinta = cssTodo.indexOf('/* ══ TINTA');
const tinta = cssTodo.slice(iTinta).replace(/\/\*[\s\S]*?\*\//g, '');
const antes = cssTodo.slice(0, iTinta).replace(/\/\*[\s\S]*?\*\//g, '');

// ══ 1. nada de esto existe sin la clase ════════════════════════════════
const selectores = [];
tinta.replace(/([^{}]+)\{[^{}]*\}/g, (m, sel) => { sel.split(',').forEach(x => selectores.push(x.trim())); });
check('el bloque de tinta tiene reglas', selectores.length > 100, selectores.length + ' selectores');
const sueltos = selectores.filter(x => x && !/^body\.eink/.test(x));
check('TODOS los selectores cuelgan de body.eink', sueltos.length === 0, sueltos.slice(0, 3).join(' | '));
check('el bloque va al final de la hoja: nada después lo pisa',
  cssTodo.slice(iTinta).indexOf('@media') === -1 && iTinta > cssTodo.indexOf('prefers-reduced-motion'));
check('ninguna regla de antes menciona la clase', !/\.eink/.test(antes));
/* Las clases que el JavaScript agrega para que el bloque tenga de dónde
   agarrarse. Si una regla normal las usara, cambiarían los teléfonos. */
['p-never', 'p-recent', 'p-due', 'p-overdue', 'p-rv', 'tc-s-', 'me-dot', 'me-acc', 'terr-ctx'].forEach(c =>
  check(`fuera del bloque de tinta ninguna regla toca .${c}`, antes.indexOf('.' + c) === -1));
check('no se coló ningún corte de tamaño nuevo',
  (src.match(/@media \(min-width:\d+px\)/g) || []).join(',') === '@media (min-width:700px),@media (min-width:1024px)');
/* La tableta puede estar usando un motor de 2020. */
check('el bloque no usa nada que un motor viejo no entienda',
  !/inset:|dvh|aspect-ratio|margin-inline|:has\(|:is\(|:where\(|\bgap:/.test(tinta));

// ══ la paleta ══════════════════════════════════════════════════════════
const paleta = (tinta.match(/^\s*body\.eink\{([\s\S]*?)\}/) || [])[1] || '';
const tokens = {}; paleta.replace(/(--[a-z0-9-]+):([^;]+);/g, (m, k, v) => { tokens[k] = v.trim(); });
check('la paleta redefine los colores', Object.keys(tokens).length > 30, Object.keys(tokens).length + ' variables');
const colores = Object.keys(tokens).filter(k => !/^--shadow/.test(k));
check('y todos son negro, blanco o un gris de separación',
  colores.every(k => /^#(000|fff|ddd)$/.test(tokens[k])), colores.filter(k => !/^#(000|fff|ddd)$/.test(tokens[k])).join(','));
check('todo el texto es negro', ['--text', '--text-2', '--text-3'].every(k => tokens[k] === '#000'));
check('todos los bordes son negros', tokens['--border'] === '#000' && tokens['--border-strong'] === '#000');
/* Los colores de renglón los escoge el administrador y llegan del servidor;
   se escriben en <html>. Redeclararlos en body les gana. */
['--c-dnv', '--c-assigned', '--c-talked'].forEach(k =>
  check(`el color de renglón ${k} también se vuelve negro`, tokens[k] === '#000'));
check('las sombras suaves se vuelven filos', /0 0 0 1px #000/.test(tokens['--shadow-1']) && tokens['--shadow-3'] === 'none');
const raiz = (antes.match(/:root\{([\s\S]*?)\}/) || [])[1] || '';
const deRaiz = (raiz.match(/--[a-z0-9-]+(?=:)/g) || []).filter(k => !/safe|tabbar|^--r-|sheet-ease/.test(k));
const faltan = deRaiz.filter(k => !(k in tokens));
check('ningún color de la paleta normal se quedó sin su versión de tinta', faltan.length === 0, faltan.join(', '));

// ══ nada se mueve ══════════════════════════════════════════════════════
check('se apagan animaciones y transiciones, también en ::before y ::after',
  /body\.eink \*,body\.eink \*::before,body\.eink \*::after\{animation:none!important;transition:none!important;\}/.test(tinta));
check('el velo gris deja de pintarse, pero sigue ahí para cerrar al tocar',
  /body\.eink \.scrim\{background:transparent;\}/.test(tinta));
check('el toque se confirma con un filo', /body\.eink button:active\{outline:3px solid #000/.test(tinta));
check('y en un botón negro el filo es blanco', /body\.eink \.btn-p:active[\s\S]{0,200}\{outline-color:#fff;\}/.test(tinta),
  'el filo negro no se vería, y ya se le quitó todo lo demás');

// ══ la forma dice lo que decía el color ════════════════════════════════
check('el estado de la casa se dice con cinco formas distintas',
  /\.dot-recent[^{]*\{background:#000;\}/.test(tinta) &&
  /\.dot-due[^{]*\{background:linear-gradient/.test(tinta) &&
  /\.dot-overdue[^{]*\{[^}]*center\/100% 5px no-repeat,linear-gradient\(#000,#000\) center\/5px 100% no-repeat/.test(tinta) &&
  /\.dot-dnv\{background:#000;border-radius:0;\}/.test(tinta),
  'aro, lleno, mitad, cruz, cuadro');
/* Frente a la tableta el rombo (un cuadro girado) se confundía con el cuadro
   de No visitar: ahora es una cruz gruesa, y nada del bloque gira 45 grados. */
check('la atrasada es una cruz, en la lista y en el mapa; ya no hay rombos',
  !/rotate\(45deg\)/.test(tinta) && /\.house-pin\.p-overdue>div\{border:0!important;border-radius:0!important;\s*background:linear-gradient/.test(tinta));
check('una revisita atrasada sigue llevando el doble aro: la cruz va adentro',
  /\.house-pin\.p-overdue\.p-rv>div\{border-radius:50%!important;/.test(tinta) &&
  tinta.indexOf('.house-pin.p-rv>div{box-shadow') > tinta.indexOf('.house-pin.p-overdue.p-rv>div'));
check('los filtros llevan las mismas formas: son la leyenda',
  ['recent', 'due', 'overdue'].every(f => tinta.indexOf('.chip[data-f="' + f + '"] .cdot') !== -1));
check('las tres franjas de renglón se distinguen por su dibujo',
  /\.house\.t-dnv\{border-left:10px solid/.test(tinta) && /\.house\.t-assigned\{border-left:6px double/.test(tinta) &&
  /\.house\.t-talked\{border-left:5px dotted/.test(tinta));
check('lo elegido va invertido', /\.tab\[aria-selected="true"\][\s\S]{0,160}\{background:#000;color:#fff;/.test(tinta));
/* Negro sobre negro: lo que la paleta nueva habría escondido. */
check('"Deshacer" no queda negro sobre negro', /body\.eink #toast \.undo\{color:#fff;\}/.test(tinta));
check('ni el botón de agregar sobre una franja de No visitar',
  /body\.eink #fab\{box-shadow:0 0 0 3px #fff,0 0 0 5px #000;\}/.test(tinta));
check('una revisita en el mapa lleva doble aro, también si es reciente',
  /\.house-pin\.p-recent>div\{background:#000!important;box-shadow:0 0 0 1\.5px #fff!important;\}/.test(tinta) &&
  tinta.indexOf('.house-pin.p-rv>div') > tinta.indexOf('.house-pin.p-recent>div'),
  'la regla de revisita va después y le gana');

/* Lo que encontró la revisión regla por regla. */
check('un botón apagado es hueco con orilla de rayas, no un gris al 50%',
  /body\.eink \.btn\[disabled\],body\.eink #drawBar button:disabled,body\.eink #ptt\[disabled\]\{opacity:1;background:#fff;color:#000;border:2px dashed #000;/.test(tinta),
  'cada guardado hacía parpadear el botón a gris y de vuelta');
check('en el bloque no queda ninguna transparencia a medias',
  !/opacity:(0?\.\d+)/.test(tinta.replace(/fill-opacity|stroke-opacity/g, 'x')), (tinta.match(/[^{}]*\{[^}]*[^-]opacity:0?\.\d[^}]*\}/) || [''])[0].slice(0, 80));
check('el número de casas no se pega al del territorio', /body\.eink \.scope-btn \.count\{border:1\.5px solid #000;\}/.test(tinta));
check('el nombre del territorio lleva halo, no un recuadro que tape alfileres',
  /body\.eink \.terr-label\{color:#000;text-shadow:/.test(tinta) && !/body\.eink \.terr-label\{[^}]*background/.test(tinta));
check('las hojas no se arrastran: sin agarradera', /body\.eink \.sheet \.grab\{display:none;\}/.test(tinta));
check('y todas tienen su X para cerrar',
  (src.match(/<div class="grab" data-drag><\/div>/g) || []).length > 0 &&
  src.split('<div class="grab" data-drag></div>').slice(1).every(t => /class="x-btn"|data-close/.test(t.slice(0, 600))));

// ══ 2. quién pone la clase ═════════════════════════════════════════════
const guess = (ua, mm) => {
  const c = { navigator: { userAgent: ua }, window: { matchMedia: q => ({ matches: !!(mm && mm.test(q)) }) } };
  vm.createContext(c); vm.runInContext(take('einkModel') + take('einkGuess'), c); return c.einkGuess();
};
check('la Boox Max 3 se reconoce por su nombre exacto',
  guess('Mozilla/5.0 (Linux; Android 9; Max3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/85.0.4178.0 Safari/537.36') === true);
check('y también con el número de compilación',
  guess('Mozilla/5.0 (Linux; Android 9; Max3 Build/2020-09-21) AppleWebKit/537.36 Chrome/85.0.4178.0 Safari/537.36') === true);
[['un Xiaomi Mi Max 3', 'Mozilla/5.0 (Linux; Android 10; MI MAX 3) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'],
 ['un Xiaomi Mi Max 3 con compilación', 'Mozilla/5.0 (Linux; Android 9; Mi Max 3 Build/PKQ1) AppleWebKit/537.36 Chrome/99 Mobile Safari/537.36'],
 ['un Chrome moderno, que ya no dice el modelo', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/138.0.0.0 Mobile Safari/537.36'],
 ['un iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'],
 ['un iPhone 15 Pro Max', 'Mozilla/5.0 (iPhone15,3; iPhone 15 Pro Max) AppleWebKit/605.1.15 Safari/604.1'],
 ['un teléfono Onyx-no-sé-qué', 'Mozilla/5.0 (Linux; Android 12; ONYX BOOX Palma) AppleWebKit/537.36 Chrome/85 Mobile Safari/537.36'],
 ['una computadora', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36'],
 ['un agente vacío', ''],
].forEach(([quien, ua]) => check(`NO se enciende sola en ${quien}`, guess(ua) === false));
check('una pantalla que se declara monocromática sí la enciende', guess('x', /monochrome/) === true);
check('una que se declara lenta también', guess('x', /update:slow/) === true);
const sinMM = { navigator: { userAgent: 'x' }, window: {} };
vm.createContext(sinMM); vm.runInContext(take('einkModel') + take('einkGuess'), sinMM);
check('sin matchMedia no revienta', sinMM.einkGuess() === false);

/* Lo que manda es el ajuste; adivinar solo vale mientras nadie haya escogido. */
const decide = (pref, adivina, grande = true, url = null) => {
  const linea = (src.match(/var eink=([^;]+);/) || [])[1];
  return new Function('einkPref', 'einkGuess', 'einkBig', 'einkUrl', 'return ' + linea)(() => pref, () => adivina, grande, url);
};
check('encendida a mano: encendida', decide('1', false) === true);
check('APAGADA a mano gana a la adivinanza', decide('0', true) === false,
  'si no, en la tableta no habría manera de apagarla');
check('sin escoger, vale la adivinanza', decide(null, true) === true && decide(null, false) === false);
/* Un iPhone con el filtro de grises de accesibilidad se declara monocromático
   (WebKit lo saca de UIAccessibilityIsGrayscaleEnabled), y existe un teléfono
   que se llama, tal cual, "Max3". */
check('en un TELÉFONO no se adivina nunca', decide(null, true, false) === false &&
  /var einkBig=Math\.min\(screen\.width,screen\.height\)>=600;/.test(src),
  'un iPhone con filtro de grises se habría puesto solo en blanco y negro');
check('pero encendida a mano sí vale en un teléfono', decide('1', false, false) === true);
check('la dirección manda en esta carga aunque no se haya podido guardar',
  decide(null, false, false, '1') === true && decide('1', true, true, '0') === false);
check('la adivinanza por nombre de aparato se guarda; la del filtro de grises no',
  /if\(eink&&einkBig&&einkPref\(\)===null&&einkModel\(\)\)\{try\{localStorage\.setItem\(EINK_KEY,"1"\);\}catch\(e\)\{\}\}/.test(src),
  'el aparato no cambia; un filtro sí');
/* El guion grande va al final de la página: la clase llegaría después de que
   la tableta pintara todo a color. */
/* El guion del principio pone la clase por lo guardado; si la dirección dice
   ?tinta=0, el que decide tiene que QUITARLA. Con "add" se quedaba puesta:
   pantalla en blanco y negro, Opciones diciendo "Apagada", y tocar el renglón
   la volvía a encender. */
const clase = (guardado, url) => {
  const puestas = { eink: guardado === '1' };   // lo que dejó el guion del principio
  const c = { eink: url !== null ? url === '1' : guardado === '1',
    document: { body: { classList: { add: k => { puestas[k] = true; }, toggle: (k, v) => { puestas[k] = !!v; } } } } };
  vm.createContext(c);
  const decide = src.slice(src.indexOf('var eink='));   // la del guion grande, no la del principio
  vm.runInContext((decide.match(/(?:if\(eink\))?document\.body\.classList\.(?:add|toggle)\("eink"[^;]*;/) || [''])[0], c);
  return puestas.eink;
};
check('?tinta=0 con el modo guardado lo quita de verdad, en esa misma carga', clase('1', '0') === false);
check('guardado y sin parámetro, sigue puesto', clase('1', null) === true);
check('y ?tinta=1 sin nada guardado lo pone', clase(null, '1') === true);
const temprano = src.slice(src.indexOf('<body>'), src.indexOf('<div', src.indexOf('<body>')));
check('lo ya escogido se aplica antes de pintar nada',
  /<script>try\{if\(localStorage\.getItem\("tm_tinta"\)==="1"\)document\.body\.classList\.add\("eink"\);\}catch\(e\)\{\}<\/script>/.test(temprano));

/* Chrome moderno hay que preguntarle el modelo. Si es la tableta se guarda y
   se recarga UNA vez. */
const uach = src.slice(src.indexOf('getHighEntropyValues(["model"])'), src.indexOf('function toggleEink'));
check('el modelo se compara exacto, no por pedazos', /if\(!d\|\|d\.model!=="Max3"\)return;/.test(uach));
check('y no recarga si el guardado no quedó: recargaría sin fin',
  /if\(einkPref\(\)!=="1"\)return;\s*location\.reload\(\);/.test(uach));
check('ese camino solo corre si nadie ha escogido y no está ya encendida',
  /if\(!eink&&einkBig&&einkPref\(\)===null&&navigator\.userAgentData/.test(src),
  'y nunca en un teléfono: ni siquiera le pregunta el modelo');

// ── ?tinta= se consume ──────────────────────────────────────────────────
const iife = (src.match(/var einkUrl=\(function\(\)\{[\s\S]*?\}\)\(\);/) || [''])[0];
const visita = (search, falla) => {
  const st = {}; let url = null;
  const c = {
    EINK_KEY: 'tm_tinta',
    location: { search, pathname: '/territory-manager/', hash: '' },
    localStorage: { setItem: (k, v) => { if (falla === 'lanza') throw new Error('x'); if (!falla) st[k] = v; } },
    einkPref: () => (st.tm_tinta === undefined ? null : st.tm_tinta),
    history: { replaceState: (a, b, u) => { url = u; } },
  };
  vm.createContext(c); vm.runInContext(iife, c);
  return { guardado: st.tm_tinta, url, vale: c.einkUrl };
};
check('?tinta=1 enciende', visita('?tinta=1').guardado === '1' && visita('?tinta=1').vale === '1');
check('?tinta=0 apaga', visita('?tinta=0').guardado === '0' && visita('?tinta=0').vale === '0');
check('y se QUITA de la dirección', visita('?tinta=1').url === '/territory-manager/', visita('?tinta=1').url);
check('sin llevarse los demás parámetros',
  visita('?g=ABC123&tinta=1').url === '/territory-manager/?g=ABC123' &&
  visita('?tinta=1&g=ABC123').url === '/territory-manager/?g=ABC123',
  visita('?g=ABC123&tinta=1').url + '  ' + visita('?tinta=1&g=ABC123').url);
check('sin el parámetro no toca nada',
  visita('?g=ABC123').guardado === undefined && visita('?g=ABC123').url === null && visita('?g=ABC123').vale === null);
check('"tinta" dentro de otro parámetro no cuenta', visita('?mitinta=1').guardado === undefined);
/* Leer "?tinta=10" como un 1 y luego no poder quitarlo dejaba la trampa otra
   vez: cada recarga lo volvía a encender. */
check('lo que no es exactamente 0 o 1 no se lee', visita('?tinta=10').vale === null && visita('?tinta=1x&g=A').guardado === undefined);
['lanza', 'calla'].forEach(f => {
  const v = visita('?tinta=1', f);
  check(`si el navegador no deja guardar (${f}), la puerta abre igual: vale para esta carga`, v.vale === '1');
  check(`y entonces NO se quita de la dirección (${f})`, v.url === null, 'quitarla dejaría la puerta sin abrir nunca');
});

// ── el ajuste ───────────────────────────────────────────────────────────
const toca = (eink, opciones) => {
  const st = { tm_tinta: eink ? '1' : null }; const hecho = [];
  const c = {
    EINK_KEY: 'tm_tinta', eink,
    localStorage: { setItem: (k, v) => { if (opciones && opciones.lanza) throw new Error('x'); if (!(opciones && opciones.noGuarda)) st[k] = v; } },
    einkPref: () => st.tm_tinta,
    toast: (t) => hecho.push('toast:' + t),
    location: { reload: () => hecho.push('recarga') },
  };
  vm.createContext(c); vm.runInContext(take('toggleEink'), c); c.toggleEink();
  return { st: st.tm_tinta, hecho };
};
check('tocar el ajuste la enciende y recarga', toca(false).st === '1' && toca(false).hecho.join() === 'recarga',
  'el mapa lee el modo una sola vez, al crearse');
check('tocarlo otra vez la apaga', toca(true).st === '0' && toca(true).hecho.join() === 'recarga');
check('si no se puede guardar, lo dice y NO recarga',
  toca(false, { lanza: true }).hecho.join() === 'toast:No se pudo guardar');
check('y si el guardado no queda, tampoco', toca(false, { noGuarda: true }).hecho.join() === 'toast:No se pudo guardar');

check('el renglón nace escondido', /id="rowEink" style="display:none"/.test(src));
check('y solo se ofrece en pantallas grandes, o si ya está encendida',
  /if\(eink\|\|Math\.min\(screen\.width,screen\.height\)>=600\)re\.style\.display="";/.test(src),
  'en los teléfonos no aparece nada nuevo, y encendida siempre se puede apagar');

// ══ el mapa ════════════════════════════════════════════════════════════
const im = take('initMap');
check('sin el modo, el mapa se crea con las mismas opciones de siempre',
  /var mo=\{zoomControl:false,attributionControl:false\};/.test(im) && /map=L\.map\("map",mo\)/.test(im));
check('las animaciones se apagan solo en tinta',
  /if\(eink\)\{\s*mo\.fadeAnimation=false;mo\.zoomAnimation=false;mo\.markerZoomAnimation=false;\s*mo\.inertia=false;mo\.bounceAtZoomLimits=false;\s*\}/.test(im));
check('y el deslizado también, solo en tinta', /if\(eink\)\{\s*var panBy0=map\.panBy;/.test(im));
check('los mosaicos se actualizan al acercar como siempre, salvo en tinta', /updateWhenZooming:!eink/.test(im));
check('el alfiler conserva su clase y agrega la de su estado',
  /L\.divIcon\(\{className:"house-pin"\+" p-"\+st\+\(rv\?" p-rv":""\)/.test(take('pinIcon')));
check('el estilo en línea del alfiler no cambió',
  /background:'\+c\+\s*\n?\s*';border:3px solid '\+\(rv\?"#6941C6":"#fff"\)/.test(take('pinIcon')));
check('el territorio de contexto lleva su clase; el activo no',
  /className:\(guia\|\|active\)\?null:"terr-ctx"/.test(take('drawBounds')));
/* Mi posición. La lectura que llega dentro de los diez segundos se APLAZA,
   no se tira: la primera suele ser burda y la buena llega un segundo después,
   y una tableta quieta (no tiene GPS, se ubica por wifi) puede no recibir otra. */
const posicion = (eink) => {
  const hechos = []; let reloj = 1e6, alarma = null, cb = null;
  const capa = n => { const o = { addTo() { hechos.push('crea ' + n); return o; },
    setLatLng(ll) { hechos.push(n + ' a ' + ll[0]); return o; }, setRadius() { return o; } }; return o; };
  const c = { eink, mapReady: true, meWatch: null, meMarker: null, meAccuracy: null, meLast: 0, mePend: null, meTimer: null,
    Date: { now: () => reloj },
    setTimeout: (f, ms) => { alarma = { f, ms }; return 7; }, clearTimeout: () => { alarma = null; hechos.push('cancela'); },
    navigator: { geolocation: { watchPosition: f => { cb = f; return 3; }, clearWatch: () => hechos.push('deja de mirar') } },
    L: { circle: () => capa('radio'), circleMarker: (ll, o) => { hechos.push('clase ' + o.className); return capa('punto'); } },
    map: { setView() { hechos.push('centra'); }, getZoom: () => 14 } };
  vm.createContext(c);
  vm.runInContext('var meWatch=null,meMarker=null,meAccuracy=null,meLast=0,mePend=null,meTimer=null;' +
    take('startMeWatch') + take('stopMeWatch'), c);
  c.startMeWatch();
  return { c, hechos, llega: (lat) => cb({ coords: { latitude: lat, longitude: 0, accuracy: 9 } }),
    pasan: ms => { reloj += ms; }, suena: () => { const a = alarma; alarma = null; if (a) a.f(); return a; }, alarma: () => alarma };
};
let g = posicion(true);
g.llega(1);
check('la primera lectura crea el punto y centra el mapa, también en tinta',
  g.hechos.join() === 'crea radio,clase me-dot,crea punto,centra', g.hechos.join());
g.hechos.length = 0; g.pasan(2000); g.llega(2);
check('en tinta, la que llega a los dos segundos no se pinta todavía', g.hechos.length === 0 && g.alarma() && g.alarma().ms === 8000,
  g.alarma() && g.alarma().ms + ' ms de espera');
g.pasan(1000); g.llega(3);
check('y la siguiente no arma otra alarma', g.hechos.length === 0 && g.alarma().ms === 8000);
g.pasan(7000); g.suena();
check('al cumplirse el plazo se pinta la ÚLTIMA que llegó: no se pierde', g.hechos.join() === 'punto a 3,radio a 3', g.hechos.join());
g.hechos.length = 0; g.pasan(11000); g.llega(4);
check('pasados diez segundos se pinta en el acto', g.hechos.join() === 'punto a 4,radio a 4' && !g.alarma());
g.hechos.length = 0; g.pasan(1000); g.llega(5); g.c.stopMeWatch();
check('al dejar de mirar se cancela la alarma pendiente',
  g.hechos.join() === 'cancela,deja de mirar' && !g.alarma() && vm.runInContext('mePend', g.c) === null, g.hechos.join());
/* La alarma puede sonar tarde (la tableta es lenta). Si mientras tanto llegó
   una lectura más nueva y ya se pintó, la vieja no debe pintarse encima. */
g = posicion(true);
g.llega(1); g.pasan(2000); g.llega(2); g.pasan(9000); g.hechos.length = 0; g.llega(3);
check('una lectura nueva cancela la que estaba aplazada', g.hechos.join() === 'cancela,punto a 3,radio a 3' && !g.alarma(), g.hechos.join());
check('el círculo de precisión lleva su clase: no es un límite de territorio',
  /interactive:false,className:"me-acc"\}/.test(take('startMeWatch')) && /path\.me-acc\{stroke-width:1;stroke-dasharray:1 5;\}/.test(tinta));
g = posicion(false);
g.llega(1); g.hechos.length = 0; g.pasan(500); g.llega(2); g.pasan(500); g.llega(3);
check('en un teléfono cada lectura se pinta al momento, como siempre',
  g.hechos.join() === 'punto a 2,radio a 2,punto a 3,radio a 3' && !g.alarma(), g.hechos.join());

// ── los compañeros: no rehacer un icono que no cambió ───────────────────
const hechos = [];
const marcador = () => { const m = { _i: 0,
  setLatLng(ll) { hechos.push('mueve'); return m; }, setIcon() { hechos.push('icono'); m._i++; return m; },
  addTo() { hechos.push('nuevo'); return m; } }; return m; };
const cm = { mapReady: true, mateMarkers: {}, esc: x => String(x), initials: x => String(x)[0],
  L: { divIcon: o => o, marker: () => marcador() }, map: { removeLayer() { hechos.push('quita'); } } };
vm.createContext(cm); vm.runInContext(take('drawMates'), cm);
cm.drawMates({ people: [{ userId: 'u2', name: 'Ilmy', lat: 1, lng: 1 }] });
check('una persona nueva recibe su marcador', hechos.join() === 'nuevo', hechos.join());
hechos.length = 0;
cm.drawMates({ people: [{ userId: 'u2', name: 'Ilmy', lat: 2, lng: 2 }] });
check('si no cambió de nombre, solo se mueve: no se rehace el icono', hechos.join() === 'mueve', hechos.join());
hechos.length = 0;
cm.drawMates({ people: [{ userId: 'u2', name: 'Ilmy B.', lat: 2, lng: 2 }] });
check('si cambió de nombre, sí', hechos.join() === 'mueve,icono', hechos.join());
hechos.length = 0;
cm.drawMates({ people: [] });
check('quien ya no está se quita', hechos.join() === 'quita' && !cm.mateMarkers.u2);
hechos.length = 0;
cm.drawMates({ people: [{ userId: 'u2', name: 'Ilmy B.', lat: 3, lng: 3 }] });
check('y si vuelve, recibe un marcador nuevo', hechos.join() === 'nuevo', hechos.join());

console.log(`\n${fails === 0 ? 'ALL ' + checks + ' CHECKS PASSED' : fails + ' of ' + checks + ' FAILED'}`);
process.exit(fails ? 1 : 0);
