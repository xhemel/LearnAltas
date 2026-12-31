// Hosted builds fetch only private same-origin reader resources.
const resource = (id) => new URL('assets/' + (id + '.mjs'), location.href).href;
const pdfPath = (k) => 'books/' + encodeURIComponent(k) + '.pdf';
async function sourceBytes(k) {
  const res = await fetch(pdfPath(k), { credentials: 'same-origin', redirect: 'error' });
  if (!res.ok || !res.headers.get('Content-Type')?.startsWith('application/pdf'))
    throw Error('Source unavailable');
  return new Uint8Array(await res.arrayBuffer());
}
function downloadMaterial(d, doc) {
  const link = document.createElement('a');
  link.href = pdfPath(d);
  link.download = doc.name;
  document.body.append(link);
  link.click();
  link.remove();
}
