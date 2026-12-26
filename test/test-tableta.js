/* Instalar la app en una tableta: la Onyx Boox Max 3.

   Una tableta de tinta electrónica de 13 pulgadas con Android 9. Tres cosas
   impedían usarla ahí, y ninguna se ve en un teléfono moderno:

   1. EL MOTOR VIEJO. Su navegador de fábrica es, con toda probabilidad, un
      Chromium 85. No conoce `inset` (87), `margin-inline` (87) ni `dvh` (108).
      Del primero colgaba el cascarón entero de la app: sin él, la app abría en
      blanco. Del tercero, el alto de todas las hojas.

      El respaldo es siempre el mismo: la declaración vieja PRIMERO y la moderna
      después. Donde se entiende la moderna gana por ir al final, y nada cambia.
      Aquí se comprueba que no quede ni una sin su respaldo, y que el orden sea
      ese: al revés, el respaldo le ganaría a la moderna en los teléfonos.

   2. LA ORIENTACIÓN. El manifiesto dice "portrait" y Chrome lo cumple: la app
      instalada se queda de pie aunque la tableta esté acostada. Poner "any" lo
      arreglaba y de paso dejaba girar la app instalada en TODOS los teléfonos.
      Por eso son dos manifiestos, y el de siempre no se toca.

   3. EL ANCHO. La página ve unos 754 px de pie: cae entre el corte de 700 y el
      de 1024, donde la app era una columna de 560 con un tercio de la pantalla
      en blanco. */

const fs = require('fs');
const path = require('path');
const ROOT = process.argv[2] || path.resolve(__dirname, '..');

