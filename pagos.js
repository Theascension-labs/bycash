// ByCash: recibe del atajo lo que pagas con el iPhone y se lo pasa a la app ByCash de este mismo iPhone.
// Primero lo guarda aquí y luego lo manda, cifrado, por el sistema de avisos de Apple. Solo la app puede abrirlo.
// Si no hay cobertura, el pago espera aquí y sale con el siguiente. En tu iCloud quedan los pagos y las copias que pide la app.
// Lo descarga y lo pone en marcha el código que se pega en Scriptable (instalador.js), que le da las «llaves» de tu app.
const WEB = 'https://bycash.theascension-group.com/';
const VERSION = '2.4';
// Solo en las pruebas: dirección a la que se cuenta por qué paso va y qué error sale. Nunca lleva gastos. En lo publicado va vacía.
const DIAGNOSTICO = '';
async function paso(t) {
  if (!DIAGNOSTICO) return;
  try {
    const r = new Request(DIAGNOSTICO + '?p=' + encodeURIComponent(VERSION + ' · ' + String(t).slice(0, 600)));
    r.timeoutInterval = 5;
    await r.loadString();
  } catch (e) { /* si no llega, da igual */ }
}
// Manda un aviso cifrado a la app ByCash de este mismo iPhone, por el sistema de avisos de Apple (Web Push).
// Scriptable no trae criptografía: aquí va lo justo, en JavaScript puro. Es el estándar RFC 8291 (cifrado) y RFC 8292 (firma).
// Lo que sale del iPhone solo lo puede abrir la app: Apple lo reparte sin poder leerlo. Se comprueba contra la criptografía de Node en pruebas-empujon.mjs.
function crearEmpujon(azar) { // azar(n): n bytes al azar, de calidad
  const nb = (n) => new Uint8Array(n);
  const junta = (...t) => { const r = nb(t.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of t) { r.set(x, i); i += x.length; } return r; };
  const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const b64 = (b, url) => {
    const A = LETRAS + (url ? '-_' : '+/'); let s = '';
    for (let i = 0; i < b.length; i += 3) { const v = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0); s += A[v >> 18] + A[(v >> 12) & 63] + (i + 1 < b.length ? A[(v >> 6) & 63] : url ? '' : '=') + (i + 2 < b.length ? A[v & 63] : url ? '' : '='); }
    return s;
  };
  const deB64 = (s) => { const r = []; let v = 0, n = 0; for (const c of s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')) { v = (v << 6) | (LETRAS + '+/').indexOf(c); n += 6; if (n >= 8) { n -= 8; r.push((v >> n) & 255); v &= (1 << n) - 1; } } return Uint8Array.from(r); };
  const utf8 = (s) => { const r = []; for (const c of String(s)) { const p = c.codePointAt(0); if (p < 128) r.push(p); else if (p < 2048) r.push(192 | (p >> 6), 128 | (p & 63)); else if (p < 65536) r.push(224 | (p >> 12), 128 | ((p >> 6) & 63), 128 | (p & 63)); else r.push(240 | (p >> 18), 128 | ((p >> 12) & 63), 128 | ((p >> 6) & 63), 128 | (p & 63)); } return Uint8Array.from(r); };

  // ── SHA-256, HMAC y HKDF ──
  const K = [], H0 = [];
  { const raiz = (x, e) => { const f = Math.pow(x, e); return ((f - Math.floor(f)) * 4294967296) | 0; }; for (let p = 2; K.length < 64; p++) { let primo = true; for (let d = 2; d * d <= p; d++) if (p % d === 0) { primo = false; break; } if (primo) { if (H0.length < 8) H0.push(raiz(p, 1 / 2)); K.push(raiz(p, 1 / 3)); } } }
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  function sha256(m) {
    const h = H0.slice(), n = m.length, t = nb((((n + 8) >> 6) + 1) << 6), w = new Int32Array(64);
    t.set(m); t[n] = 128; for (let i = 0, b = n * 8; i < 6; i++) { t[t.length - 1 - i] = b % 256; b = Math.floor(b / 256); }
    for (let i = 0; i < t.length; i += 64) {
      for (let j = 0; j < 16; j++) w[j] = (t[i + j * 4] << 24) | (t[i + j * 4 + 1] << 16) | (t[i + j * 4 + 2] << 8) | t[i + j * 4 + 3];
      for (let j = 16; j < 64; j++) { const a = w[j - 15], b = w[j - 2]; w[j] = (w[j - 16] + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[j - 7] + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10))) | 0; }
      let [a, b, c, d, e, f, g, k] = h;
      for (let j = 0; j < 64; j++) {
        const x = (k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0, y = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d + x) | 0; d = c; c = b; b = a; a = (x + y) | 0;
      }
      [a, b, c, d, e, f, g, k].forEach((v, j) => { h[j] = (h[j] + v) | 0; });
    }
    const r = nb(32); h.forEach((v, j) => { r[j * 4] = v >>> 24; r[j * 4 + 1] = v >>> 16; r[j * 4 + 2] = v >>> 8; r[j * 4 + 3] = v; }); return r;
  }
  function hmac(k, m) { const l = nb(64); l.set(k.length > 64 ? sha256(k) : k); return sha256(junta(l.map((x) => x ^ 0x5c), sha256(junta(l.map((x) => x ^ 0x36), m)))); }
  const hkdf = (sal, clave, info, n) => hmac(hmac(sal, clave), junta(info, [1])).slice(0, n);

  // ── AES-128 en modo GCM ──
  const S = nb(256);
  { let p = 1, q = 1; do { p = (p ^ (p << 1) ^ (p & 128 ? 0x11b : 0)) & 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4)); S[p] = (x ^ 0x63) & 255; } while (p !== 1); S[0] = 0x63; }
  const x2 = (a) => ((a << 1) ^ (a & 128 ? 0x1b : 0)) & 255;
  function llavesAes(k) { const w = nb(176); w.set(k); let r = 1; for (let i = 16; i < 176; i += 4) { let t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]]; if (i % 16 === 0) { t = [S[t[1]] ^ r, S[t[2]], S[t[3]], S[t[0]]]; r = x2(r); } for (let j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j]; } return w; }
  function bloque(w, e) {
    let s = nb(16); for (let i = 0; i < 16; i++) s[i] = e[i] ^ w[i];
    for (let v = 1; v <= 10; v++) {
      const t = nb(16); for (let c = 0; c < 4; c++) for (let f = 0; f < 4; f++) t[c * 4 + f] = S[s[((c + f) % 4) * 4 + f]];
      if (v < 10) for (let c = 0; c < 16; c += 4) { const [a, b, d, g] = [t[c], t[c + 1], t[c + 2], t[c + 3]], x = a ^ b ^ d ^ g; t[c] = a ^ x ^ x2(a ^ b); t[c + 1] = b ^ x ^ x2(b ^ d); t[c + 2] = d ^ x ^ x2(d ^ g); t[c + 3] = g ^ x ^ x2(g ^ a); }
      for (let i = 0; i < 16; i++) t[i] ^= w[v * 16 + i]; s = t;
    }
    return s;
  }
  function gcm(clave, iv, claro) {
    const w = llavesAes(clave), H = bloque(w, nb(16)), J = junta(iv, [0, 0, 0, 1]), sale = nb(claro.length);
    for (let i = 0, c = 2; i < claro.length; i += 16, c++) { const b = J.slice(); b[12] = c >>> 24; b[13] = c >>> 16; b[14] = c >>> 8; b[15] = c; const k = bloque(w, b); for (let j = 0; j < 16 && i + j < claro.length; j++) sale[i + j] = claro[i + j] ^ k[j]; }
    const pal = (b, i) => (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3], h = [0, 4, 8, 12].map((i) => pal(H, i)); let y = [0, 0, 0, 0];
    const suma = (b, i) => { y = y.map((v, j) => v ^ pal(b, i + j * 4)); let [z0, z1, z2, z3] = [0, 0, 0, 0], [a, d, e, f] = h; for (let j = 0; j < 128; j++) { if ((y[j >> 5] >>> (31 - (j & 31))) & 1) { z0 ^= a; z1 ^= d; z2 ^= e; z3 ^= f; } const u = f & 1; f = (f >>> 1) | (e << 31); e = (e >>> 1) | (d << 31); d = (d >>> 1) | (a << 31); a = (a >>> 1) ^ (u ? 0xe1000000 : 0); } y = [z0, z1, z2, z3]; };
    const relleno = nb(Math.ceil(sale.length / 16) * 16); relleno.set(sale); for (let i = 0; i < relleno.length; i += 16) suma(relleno, i);
    const largo = nb(16), bits = sale.length * 8; largo[12] = bits >>> 24; largo[13] = bits >>> 16; largo[14] = bits >>> 8; largo[15] = bits; suma(largo, 0);
    const sello = bloque(w, J); y.forEach((v, j) => { for (let i = 0; i < 4; i++) sello[j * 4 + i] ^= v >>> (24 - i * 8); });
    return junta(sale, sello);
  }

  // ── La curva P-256 ──
  const P = (1n << 256n) - (1n << 224n) + (1n << 192n) + (1n << 96n) - 1n, N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n, B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
  const G = [0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n];
  const mod = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
  const inverso = (a, m) => { let [r, s, x, y] = [mod(a, m), m, 1n, 0n]; while (r > 1n) { const q = s / r; [r, s] = [s - q * r, r]; [x, y] = [y - q * x, x]; } return mod(x, m); };
  const aNumero = (b) => { let r = 0n; for (const x of b) r = (r << 8n) | BigInt(x); return r; };
  const aBytes = (v) => { const r = nb(32); for (let i = 31; i >= 0; i--) { r[i] = Number(v & 255n); v >>= 8n; } return r; };
  function doble([X, Y, Z]) { if (!Z) return [0n, 1n, 0n]; const d = Z * Z % P, g = Y * Y % P, b = X * g % P, a = 3n * (X - d) * (X + d) % P, x = mod(a * a - 8n * b, P); return [x, mod(a * (4n * b - x) - 8n * g * g, P), mod(2n * Y * Z, P)]; }
  function sumar(p, q) {
    if (!p[2]) return q; if (!q[2]) return p;
    const a = p[2] * p[2] % P, b = q[2] * q[2] % P, u = p[0] * b % P, v = q[0] * a % P, s = p[1] * b % P * q[2] % P, t = q[1] * a % P * p[2] % P, h = mod(v - u, P), r = mod(t - s, P);
    if (!h) return r ? [0n, 1n, 0n] : doble(p);
    const hh = h * h % P, hhh = h * hh % P, w = u * hh % P, x = mod(r * r - hhh - 2n * w, P); return [x, mod(r * (w - x) - s * hhh, P), h * p[2] % P * q[2] % P];
  }
  function por(k, [x, y]) { let r = [0n, 1n, 0n]; const p = [x, y, 1n]; for (const b of k.toString(2)) { r = doble(r); if (b === '1') r = sumar(r, p); } const z = inverso(r[2], P), z2 = z * z % P; return [r[0] * z2 % P, r[1] * z2 % P * z % P]; }
  const punto = (b) => { const x = aNumero(b.slice(1, 33)), y = aNumero(b.slice(33, 65)); if (b.length !== 65 || b[0] !== 4 || x >= P || y >= P || mod(y * y - (x * x * x - 3n * x + B), P)) throw new Error('Llave que no vale'); return [x, y]; };
  const secreto = () => { for (;;) { const d = aNumero(azar(32)); if (d > 0n && d < N) return d; } };
  const publica = (d) => { const [x, y] = por(d, G); return junta([4], aBytes(x), aBytes(y)); };

  /** Firma con la llave de este iPhone, para que Apple sepa que el aviso es suyo. El número de un solo uso sale de la llave, del texto y del azar. */
  function firmar(d, texto) {
    const e = aNumero(sha256(texto));
    for (;;) {
      const k = aNumero(hmac(aBytes(d), junta(sha256(texto), azar(32)))); if (!k || k >= N) continue;
      const r = por(k, G)[0] % N, s = inverso(k, N) * mod(e + r * d, N) % N; if (r && s) return junta(aBytes(r), aBytes(s));
    }
  }
  function pase(l, quien, ahora) {
    const t = [{ typ: 'JWT', alg: 'ES256' }, { aud: /^https?:\/\/[^/]+/.exec(l.e)[0], exp: Math.floor(ahora / 1000) + 12 * 3600, sub: quien }].map((x) => b64(utf8(JSON.stringify(x)), true)).join('.');
    return 'vapid t=' + t + '.' + b64(firmar(aNumero(deB64(l.d)), utf8(t)), true) + ', k=' + l.v;
  }
  /** «fijo», solo en las pruebas: la llave y la sal del ejemplo del estándar. */
  function cifrar(l, texto, fijo) {
    const suya = deB64(l.p), d = fijo ? aNumero(fijo.d) : secreto(), mia = publica(d), sal = fijo ? fijo.sal : azar(16), comun = aBytes(por(d, punto(suya))[0]);
    const base = hkdf(deB64(l.a), comun, junta(utf8('WebPush: info'), [0], suya, mia), 32), clave = hkdf(sal, base, junta(utf8('Content-Encoding: aes128gcm'), [0]), 16), iv = hkdf(sal, base, junta(utf8('Content-Encoding: nonce'), [0]), 12);
    return junta(sal, [0, 0, 16, 0, 65], mia, gcm(clave, iv, junta(utf8(texto), [2])));
  }
  return {
    sha256, b64, deB64, utf8, cifrar,
    /** Todo lo que hay que mandar. l: { e: dirección, p y a: llaves de la app, v y d: llave pública y secreta de este iPhone }. */
    preparar: (l, texto, quien, ahora) => ({ url: l.e, cabeceras: { Authorization: pase(l, quien, ahora), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '2419200', Urgency: 'high' }, cuerpo: cifrar(l, texto) })
  };
}

