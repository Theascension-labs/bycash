// El cartero de ByCash. Apple no deja que una página web entregue avisos: solo un programa de fuera. Esto es ese programa, y no hace más que eso:
// coge un sobre cerrado, se lo da a Apple y dice si lo ha aceptado. No puede abrirlo (va cifrado para el otro iPhone), no lo guarda y no apunta nada.
const TOPE = 4096; // lo más que admite Apple. Quién puede usarlo, en DESDE (wrangler.jsonc): las direcciones, separadas por espacios

export default {
  async fetch(peticion, ajustes = {}) {
    const origen = peticion.headers.get('Origin') || '', vale = String(ajustes.DESDE || '').split(' ').includes(origen);
    const cabeceras = { 'Access-Control-Allow-Origin': vale ? origen : 'null', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const di = (codigo, estado) => new Response(JSON.stringify({ estado }), { status: codigo, headers: { ...cabeceras, 'Content-Type': 'application/json' } });
    if (!vale) return di(403, 0);
    if (peticion.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabeceras });
    if (peticion.method !== 'POST') return di(403, 0);
    let sobre, cuerpo;
    try {
      const texto = await peticion.text();
      if (texto.length > TOPE * 2) return di(413, 0);
      sobre = JSON.parse(texto);
      cuerpo = Uint8Array.from(atob(sobre.c), (x) => x.charCodeAt(0));
      const u = new URL(sobre.u);
      if (u.origin !== 'https://web.push.apple.com' || !/^vapid t=[\w.-]+, k=[\w-]+$/.test(sobre.a) || !cuerpo.length || cuerpo.length > TOPE) return di(400, 0);
    } catch { return di(400, 0); }
    try {
      const r = await fetch(sobre.u, { method: 'POST', headers: { Authorization: sobre.a, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '2419200', Urgency: 'high' }, body: cuerpo });
      return di(200, r.status);
    } catch { return di(502, 0); }
  }
};
