const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const binary = (k) => $('bin-' + k).textContent;
const resource = (id, type = 'image/png') => URL.createObjectURL(new Blob([bytes(binary(id))], { type }));

const sourceBytes = async (k) => bytes(binary(k));
function downloadMaterial(d, doc) {
  downloadFile(new Blob([bytes(binary(d))], { type: 'application/pdf' }), doc.name);
}
