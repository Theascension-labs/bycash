# ByCash

**Control de gastos para el iPhone. Gratis.** Pagas con Apple Pay y el gasto se apunta solo, en su categoría. Sin cuentas y sin dar acceso a tu banco.

Creado por [ASCENSION](https://www.theascension-group.com).

**Para usarla, abre en tu iPhone: <https://bycash.theascension-group.com/>**

| Lo que llevas | En qué se va | Todo, buscable |
|---|---|---|
| ![Inicio](docs/capturas/inicio.jpg) | ![Análisis](docs/capturas/analisis.jpg) | ![Movimientos](docs/capturas/movimientos.jpg) |

<sub>Los gastos de las capturas son inventados.</sub>

## Qué hace

- **Se apunta solo:** cada pago con Apple Pay entra con su importe, su comercio y su categoría, también con la app cerrada.
- **A mano, lo demás:** con el «+», y lo que se repite cada mes o cada año se apunta solo.
- **Te dice cómo vas:** objetivo al mes, categorías, días, comercios y comparación con otros meses.
- **Cuenta conjunta:** dos ByCash se enlazan con una invitación. Lo que se paga con la tarjeta de los dos sale en los dos iPhone.
- **Funciona sin cobertura** y se actualiza sola.

## Qué necesitas

- Un **iPhone con iOS 27**.
- **[Scriptable](https://scriptable.app)**, una app gratuita de la App Store.
- Pagar con **Apple Pay**. Los pagos con la tarjeta física y los Bizum se apuntan a mano.

## Cómo se instala

Son seis pasos, unos minutos. La propia app te guía.

1. Abre <https://bycash.theascension-group.com/> en **Safari**, toca compartir y «Añadir a pantalla de inicio».
2. Ábrela con el cerdito, toca **Empezar** y activa los avisos.
3. Descarga **Scriptable**.
4. Copia el código desde ByCash y pégalo en Scriptable con el nombre `ByCash`.
5. Añade el atajo.
6. Enciéndelo. Cuando ponga «¡Funciona!», ya está.

<details>
<summary>Verlo con dibujos</summary>

![Cómo se instala](docs/como-se-instala.png)

</details>

<details>
<summary>Enlazar la cuenta conjunta</summary>

![Cuenta conjunta](docs/cuenta-conjunta.png)

</details>

## Privacidad

Tus gastos se quedan en tu iPhone, con copias en tu iCloud. Nosotros no los tenemos ni podemos verlos, y no hay publicidad ni estadísticas.

- **Un pago** va del atajo a Scriptable y de ahí a ByCash, cifrado, con un aviso del propio iPhone que pasa por Apple.
- **La cuenta conjunta**, solo si la activas, manda esos gastos cifrados al otro iPhone. Como Apple no deja que una página web entregue avisos, un programa mínimo en Cloudflare ([`cartero/`](cartero/cartero.js)) le lleva el sobre cerrado: no puede abrirlo y no lo guarda.

Entero, en [Privacidad y aviso](https://bycash.theascension-group.com/privacidad.html).

## Qué no hace

- No se conecta a tu banco ni sabe tu saldo.
- No funciona en Android ni lee los pagos con tarjeta física.
- No recupera lo que borres: si quitas el icono, se van tus gastos. Guarda copias.
- No sustituye a tu banco: un pago puede no entrar. Va sin garantías y sin soporte.

## Cómo está hecha

Una página web sin dependencias ni cuentas. No hay nada que compilar: lo que ves es lo que se ejecuta.

| Archivo | Qué es |
|---|---|
| `index.html` | La app entera |
| `sw.js` | Recibe los pagos con la app cerrada, abre sin cobertura y se actualiza |
| `pagos.js` | Lo que ejecuta Scriptable: recibe el pago del atajo y se lo pasa a ByCash |
| `cartero/` | El programa de Cloudflare que entrega los sobres de la cuenta conjunta |

**¿Quieres montar la tuya?** Publica una copia en tu dirección, cambia `https://bycash.theascension-group.com/` por ella en `index.html`, `sw.js` y `pagos.js`, sube tu propio cartero con `npx wrangler deploy` (pon tu dirección en `DESDE`, en `wrangler.jsonc`) y cambia la suya en `sw.js`.

## Licencia

[MIT](LICENSE): puedes usarla, cambiarla y compartirla. Lleva letras de otras personas, con su licencia, en [LICENCIAS.md](LICENCIAS.md).

ByCash no tiene relación con Apple, Scriptable ni con ningún banco.
