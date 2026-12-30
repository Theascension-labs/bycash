// La parte de ByCash que sigue despierta con la app cerrada: recibe los pagos y guarda la app para abrirla sin cobertura.
// Los pagos los manda Scriptable desde este mismo iPhone, cifrados: solo se pueden abrir aquí. Lo único que sale, y solo si hay una pareja
// enlazada, son los gastos de la cuenta conjunta, en un sobre cerrado para ella (correo.js).
const GUARDADO = 'bycash-app-2.4-6fce98f3e7', COSAS = ['./', 'manifest.webmanifest', 'icono.png'];
// Dónde guarda ByCash las cosas en este iPhone. Lo usan la pantalla y sw.js, que es quien recibe los pagos con la app cerrada.
const CAJA = (function () {
  let abierta = null;
  function abrir() {
    if (!abierta) {
      abierta = new Promise((ok, mal) => {
        const p = indexedDB.open('bycash-iphone', 1);
        p.onupgradeneeded = () => { p.result.createObjectStore('cosas'); p.result.createObjectStore('buzon'); };
        p.onsuccess = () => { const b = p.result; b.onversionchange = () => { b.close(); abierta = null; }; b.onclose = () => { abierta = null; }; ok(b); };
        p.onerror = () => { abierta = null; mal(p.error); };
      });
    }
    return abierta;
  }
  /** Todo lo que haga «f» se guarda junto o no se guarda nada. Si el iPhone cerró la caja mientras la app dormía, se abre otra vez. */
  async function con(modo, f, segunda) {
    const b = await abrir();
    try {
      return await new Promise((ok, mal) => {
        let r;
        const t = b.transaction(['cosas', 'buzon'], modo, { durability: 'strict' });
        t.oncomplete = () => ok(r);
        t.onabort = t.onerror = () => mal(t.error || new Error('El iPhone no ha guardado los datos'));
        f(t.objectStore('cosas'), t.objectStore('buzon'), (x) => { r = x; });
      });
    } catch (e) {
      if (segunda || (e && e.name === 'QuotaExceededError')) throw e;
      try { b.close(); } catch (x) { /* ya estaba cerrada */ }
      abierta = null;
      return con(modo, f, true);
    }
  }
  const todo = {
    con,
    leer: (k) => con('readonly', (c, b, sale) => { c.get(k).onsuccess = (e) => sale(e.target.result === undefined ? null : e.target.result); }),
    poner: (k, v) => con('readwrite', (c) => { c.put(v, k); }),
    /** Lee y guarda en el mismo paso, para que la pantalla y sw.js no se pisen. */
    cambiar: (k, f) => con('readwrite', (c, b, sale) => { c.get(k).onsuccess = (e) => { const v = f(e.target.result === undefined ? null : e.target.result); c.put(v, k); sale(v); }; }),
    /** Deja cambios de la conjunta para mandárselos al otro. De cada gasto, solo el último. Va dentro de otro guardado. */
    apuntarPasar(c, cambios) {
      if (cambios.length) c.get('pareja-pasar').onsuccess = (e) => {
        let l = e.target.result || [];
        for (const x of cambios) { const antes = l.find((y) => y.k === x.k); l = l.filter((y) => y !== antes).concat(antes && antes.a && !x.x ? { ...x, a: 1 } : x); }
        c.put(l, 'pareja-pasar');
      };
    },
    cartas: () => con('readonly', (c, b, sale) => { b.getAll().onsuccess = (e) => sale(e.target.result.sort((x, y) => x.ms - y.ms || (x.nombre < y.nombre ? -1 : 1)).slice(0, 200)); }),
    /** Deja en el buzón los pagos que llegan y devuelve los que no se habían visto: cada aviso repite los últimos, por si alguno se perdió. */
    recibir: (cartas, paraPareja) => con('readwrite', (c, b, sale) => {
      c.get('recibidas').onsuccess = (e) => {
        const ya = e.target.result || [], nuevas = cartas.filter((x) => !ya.includes(x.nombre));
        nuevas.forEach((x) => b.put(x, x.nombre));
        if (paraPareja) todo.apuntarPasar(c, nuevas.map(paraPareja).filter(Boolean));
        if (nuevas.length) c.put(ya.concat(nuevas.map((x) => x.nombre)).slice(-600), 'recibidas');
        sale(nuevas);
      };
    })
  };
  return todo;
})();