const fm = FileManager.local();
const CASA = fm.joinPath(fm.documentsDirectory(), 'ByCash');
const BUZON = fm.joinPath(CASA, 'buzon'), ENVIADOS = fm.joinPath(CASA, 'enviados');
const CABE = 3300, GUARDA = 200, COPIAS = 12; // letras por aviso (Apple admite 4 KB), pagos ya mandados que se conservan por si hay que repetirlos y copias en iCloud

function prepararCarpetas() { for (const c of [BUZON, ENVIADOS]) if (!fm.fileExists(c)) fm.createDirectory(c, true); }
function lista(carpeta) { return fm.listContents(carpeta).filter((n) => /^\d+-\w+\.json$/.test(n)).sort(); }

// ── Un pago que llega del atajo: primero, a un archivo propio ──
function recibir(entrada) {
  // Desde Scriptable 1.8.3, según el tipo de entrada que se elija, el pago llega suelto, como texto o dentro de una lista de uno.
  const suelto = (x) => (Array.isArray(x) && x.length === 1 ? x[0] : x);
  let cuerpo = entrada === null || entrada === undefined ? {} : suelto(entrada);
  if (typeof cuerpo === 'string') {
    try { cuerpo = suelto(JSON.parse(cuerpo)); } catch (e) { cuerpo = { aviso: cuerpo }; }
  }
  if (typeof cuerpo !== 'object' || cuerpo === null || Array.isArray(cuerpo)) cuerpo = { aviso: String(cuerpo) };
  const limpio = {};
  for (const k of Object.keys(cuerpo).slice(0, 12)) {
    const v = cuerpo[k];
    if (v !== null && v !== undefined && k !== 'accion') limpio[k] = typeof v === 'number' ? v : String(v).slice(0, 500);
  }
  const ms = Date.now(), ruta = fm.joinPath(BUZON, ms + '-' + Math.random().toString(36).slice(2, 8) + '.json'), texto = JSON.stringify({ ms, cuerpo: limpio });
  fm.writeString(ruta, texto);
  if (!fm.fileExists(ruta) || fm.readString(ruta) !== texto) throw new Error('ByCash no ha podido guardar el pago. Apúntalo con el botón + de la app.');
  return ['importe', 'comercio', 'aviso'].map((k) => String(limpio[k] === undefined ? '' : limpio[k]).trim()).filter(Boolean).join(' · ');
}