let fails = 0, checks = 0;
const check = (label, cond, extra) => {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra !== undefined ? '  → ' + extra : ''}`);
  if (!cond) fails++;
};

const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const css = src.slice(src.indexOf('<style>'), src.indexOf('</style>'));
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

// ══ 1. el motor viejo ══════════════════════════════════════════════════
/* Se quitan los comentarios antes de buscar: varios explican justamente estas
   propiedades, y nombrarlas en un comentario no es usarlas. */
const cssLimpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
const usos = (re) => { const out = []; let m; while ((m = re.exec(cssLimpio))) out.push(m); return out; };

const insets = usos(/inset:(0|auto)/g);
check('se sigue usando inset (lo moderno no se quitó)', insets.length >= 5, insets.length + ' usos');
const sinRespaldo = insets.filter(m => {
  const v = m[1];
  return cssLimpio.slice(Math.max(0, m.index - 60), m.index) .indexOf(`top:${v};right:${v};bottom:${v};left:${v};`) === -1;
});
check('cada inset lleva ANTES sus cuatro orillas', sinRespaldo.length === 0,
  sinRespaldo.length ? 'sin respaldo cerca de: ' + cssLimpio.slice(sinRespaldo[0].index - 40, sinRespaldo[0].index + 12) : insets.length + ' de ' + insets.length);
check('y nunca después: ahí el respaldo le ganaría a lo moderno',
  !/inset:(0|auto);\s*top:/.test(cssLimpio));
check('el cascarón de la app tiene sus orillas',
  /#app\{position:fixed;top:0;right:0;bottom:0;left:0;inset:0;/.test(css),
  'sin ellas, en un motor anterior a Chrome 87 la app abre en blanco');
check('y cada vista también', /\.view\{position:absolute;top:0;right:0;bottom:0;left:0;inset:0;/.test(css));

/* dvh: en el CSS y en los estilos en línea de cada hoja. */
const todoDvh = []; { const re = /([a-z-]+):(\d+)dvh/g; let m; const limpio = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
  while ((m = re.exec(limpio))) todoDvh.push({ prop: m[1], n: m[2], antes: limpio.slice(Math.max(0, m.index - 40), m.index) }); }
check('las hojas siguen midiendo en dvh', todoDvh.length >= 10, todoDvh.length + ' usos');
const dvhSolos = todoDvh.filter(d => d.antes.indexOf(`${d.prop}:${d.n}vh;`) === -1);
check('cada dvh lleva ANTES el mismo alto en vh', dvhSolos.length === 0,
  dvhSolos.length ? dvhSolos.map(d => d.prop + ':' + d.n + 'dvh').join(', ') : todoDvh.length + ' de ' + todoDvh.length);
check('en el estilo en línea de cada hoja también, y en ese orden',
  (src.match(/style="(?:max-)?height:\d+vh;(?:max-)?height:\d+dvh"/g) || []).length === 9,
  (src.match(/style="(?:max-)?height:\d+vh;(?:max-)?height:\d+dvh"/g) || []).length + ' hojas');

check('margin-inline lleva antes sus dos márgenes',
  /margin-left:auto;margin-right:auto;margin-inline:auto/.test(css) &&
  (cssLimpio.match(/margin-inline/g) || []).length === 1);
check('no se coló ninguna otra propiedad lógica sin respaldo',
  !/padding-inline|margin-block|padding-block|inset-inline|inset-block/.test(cssLimpio));
check('la tarjeta sin mapa tiene un alto mínimo: aspect-ratio no existe antes de Chrome 88',
  /\.tc-nomap\{min-height:\d+px/.test(css));
check('una palabra larga se parte también antes de Chrome 80',
  /word-break:break-word;overflow-wrap:anywhere/.test(css));

/* env() guardado en una variable: en Chromium 66-68 la variable queda inválida
   y con ella cada calc() que la usa. El truco de "vieja primero" no sirve con
   variables —la segunda declaración siempre gana—, así que va con @supports. */
check('las orillas seguras empiezan en cero',
  /--safe-t:0px;\s*--safe-b:0px;/.test(css));
check('y env() solo entra donde existe',
  /@supports \(padding-top:env\(safe-area-inset-top\)\)\{\s*:root\{--safe-t:env\(safe-area-inset-top,0px\);--safe-b:env\(safe-area-inset-bottom,0px\);\}/.test(css));
check('el @supports va DESPUÉS del :root, o perdería contra él',
  css.indexOf('@supports (padding-top:env(') > css.indexOf('--safe-t:0px'));

/* El JavaScript no necesita nada: es ES5 salvo un escape, comprobado con un
   parser. Lo que sí: que arrancar no dependa de un almacenamiento que un
   navegador hecho sobre WebView puede traer apagado. */
check('arrancar no revienta si el almacenamiento está apagado',
  /try\{offlineMode=localStorage\.getItem\("tm_offline"\)==="1";\}catch\(e\)\{\}/.test(src));
check('ni apagar el modo sin conexión',
  /try\{localStorage\.setItem\("tm_offline",offlineMode\?"1":"0"\);\}catch\(e\)\{\}/.test(src));

// ══ 2. dos manifiestos ═════════════════════════════════════════════════
const telefono = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
const tableta = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest-tablet.webmanifest'), 'utf8'));
check('el manifiesto de los teléfonos sigue amarrado de pie', telefono.orientation === 'portrait',
  '"any" dejaría girar la app instalada en todos los teléfonos');
check('el de tabletas no trae orientación: sigue el giro del aparato', !('orientation' in tableta));
const sinOri = Object.assign({}, telefono); delete sinOri.orientation;
check('y en todo lo demás son idénticos', JSON.stringify(sinOri) === JSON.stringify(tableta),
  'mismo start_url y scope: es la misma app');
check('ninguno trae "id": cambiaría la identidad de las ya instaladas',
  !('id' in telefono) && !('id' in tableta));
['192x192', '512x512'].forEach(t => check(`icono de ${t} para poder instalar`,
  tableta.icons.some(i => i.sizes === t && i.type === 'image/png')));
check('los iconos existen de verdad',
  tableta.icons.every(i => fs.existsSync(path.join(ROOT, i.src))));
check('se muestra como app, sin barra del navegador', tableta.display === 'standalone');

check('el manifiesto se escoge justo después del enlace, antes de que el navegador lo pida',
  /<link rel="manifest" href="manifest\.webmanifest" id="mf">[\s\S]{0,500}?<script>if\(Math\.min\(screen\.width,screen\.height\)>=600\)document\.getElementById\("mf"\)\.href="manifest-tablet\.webmanifest";<\/script>/.test(src));
check('el HTML sigue apuntando al de teléfonos por defecto',
  /<link rel="manifest" href="manifest\.webmanifest"/.test(src),
  'si el script no corre, nadie cambia de manifiesto');
check('el service worker guarda los dos para abrir sin señal',
  /'\.\/manifest\.webmanifest', '\.\/manifest-tablet\.webmanifest'/.test(sw));
/* Un reintento de red aquí no es neutro: sin señal y recién publicada una
   versión, la copia del navegador puede pisar la página nueva. Se probó y se
   quitó. */
check('el refresco de la página no reintenta la red por su cuenta',
  !/\.catch\(\(\) => fetch\(req\)\)/.test(sw));

// ══ 3. el ancho ════════════════════════════════════════════════════════
const b700 = bloque('@media (min-width:700px){');
check('la tableta usa todo el ancho', /body\.tablet #app\{max-width:none;margin:0;box-shadow:none;\}/.test(b700));
check('las hojas miden 560 y no media pantalla', /body\.tablet \.sheet\{width:560px;\}/.test(b700));
check('y la de tarjetas se ensancha', /body\.tablet \.sheet\.wide\{width:calc\(100vw - 48px\);max-width:960px;\}/.test(b700),
  'sin esta regla, la de arriba le ganaría a la de escritorio y las encogería');
check('con las tarjetas en rejilla', /body\.tablet \.sheet\.wide \.tcards\{grid-template-columns:repeat\(auto-fill/.test(b700));
check('todo lo de tableta cuelga de la clase',
  (cssLimpio.match(/body\.tablet/g) || []).length === (b700.replace(/\/\*[\s\S]*?\*\//g, '').match(/body\.tablet/g) || []).length,
  'y vive dentro del corte de 700 que ya existía');
check('no se agregó ningún corte de tamaño',
  (src.match(/@media \(min-width:\d+px\)/g) || []).join(',') === '@media (min-width:700px),@media (min-width:1024px)');

/* Quién es tableta. Se mira la PANTALLA y no la ventana: en un motor viejo el
   teclado encoge la ventana y la distribución cambiaría a media escritura. */
const def = (src.match(/var isTablet=([\s\S]*?);\n/) || [])[1] || '';
const esTableta = (w, h, dedo) => new Function('screen', 'window',
  'return ' + def)({ width: w, height: h }, { matchMedia: q => ({ matches: /coarse/.test(q) ? dedo : !dedo }) });
check('una Boox Max 3 de pie (754x1006, dedo) es tableta', esTableta(754, 1006, true) === true);
check('y acostada también', esTableta(1006, 754, true) === true);
check('un teléfono NO', esTableta(375, 812, true) === false);
check('un teléfono acostado tampoco, aunque mida más de 700 de ancho', esTableta(812, 375, true) === false);
check('una computadora tampoco: su puntero es fino', esTableta(1440, 900, false) === false);
check('la clase se pone al arrancar', /if\(isTablet\)document\.body\.classList\.add\("tablet"\);/.test(src));

// ══ el renglón de instalar ═════════════════════════════════════════════
check('en una tableta el renglón de instalar sale sin esperar al navegador',
  /if\(isTablet&&!isIOS&&!isStandalone\)\{\s*\$\("#rowInstall"\)\.style\.display="flex";/.test(src),
  'el navegador de fábrica de la Boox no avisa nunca que se puede instalar');
check('con los pasos para Chrome', /Instalar app/.test(src) && /Agregar a la pantalla principal/.test(src));
check('y lo de activar Google Play en una Onyx Boox', /Onyx Boox/.test(src) && /Activar Google Play/.test(src));
check('en el teléfono el renglón sigue escondido hasta que el navegador lo ofrece',
  /id="rowInstall" style="display:none"/.test(src));
check('y su título de teléfono no cambió', /<span class="row-t">Instalar en el teléfono<\/span>/.test(src));

console.log(`\n${fails === 0 ? 'ALL ' + checks + ' CHECKS PASSED' : fails + ' of ' + checks + ' FAILED'}`);
process.exit(fails ? 1 : 0);
