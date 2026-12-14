const { randomBytes } = require('node:crypto');

const units = new Map([
  ['728x90', '6d7bec153669e1da1eada8d618540e43'],
  ['320x50', 'f83518e67b9601d4e06834fefe24c981']
]);
const host = 'https://bancadeltempoidea.org';

module.exports = function banner(req, res) {
  const key = units.get(req.params.size);
  if (!key) return res.sendStatus(404);
  const [width, height] = req.params.size.split('x').map(Number);
  const options = { key, format: 'iframe', height, width, params: {} };
  const nonce = randomBytes(18).toString('base64');
  res.set({
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'origin',
    'Content-Security-Policy': [
      "default-src 'none'", "frame-ancestors 'self'", "base-uri 'none'",
      "form-action 'none'", "style-src 'unsafe-inline'", 'img-src https: data:',
      'frame-src https:', 'connect-src https:',
      "script-src 'nonce-" + nonce + "' " + host,
      'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox'
    ].join('; ')
  });
  res.send(`<!doctype html><html><head><meta charset="utf-8">
<style>body{margin:0;overflow:hidden}iframe{display:block;border:0}</style></head>
<body><script nonce="${nonce}">
window.atOptions = ${JSON.stringify(options)};
function unavailable() {
  parent.postMessage('banner-unavailable', '*');
}
window.addEventListener('error', function (event) {
  if (event.target.id === 'creative') unavailable();
}, true);
window.addEventListener('load', function () {
  setTimeout(function () {
    if (!document.querySelector('iframe, img, video, canvas')) unavailable();
  }, 8000);
});
</script>
<script id="creative" data-cfasync="false" src="${host}/22/${key}"></script>
</body></html>`);
};

module.exports.sources = Array.from(units.values(), key => host + '/22/' + key);