// ── De aquí a la app ──
let cuenta = 0;
/** Azar de calidad: los UUID del iPhone salen de su generador seguro; se mezclan varios. */
function azar(n) {
  let r = [];
  while (r.length < n) r = r.concat(Array.from(empujon.sha256(empujon.utf8([UUID.string(), UUID.string(), UUID.string(), Date.now(), ++cuenta].join('|')))));
  return Uint8Array.from(r.slice(0, n));
}
const empujon = crearEmpujon(azar);
function dormir(ms) { return new Promise((ok) => { const t = new Timer(); t.timeInterval = ms; t.repeats = false; t.schedule(ok); }); }

async function mandar(l, aviso) {
  for (let vez = 1; ; vez++) {
    const m = empujon.preparar(l, JSON.stringify(aviso), WEB, Date.now()), r = new Request(m.url);
    r.method = 'POST';
    r.headers = m.cabeceras;
    r.body = Data.fromBase64String(empujon.b64(m.cuerpo));
    r.timeoutInterval = 8;
    let estado = 0, dice = '';
    try { dice = await r.loadString(); estado = (r.response && r.response.statusCode) || 0; } catch (e) { dice = String((e && e.message) || e); }
    await paso('aviso ' + estado + ' ' + String(dice).slice(0, 200));
    if (estado >= 200 && estado < 300) return;
    if (estado === 404 || estado === 410) throw new Error('ByCash se ha desconectado. Ábrela y conecta otra vez tus pagos.');
    if (estado >= 400 && estado < 500 && estado !== 429) throw new Error('El aviso no ha salido (' + estado + ').');
    if (vez === 3) throw new Error('Sin conexión.');
    await dormir(1500);
  }
}
/** Manda lo que espera en el buzón. Lo que sobra del aviso se llena con los últimos ya mandados, por si alguno se perdió. «todos»: se repiten todos. */
async function enviar({ todos = false, ...mas } = {}) {
  const carta = (carpeta) => (n) => { try { const c = JSON.parse(fm.readString(fm.joinPath(carpeta, n))); return { nombre: n.slice(0, -5), ms: c.ms, cuerpo: c.cuerpo, n, carpeta }; } catch (e) { return null; } };
  const mandadas = lista(ENVIADOS).reverse().slice(0, todos ? GUARDA : 6).map(carta(ENVIADOS)).filter(Boolean);
  if (todos) mandadas.push(...(await pagosNube()).filter((x) => !mandadas.some((y) => y.nombre === x.nombre)).slice(0, GUARDA));
  const cola = lista(BUZON).map(carta(BUZON)).filter(Boolean).concat(todos ? mandadas : []), relleno = todos ? [] : mandadas;
  let van;
  do {
    van = [];
    let largo = 0;
    const cabe = (c) => { const x = empujon.utf8(JSON.stringify({ nombre: c.nombre, ms: c.ms, cuerpo: c.cuerpo })).length + 1; if (van.length && largo + x > CABE) return false; largo += x; van.push(c); return true; };
    while (cola.length && cabe(cola[0])) cola.shift();
    if (!cola.length) for (const c of relleno) if (!cabe(c)) break;
    await mandar(llaves, { v: 1, ...mas, cartas: van.map((c) => ({ nombre: c.nombre, ms: c.ms, cuerpo: c.cuerpo })) });
    for (const c of van) if (c.carpeta === BUZON) { try { fm.move(fm.joinPath(BUZON, c.n), fm.joinPath(ENVIADOS, c.n)); } catch (e) { /* ya lo ha movido otro pago a la vez */ } }
  } while (cola.length);
  for (const n of lista(ENVIADOS).slice(0, -GUARDA)) fm.remove(fm.joinPath(ENVIADOS, n));
}

