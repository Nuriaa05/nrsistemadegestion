import { randomBytes } from "node:crypto";
import { sharedInvoicePath } from "./invoice-share.service";

export function sharedInvoicePage(unavailable = false) {
  const nonce = randomBytes(18).toString("base64");
  const html = `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Factura compartida · NR</title>
  <style nonce="${nonce}">
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f7f7fb; color: #181b27; font: 1rem/1.5 system-ui, sans-serif; }
    main { box-sizing: border-box; width: min(100% - 2rem, 30rem); padding: 2rem; border: 1px solid #ddddea; border-radius: 1rem; background: #fff; }
    h1 { margin: 0 0 .75rem; line-height: 1.2; }
    p { margin: 0 0 1rem; }
    button { padding: .7rem 1rem; border: 0; border-radius: .5rem; background: #4145ce; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
    button:disabled { opacity: .45; cursor: default; }
  </style>
</head>
<body>
  <main>
    <h1>Factura compartida</h1>
    ${unavailable
      ? "<p>El enlace no está disponible o ya venció. Pedí un enlace nuevo al comercio.</p>"
      : `<p id="help">Descargá el comprobante que te envió el comercio.</p>
    <form method="post" action="${sharedInvoicePath}">
      <input id="token" name="token" type="hidden">
      <button id="download" type="submit" disabled>Descargar PDF</button>
    </form>
    <noscript>Activá JavaScript para descargar la factura.</noscript>
    <script nonce="${nonce}">
      const token = location.hash.slice(1);
      if (/^[\\w.-]{45,190}$/.test(token)) {
        document.getElementById("token").value = token;
        document.getElementById("download").disabled = false;
      } else {
        document.getElementById("help").textContent =
          "Abrí el enlace completo que te envió el comercio.";
      }
    </script>`}
  </main>
</body>
</html>`;
  return {
    html,
    policy: `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  };
}