self.addEventListener('install', (e) => { e.waitUntil(caches.open(GUARDADO).then((c) => c.addAll(COSAS.map((x) => new Request(x, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((n) => Promise.all(n.filter((x) => x.startsWith('bycash-app-') && x !== GUARDADO).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), aqui = new URL('./', self.location);
  if (e.request.method !== 'GET' || u.origin !== aqui.origin || !COSAS.some((x) => new URL(x, aqui).pathname === u.pathname)) return;
  e.respondWith(caches.open(GUARDADO).then((c) => c.match(u.origin + u.pathname)).then((r) => r || fetch(e.request)));
});

const euros = (x) => (typeof x === 'number' ? x.toLocaleString('es-ES', { minimumFractionDigits: 2 }) + ' €' : String(x === undefined || x === null ? '' : x).trim());
const resumen = (c) => [euros(c.importe), String(c.comercio || c.titulo || '').trim()].filter(Boolean).join(' · ');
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

// ── De quién es cada tarjeta ──
// Se guarda con los gastos, así que vale también sin una pareja enlazada: tarjetas = { dos: [nombres], mias: [nombres] }. El nombre cuenta tal
// cual lo da la Cartera, con sus mayúsculas: dos del mismo banco pueden llamarse «BANCO VISA» y «Banco Visa».
const CJ = 'Conjunta', SIN = 'Sin categoría', PAGO = /^Pagó (.+?)(?: · |$)/;
const nombreTarjeta = (t) => String(t === undefined || t === null ? '' : t).normalize('NFC').replace(/\s+/g, ' ').trim();
const tieneTarjeta = (lista, t) => { const n = nombreTarjeta(t); return !!n && lista.some((x) => nombreTarjeta(x) === n); };
/** Hasta la 2.2 iban con el enlace de la pareja («con»). */
const tarjetasDe = (doc, con) => (doc && doc.tarjetas) || { dos: (con && con.tarjetas) || [], mias: (con && con.mias) || [] };
/** Un pago que manda el atajo, hecho con la de los dos. */
const esDeLosDos = (dos, c) => !!(c.tarjeta && !c.cuenta && String(c.importe === undefined ? '' : c.importe).trim() && tieneTarjeta(dos, c.tarjeta));
/** Con qué tarjeta se pagó algo en este iPhone. Vacío si no entró con la Cartera o si lo pagó el otro. */
const tarjetaDelGasto = (f) => (f[5] === 'Apple Pay' && !PAGO.test(f[6]) ? nombreTarjeta(f[4]) : '');

// ── La cuenta conjunta, por dentro ──
// Cada gasto de los dos lleva una clave común («k») y la hora de su último cambio («v»). Tras cada guardado se compara con lo último que se
// compartió y sale lo que ha cambiado; al llegar algo del otro, gana lo más nuevo. En los datos: conjunta = { j, fuera, m: { k: { id, v, e } } }.
const comoEsta = (f) => JSON.stringify([f[1], f[2], f[3]]);
/** El instante de un gasto. */
const horaDe = (f) => (Array.isArray(f[0]) ? f[0][0] : 0);
/** Lo que el banco avisa que ha pagado el otro. No se le manda: lo hace su ByCash y, al llegar, se juntan (ponerClave). */
const avisoDelOtro = (f) => PAGO.test(f[6]) && !/^(Apple Pay|Manual|Fijo|Bizum)$/.test(f[5]);
/** Al enlazarse empieza de cero: los gastos que ya estaban en la conjunta se quedan donde están. */
function prepararConjunta(texto, con) {
  const doc = JSON.parse(texto);
  if (doc.conjunta && doc.conjunta.j === con.j) return texto;
  doc.conjunta = { j: con.j, fuera: doc.hojas.Gastos.slice(1).filter((f) => f[8] === CJ).map((f) => f[7]), m: {} };
  return JSON.stringify(doc);
}
const porId = (doc) => new Map(doc.hojas.Gastos.slice(1).filter((f) => f[7]).map((f) => [f[7], f]));
/** Cómo viaja un gasto: cuándo, importe, comercio, categoría con su emoji, tarjeta y quién lo pagó. */
function sobreGasto(doc, con) {
  const emojis = new Map((doc.hojas['Categorías'] || []).map((f) => [f[0], f[2]]));
  return (f) => ({ ms: horaDe(f), i: f[1], c: f[2], cat: f[3], em: emojis.get(f[3]) || '', t: f[4], de: (PAGO.exec(f[6]) || [0, con.yo])[1] });
}
/** Todo lo compartido, tal como está ahora: para un iPhone nuevo o uno que ha recuperado una copia. Los borrados, también. */
function todoLoCompartido(texto, con) {
  const doc = JSON.parse(texto), c = doc.conjunta;
  if (!c || c.j !== con.j) return [];
  const filas = porId(doc), gasto = sobreGasto(doc, con);
  return Object.keys(c.m).map((k) => { const x = c.m[k], f = filas.get(x.id); return x.x ? { k, v: x.v, x: x.x, g: {} } : f && { k, v: x.v, a: 1, g: gasto(f) }; }).filter(Boolean).sort((a, b) => a.v - b.v).slice(-400);
}
/** Lo que ha cambiado aquí en los gastos de los dos desde la última vez. */
function cambiosConjunta(texto, con, ahora) {
  const doc = JSON.parse(texto), { m, fuera } = doc.conjunta, filas = porId(doc), clave = new Map(), cambios = [], gasto = sobreGasto(doc, con);
  for (const k of Object.keys(m)) {
    const x = m[k], f = filas.get(x.id), v = Math.max(ahora, x.v + 1);
    if (x.id) clave.set(x.id, k);
    if (x.x) { if (f && f[8] === CJ) { m[k] = { id: x.id, v, e: comoEsta(f) }; cambios.push({ k, v, g: gasto(f) }); } continue; } // estaba fuera y ha vuelto
    const [i, c] = JSON.parse(x.e);
    if (!f) { m[k] = { v, x: 'borrado' }; cambios.push({ k, v, x: 'borrado', g: { i, c } }); } else if (f[8] !== CJ) { m[k] = { id: x.id, v, x: 'mio' }; cambios.push({ k, v, x: 'mio', g: { i, c } }); } else if (comoEsta(f) !== x.e) { m[k] = { id: x.id, v, e: comoEsta(f) }; cambios.push({ k, v, g: gasto(f) }); }
  }
  for (const [id, f] of filas) {
    if (f[8] !== CJ || clave.has(id) || fuera.includes(id) || avisoDelOtro(f)) continue;
    const k = ahora + '-' + String(id).replace(/\W/g, '').slice(0, 10);
    m[k] = { id, v: ahora, e: comoEsta(f) };
    cambios.push({ k, v: ahora, a: 1, g: gasto(f) });
  }
  return { texto: JSON.stringify(doc), cambios };
}
/**
 * Le pone su clave al gasto que acaba de entrar; «r» es lo que ha contestado atenderAtajo. Es el primero de la lista o, si un aviso del banco lo
 * trajo antes, aquel al que se le ha completado la nota. Si ese ya se había compartido con otra clave, la vieja se retira: el otro lo tendría dos veces.
 */
function ponerClave(antes, r, k, v) {
  const doc = JSON.parse(r.texto), G = doc.hojas.Gastos, m = doc.conjunta.m, nuevo = /^Apuntado/.test(r.respuesta);
  const notas = nuevo ? null : new Map(JSON.parse(antes).hojas.Gastos.slice(1).map((f) => [f[7], f[6]]));
  const f = nuevo ? G[1] : G.find((y, i) => i && notas.has(y[7]) && notas.get(y[7]) !== y[6]);
  if (!f) return { texto: r.texto, hubo: false };
  for (const x of Object.values(m)) if (x.id === f[7]) x.id = '';
  f[8] = CJ;
  m[k] = { id: f[7], v, e: comoEsta(f) };
  return { texto: JSON.stringify(doc), hubo: true };
}
/** Un pago de antes de enlazarse que llega tarde: es de los dos, pero no se manda. */
function dejarFuera(r) {
  const doc = JSON.parse(r.texto);
  if (/^Apuntado/.test(r.respuesta)) doc.conjunta.fuera.push(doc.hojas.Gastos[1][7]);
  return JSON.stringify(doc);
}
/** Pone aquí un cambio hecho por el otro. */
function aplicarCambio(texto, c, con) {
  let doc = JSON.parse(texto);
  const x = doc.conjunta.m[c.k], g = c.g || {}, G = doc.hojas.Gastos;
  if (x && x.v >= c.v) return { texto, hubo: false };
  // Sin clave aquí, puede que ya esté. Un pago de este iPhone que el otro devuelve tiene la misma hora, hasta la milésima; en un historial traído
  // de fuera (doc.desde), casi la misma.
  const conClave = new Set(Object.values(doc.conjunta.m).map((y) => y.id)), viejo = doc.desde && g.ms <= doc.desde;
  const yaEsta = (f) => !c.x && !conClave.has(f[7]) && ((g.t && f[5] === 'Apple Pay' && horaDe(f) === g.ms) || (viejo && f[8] === CJ && f[1] === g.i && Math.abs(horaDe(f) - g.ms) < 6e5));
  const n = G.findIndex((f, i) => i && (x ? x.id && f[7] === x.id : yaEsta(f))), f = n > 0 ? G[n] : null;
  if (c.x) {
    // Si dice que era cosa suya o mía y lo pagué yo, vuelve a lo mío; si lo pagó el otro, aquí sobra.
    if (f && c.x === 'mio' && !PAGO.test(f[6])) { f[8] = 'Personal'; doc.conjunta.m[c.k] = { id: x.id, v: c.v, x: 'mio' }; } else { if (f) G.splice(n, 1); doc.conjunta.m[c.k] = { v: c.v, x: c.x }; }
    return { texto: JSON.stringify(doc), hubo: !!f };
  }
  if (g.cat && g.cat !== SIN && !doc.hojas['Categorías'].some((y) => y[0] === g.cat)) { // una categoría que aquí no existe
    const r = atenderApp(texto, { accion: 'crearCategoria', args: [g.cat, g.em || ''] });
    if (r.texto !== null) { texto = r.texto; doc = JSON.parse(texto); }
  }
  if (f) {
    const y = doc.hojas.Gastos.find((z) => z[7] === f[7]);
    if (typeof g.i === 'number') y[1] = g.i;
    y[2] = g.c; y[8] = CJ;
    if (g.cat) y[3] = g.cat;
    doc.conjunta.m[c.k] = { id: f[7], v: c.v, e: comoEsta(y) };
    return { texto: JSON.stringify(doc), hubo: true };
  }
  const cuerpo = { importe: g.i, comercio: g.c, cuenta: 'conjunta' };
  if (g.t) cuerpo.tarjeta = g.t;
  if (g.cat && g.cat !== SIN) cuerpo.categoria = g.cat;
  if (g.de && g.de !== con.yo) cuerpo.nota = 'Pagó ' + g.de;
  const r = atenderAtajo(texto, JSON.stringify(cuerpo), g.ms || c.v);
  return r.texto === null ? { texto, hubo: false } : ponerClave(texto, r, c.k, c.v);
}

// ── Recuperar una copia ──
/** Las horas exactas de lo que entró solo. La de un pago es también el principio del nombre de su carta: por ahí se sabe si ya está. */
const horasDe = (doc) => new Set([...doc.hojas.Gastos.slice(1).filter((f) => !/^(Manual|Fijo)$/.test(f[5])), ...(doc.hojas.Ingresos || []).slice(1).filter((f) => f[6] !== 'Manual')].map(horaDe));
/** La categoría que le toca a un comercio según lo aprendido en esos datos. */
function categoriaSegun(texto, comercio) {
  const r = atenderAtajo(texto, JSON.stringify({ importe: 0.01, comercio, tarjeta: '-' }));
  return /^Apuntado/.test(r.respuesta) ? JSON.parse(r.texto).hojas.Gastos[1][3] : SIN;
}
/**
 * La copia, más los pagos que llegaron solos a este iPhone después de hacerla, que no están en ningún otro sitio. Lo demás, como en la copia.
 * «desde»: hasta cuándo sabe un historial traído de fuera; lo de antes ya está en él. Devuelve cuántos siguen y hasta cuándo sabe la copia.
 */
function juntarCopia(copia, ahora, con) {
  let doc = JSON.parse(con.e ? prepararConjunta(copia, con) : copia);
  const a = ahora ? JSON.parse(ahora) : null, aqui = tarjetasDe(a || doc, con), alli = tarjetasDe(doc), hasta = Math.max(doc.creada || 0, doc.atajo || 0, doc.desde || 0);
  const nuevas = (l) => l.filter((t) => !tieneTarjeta(aqui.dos.concat(aqui.mias), t)), dos = nuevas(alli.dos); // lo que se haya dicho en este iPhone es más nuevo
  const tarjetas = { dos: aqui.dos.concat(dos), mias: aqui.mias.concat(nuevas(alli.mias)) };
  if (!a) { doc.tarjetas = tarjetas; return { texto: JSON.stringify(doc), siguen: 0, hasta }; }
  const ya = new Set(doc.vistos || []), horas = horasDe(doc), hora = (n) => parseInt(n, 10);
  const nombres = (a.vistos || []).filter((n) => !/-p\d+$/.test(n) && !ya.has(n) && hora(n) > (doc.desde || 0)), son = new Set(nombres.map(hora).filter((ms) => !horas.has(ms)));
  const siguen = a.hojas.Gastos.slice(1).filter((f) => son.has(horaDe(f))), entran = (a.hojas.Ingresos || []).slice(1).filter((f) => son.has(horaDe(f)));
  for (const f of siguen) {
    if (f[3] === SIN) f[3] = categoriaSegun(copia, f[2]);
    else if (!doc.hojas['Categorías'].some((y) => y[0] === f[3])) { // una creada después
      const c = a.hojas['Categorías'].find((y) => y[0] === f[3]), r = atenderApp(JSON.stringify(doc), { accion: 'crearCategoria', args: [f[3], (c && c[2]) || ''] });
      if (r.texto !== null) doc = JSON.parse(r.texto);
    }
    if (tieneTarjeta(dos, tarjetaDelGasto(f))) f[8] = CJ;
  }
  doc.hojas.Gastos.splice(1, 0, ...siguen);
  doc.hojas.Ingresos.splice(1, 0, ...entran);
  if (con.e) {
    const c = a.conjunta && a.conjunta.j === con.j ? a.conjunta : { fuera: [], m: {} }, ids = new Set(siguen.map((f) => f[7]));
    for (const k of Object.keys(c.m)) if (ids.has(c.m[k].id) && !doc.conjunta.m[k]) doc.conjunta.m[k] = c.m[k];
    doc.conjunta.fuera.push(...siguen.filter((f) => c.fuera.includes(f[7]) || horaDe(f) < con.desde).map((f) => f[7]));
  }
  doc.tarjetas = tarjetas;
  doc.vistos = (doc.vistos || []).concat(nombres).slice(-300);
  doc.sinLeer = (doc.sinLeer || []).concat((a.sinLeer || []).filter((x) => son.has(x.ms))).slice(-20);
  doc.atajo = Math.max(doc.atajo || 0, a.atajo || 0);
  doc.alta = doc.alta || a.alta;
  return { texto: JSON.stringify(doc), siguen: siguen.length + entran.length, hasta };
}
// ── El correo con la ByCash de la pareja ──
// Va dentro de sw.js, que sigue despierto con la app cerrada. Cada cambio sale numerado, en un sobre que solo puede abrir el otro iPhone, y el
// cartero se lo da a Apple. Si algo no llega, el siguiente repite los últimos; y si aun así falta un número, se pide otra vez.
const CARTERO = 'https://bycash-cartero.bycash-app.workers.dev', CABE_CARTA = 3000, RECUERDA = 200;
const empujon = crearEmpujon((n) => crypto.getRandomValues(new Uint8Array(n)));
const cambiarPareja = (x) => CAJA.cambiar('pareja', (p) => p && { ...p, ...x });

async function sobre(l, m) {
  const x = empujon.preparar(l, JSON.stringify(m), 'https://bycash.theascension-group.com/', Date.now());
  const r = await fetch(CARTERO, { method: 'POST', body: JSON.stringify({ u: x.url, a: x.cabeceras.Authorization, c: empujon.b64(x.cuerpo) }), signal: AbortSignal.timeout(12000) });
  const { estado } = r.ok ? await r.json() : { estado: 0 };
  if (estado === 404 || estado === 410) throw Object.assign(new Error('Ya no contesta'), { fuera: true });
  if (estado < 200 || estado > 299) throw Object.assign(new Error('No ha salido (' + r.status + ' ' + estado + ')'), { nunca: estado >= 400 && estado < 500 && estado !== 429 });
}
let filaCorreo = Promise.resolve();
/** Manda lo que esté por mandar. De uno en uno, aunque se pida varias veces a la vez. */
function pasarCorreo() { filaCorreo = filaCorreo.then(repartir).catch((e) => console.warn('correo', e)); return filaCorreo; }
async function repartir() {
  const adios = await CAJA.leer('pareja-adios');
  if (adios) {
    try { await sobre(adios, { v: 1, de: adios.yo, s: adios.s, adios: 1 }); } catch (e) { if (!e.fuera && !e.nunca) throw e; } // si no hay a quién decírselo, no se queda atascado
    await CAJA.poner('pareja-adios', null);
  }
  const con = await CAJA.leer('pareja');
  if (!con || !con.e || con.estado === 'perdida' || con.estado === 'invitada') return;
  // Numerar lo nuevo y pasarlo al cuaderno de lo mandado, en un solo guardado.
  const sale = await CAJA.con('readwrite', (c, b, listo) => {
    c.get('pareja-sale').onsuccess = (e) => {
      const s = e.target.result || { n: 0, hecho: 0, log: [] };
      c.get('pareja-pasar').onsuccess = (f) => {
        for (const x of f.target.result || []) s.log.push({ ...x, n: ++s.n });
        s.log = s.log.filter((x) => x.n > s.hecho || x.n > s.n - RECUERDA);
        c.put(s, 'pareja-sale');
        c.put([], 'pareja-pasar');
        listo(s);
      };
    };
  });
  const cola = sale.log.filter((x) => x.n > sale.hecho), ya = sale.log.filter((x) => x.n <= sale.hecho).reverse(), mas = {};
  if (con.saluda) { const l = await CAJA.leer('llaves'); mas.mias = { e: l.e, p: l.p, a: l.a, v: l.v, d: l.d }; }
  if (con.pide) mas.pide = 1;
  if (!cola.length && !con.saluda && !con.pide) return;
  try {
    do {
      const van = [];
      let largo = 0;
      const cabe = (x) => { const t = empujon.utf8(JSON.stringify(x)).length + 1; if (van.length && largo + t > CABE_CARTA) return false; largo += t; van.push(x); return true; };
      while (cola.length && cabe(cola[0])) cola.shift();
      const ultimo = van.length ? van.at(-1).n : 0;
      if (!cola.length) for (const x of ya.slice(0, 12)) if (!cabe(x)) break;
      await sobre(con, { v: 1, de: con.yo, s: con.s, i: sale.log.length ? sale.log[0].n : 1, ...mas, c: van });
      if (ultimo) await CAJA.cambiar('pareja-sale', (s) => ({ ...s, hecho: Math.max(s.hecho, ultimo) }));
      if (mas.mias || mas.pide) await cambiarPareja({ saluda: 0, pide: 0, estado: 'enlazada' });
      delete mas.mias;
      delete mas.pide;
    } while (cola.length);
  } catch (e) {
    if (e.fuera) await cambiarPareja({ estado: 'perdida' }); // ha borrado su ByCash o ha cambiado de iPhone: se guarda todo hasta que vuelva
    throw e;
  }
}

/** Las tarjetas de los dos. Si no se pueden leer, el pago entra igual y la app lo pone en su sitio al abrirla. */
async function lasDeLosDos(con) {
  try { const d = await CAJA.leer('datos'); return tarjetasDe(d && JSON.parse(d.texto), con).dos; } catch (e) { console.warn('tarjetas', e); return []; }
}
/** Un pago de este iPhone con la de los dos va a la conjunta; si hay pareja, se le manda ya, sin esperar a que nadie abra la app. */
const aLaConjunta = (dos, con) => (x) => (esDeLosDos(dos, x.cuerpo) ? { ...x, cuerpo: { ...x.cuerpo, cuenta: 'conjunta' }, ...(con && con.e && x.ms >= con.desde ? { pasada: 1 } : {}) } : x);
const paraPareja = (con) => (x) => (x.pasada ? { k: x.nombre, v: x.ms, a: 1, g: { ms: x.ms, i: x.cuerpo.importe, c: x.cuerpo.comercio || '', t: x.cuerpo.tarjeta, de: con.yo } } : null);

/** Deja por mandar todo lo compartido, como está ahora, y lo que se pagó con la app cerrada, que aún no está en los datos. */
async function pasarTodo(con) {
  await CAJA.con('readwrite', (c) => {
    const lee = (k, f) => { c.get(k).onsuccess = (e) => f(e.target.result); };
    lee('datos', (d) => lee('pareja-sale', (s) => lee('pareja-pasar', (p) => {
      const van = new Map([...(s ? s.log : []), ...(p || [])].map((x) => [x.k, x]));
      for (const x of d && con.j ? todoLoCompartido(d.texto, con) : []) if (!van.has(x.k) || van.get(x.k).v <= x.v) van.set(x.k, x);
      c.put([...van.values()].map((x) => ({ ...x, n: 0 })).sort((a, b) => a.v - b.v), 'pareja-pasar');
      if (s) c.put({ n: s.n, hecho: s.n, log: [] }, 'pareja-sale');
    })));
  });
}
/** Lo que llega de la otra ByCash. Devuelve el aviso que hay que enseñar: título, texto, etiqueta y la hora del gasto. */
async function recibirPareja(m) {
  const con = await CAJA.leer('pareja'), de = String(m.de).slice(0, 24), l = m.mias;
  const esperada = con && con.estado === 'invitada', misma = con && con.s && con.s === m.s;
  if (l && m.s && (esperada || misma)) {
    await cambiarPareja({ e: l.e, p: l.p, a: l.a, v: l.v, d: l.d, n: de, s: m.s, estado: 'enlazada', desde: con.desde || Date.now(), preguntar: esperada ? 1 : con.preguntar });
    if (esperada) { // empieza (o vuelve a empezar, si cambió de iPhone): que le llegue lo último
      await CAJA.poner('pareja-visto', null);
      await pasarTodo(con);
      return [de + ' ha aceptado', 'Ya compartís la cuenta conjunta.'];
    }
  } else if (!misma) {
    if (l && m.s && !m.adios) await CAJA.poner('pareja-adios', { e: l.e, p: l.p, a: l.a, v: l.v, d: l.d, yo: con ? con.yo : 'Tu pareja', s: m.s }); // ha usado una invitación vieja: que no crea que está enlazada
    return ['Sin apuntar: algo de ' + de, l ? 'Ha usado una invitación vieja. Mándale otra.' : 'No estáis enlazados. Que quite el enlace en su ByCash.'];
  }
  if (m.adios) {
    await CAJA.con('readwrite', (c) => { c.put(null, 'pareja'); for (const k of ['pareja-pasar', 'pareja-sale', 'pareja-visto']) c.delete(k); });
    return [de + ' ha quitado el enlace', 'Los gastos que ya tenéis se quedan en los dos.'];
  }
  if (m.pide) {
    const s = await CAJA.leer('pareja-sale');
    if (m.pide === 1 || (s && s.log.length && m.pide < s.log[0].n)) await pasarTodo(con); else if (s) await CAJA.poner('pareja-sale', { ...s, hecho: Math.min(s.hecho, m.pide - 1) });
  }
  // Los que no se habían visto, y si falta alguno por el medio.
  let nuevos = [], falta = 0;
  const cambios = (Array.isArray(m.c) ? m.c : []).filter((x) => x && x.n > 0 && x.v > 0 && typeof x.k === 'string' && x.g);
  await CAJA.cambiar('pareja-visto', (y) => {
    const s = y || { h: 0, sueltos: [] }, hay = new Set(s.sueltos);
    nuevos = cambios.filter((x) => x.n > s.h && !hay.has(x.n)).sort((a, b) => a.n - b.n);
    nuevos.forEach((x) => hay.add(x.n));
    let h = Math.max(s.h, (m.i || 1) - 1);
    while (hay.has(h + 1)) h++;
    const sueltos = [...hay].filter((n) => n > h);
    falta = sueltos.length ? h + 1 : 0;
    return { h, sueltos };
  });
  await CAJA.recibir(nuevos.map((x) => ({ nombre: x.v + '-p' + x.n, ms: x.v, cambio: x })));
  if (falta) await cambiarPareja({ pide: falta });
  if (!nuevos.length) return ['La conjunta está al día', 'No falta nada de ' + de + '.'];
  if (nuevos.length > 1) return [nuevos.length + ' cambios en la conjunta', de + ': ' + [...new Set(nuevos.map((x) => x.g.c))].filter(Boolean).slice(0, 4).join(', ')];
  const x = nuevos[0], que = x.g.c || 'un gasto', precio = euros(x.g.i), id = x.k, ms = x.g.ms;
  if (x.x === 'borrado') return [de + ' ha borrado ' + que, precio + ', de la conjunta', id];
  if (x.x) return [de + ' ha sacado ' + que, 'Ya no está en la conjunta', id];
  if (x.a) return [resumen({ importe: x.g.i, comercio: x.g.c }), de + ', en la conjunta', id, ms];
  return [de + ' ha cambiado ' + que, precio + (x.g.cat ? ' · ' + x.g.cat : ''), id, ms];
}

function contar(m, nuevas, primera) {
  if (m.copia) return ['Copia guardada en tu iCloud', 'Toca aquí para volver a ByCash.'];
  if (m.nombre === 0) return ['Falta el nombre', 'En Scriptable, llama «ByCash» al código y pulsa ▶.'];
  if (primera) return ['¡Conectado!', 'Toca aquí para volver a ByCash y seguir.'];
  if (!nuevas.length) return ['ByCash está al día', 'No faltaba ningún pago.'];
  if (nuevas.length > 1) return [nuevas.length + ' pagos nuevos', nuevas.map((x) => x.cuerpo.comercio || x.cuerpo.titulo).filter(Boolean).slice(0, 4).join(', ')];
  const c = nuevas[0].cuerpo, que = resumen(c);
  if (que || c.aviso) return [que || 'Aviso del banco', c.cuenta === 'conjunta' ? 'En la conjunta' : 'Recibido en ByCash'];
  return ['El atajo funciona', 'Toca aquí para volver a ByCash y seguir.'];
}
async function avisarVentanas() { for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('hay'); }
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let m = {}, nuevas = [], primera = false, dePareja = null;
    try { m = e.data.json(); } catch (x) { m = {}; }
    if (m.de) {
      try { dePareja = await recibirPareja(m); await avisarVentanas(); } finally {
        const [titulo, texto, etiqueta, ms] = dePareja || ['La conjunta ha cambiado', 'Ábrela para verlo.'];
        await self.registration.showNotification(titulo, { body: texto, icon: 'icono.png', tag: etiqueta || 'pareja', data: { ms } });
      }
      await pasarCorreo();
      return;
    }
    try {
      const con = await CAJA.leer('pareja'), dos = await lasDeLosDos(con);
      nuevas = await CAJA.recibir((Array.isArray(m.cartas) ? m.cartas : []).filter((x) => x && /^\d+-\w+$/.test(x.nombre) && x.cuerpo).map(aLaConjunta(dos, con)), con && con.e ? paraPareja(con) : null);
      primera = !(await CAJA.leer('conectado')) && m.nombre === 1;
      if (m.v && m.nombre !== 0) await CAJA.poner('conectado', Date.now()); // lo que llega con otro nombre no cuenta: el atajo no lo encontraría
      await CAJA.poner('mal-nombre', m.nombre === 0);
      if (m.copia) await CAJA.poner('copia', m.copia);
      await avisarVentanas();
    } finally {
      // Apple exige enseñar un aviso cada vez; si no, deja de repartirlos.
      const [titulo, texto] = contar(m, nuevas, primera), una = nuevas.length === 1 ? nuevas[0] : null;
      await self.registration.showNotification(titulo, { body: texto, icon: 'icono.png', tag: una ? una.nombre : 'bycash', data: { ms: una ? una.ms : 0 } });
    }
    await pasarCorreo();
    await avisarVentanas();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'correo') e.waitUntil(pasarCorreo().then(avisarVentanas)); });
// Al tocar el aviso de un pago se abre ese gasto (abrirTocado, en alta.js). ByCash se abre ya, sin esperar a nada: el iPhone solo deja hacerlo
// justo al tocar. Cuál era se deja apuntado, porque cerrada se abre siempre por el principio.
self.addEventListener('notificationclick', (e) => {
  const { ms } = e.notification.data || {}, apuntado = ms ? CAJA.poner('tocado', { ms, a: Date.now() }).catch(() => null) : null;
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((v) => (v.length ? v[0].focus() : self.clients.openWindow('./'))).catch(() => null).then(() => apuntado).then(avisarVentanas));
});