// ── En el iCloud de cada uno: iCloud Drive › Scriptable › ByCash ──
function nube() {
  try {
    const n = FileManager.iCloud(), carpeta = n.joinPath(n.documentsDirectory(), 'ByCash');
    if (!n.fileExists(carpeta)) n.createDirectory(carpeta, true);
    return { n, carpeta, de: (x) => n.joinPath(carpeta, x) };
  } catch (e) { return null; }
}
async function leerNube(i, nombre) { if (!i.n.fileExists(i.de(nombre))) return []; await i.n.downloadFileFromiCloud(i.de(nombre)); return JSON.parse(i.n.readString(i.de(nombre))); }
const mesDe = (ms) => 'Pagos ' + new Date(ms).toISOString().slice(0, 7) + '.json';
/** Cada pago, también a iCloud y sin preguntar. Si falla, no pasa nada: el pago ya está en el iPhone. */
async function copiarPagos() {
  const i = nube(), ahora = Date.now();
  if (!i) return;
  try {
    const ya = await leerNube(i, mesDe(ahora)), son = new Set(ya.map((x) => x.nombre));
    for (const carpeta of [ENVIADOS, BUZON]) for (const n of lista(carpeta).slice(-20)) {
      const x = JSON.parse(fm.readString(fm.joinPath(carpeta, n)));
      if (!son.has(n.slice(0, -5)) && mesDe(x.ms) === mesDe(ahora) && Object.keys(x.cuerpo).length) ya.push({ nombre: n.slice(0, -5), ms: x.ms, cuerpo: x.cuerpo });
    }
    i.n.writeString(i.de(mesDe(ahora)), JSON.stringify(ya));
  } catch (e) { await paso('pagos en iCloud: ' + ((e && e.message) || e)); }
}
/** Los de este mes y el anterior, del más nuevo al más viejo: sirven si el iPhone es nuevo. */
async function pagosNube() {
  const i = nube(), r = [];
  if (i) for (const ms of [Date.now(), Date.now() - 30 * 864e5]) { try { for (const x of await leerNube(i, mesDe(ms))) if (!r.some((y) => y.nombre === x.nombre)) r.push(x); } catch (e) { /* ese mes no se puede leer */ } }
  return r.sort((a, b) => b.ms - a.ms);
}
/** La copia entera que manda la app, ya comprimida. Se guarda una por día y se quedan las últimas. */
function guardarCopia(texto) {
  const i = nube(), d = new Date(), dos = (x) => ('0' + x).slice(-2);
  if (!i) throw new Error('Scriptable no tiene permiso para usar tu iCloud. Enciéndelo en Ajustes › tu nombre › iCloud › Drive.');
  const n = 'Copia ' + d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()) + '.txt';
  i.n.writeString(i.de(n), texto);
  if (i.n.readString(i.de(n)) !== texto) throw new Error('No se ha podido guardar en tu iCloud.');
  for (const x of i.n.listContents(i.carpeta).filter((y) => /^Copia \d{4}-\d\d-\d\d\.txt$/.test(y)).sort().slice(0, -COPIAS)) i.n.remove(i.de(x));
}
/** Una vez al día, después de un pago que ha salido bien, mira si este archivo tiene versión nueva. Solo la guarda si llega entera y se puede leer. */
async function ponerseAlDia() {
  const nota = fm.joinPath(CASA, 'revisado.txt'), sitio = fm.joinPath(CASA, 'pagos.js');
  try {
    if (fm.fileExists(nota) && Date.now() - Number(fm.readString(nota)) < 864e5) return;
    const r = new Request(WEB + 'pagos.js?t=' + Date.now());
    r.timeoutInterval = 8;
    const t = await r.loadString();
    if (!t.trim().endsWith('// fin de ByCash')) return;
    new (async () => {}).constructor('llaves', t); // si trae un error de escritura, falla aquí y se queda la de antes
    if (t !== fm.readString(sitio)) fm.writeString(sitio, t);
    fm.writeString(nota, String(Date.now()));
  } catch (e) { await paso('versión nueva: ' + ((e && e.message) || e)); }
}
async function decir(titulo, texto) {
  const a = new Alert();
  a.title = titulo;
  a.message = texto;
  a.addCancelAction('Vale');
  await a.presentAlert();
}

prepararCarpetas();
const recado = args.shortcutParameter, pide = args.queryParameters || {};
if (config.runsWithSiri || (recado !== null && recado !== undefined && recado !== '')) {
  const que = recibir(recado);
  let sale, bien = false;
  try { await enviar(); bien = true; sale = que ? 'Apuntado en ByCash: ' + que : 'El atajo ya habla con ByCash'; } catch (e) { sale = 'Guardado; entrará en ByCash más tarde. ' + e.message; }
  await copiarPagos();
  if (bien) await ponerseAlDia();
  Script.setShortcutOutput(sale);
} else {
  try {
    if (pide.copia) {
      if (pide.letras && Number(pide.letras) !== pide.copia.length) throw new Error('La copia ha llegado cortada y no se ha guardado. En ByCash, entra en Copias de seguridad y toca «Guardar en otro sitio».');
      guardarCopia(pide.copia);
      await enviar({ copia: Date.now() });
    } else {
      // El atajo lo busca por su nombre: si no se llama así, se dice aquí y en la app.
      const bien = Script.name() === 'ByCash';
      await enviar({ todos: true, nombre: bien ? 1 : 0 });
      if (bien) await decir('¡Conectado!', 'Vuelve a ByCash, la del cerdito.');
      else await decir('Falta el nombre', 'Toca «' + Script.name() + '», arriba, escribe ByCash y pulsa ▶ otra vez. Si ya tienes otro que se llama ByCash, bórralo antes.');
    }
  } catch (e) {
    await paso('error: ' + ((e && e.message) || e));
    await decir('ByCash', String((e && e.message) || e));
  }
}
Script.complete();
// fin de ByCash
