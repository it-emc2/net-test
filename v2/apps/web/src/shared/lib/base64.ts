// A file's content as base64 for a JSON upload (photos of Kassenantrag and Handlauf, the Kundendaten upload boxes).

/** the file's content as base64 (without the "data:…," head) */
export const toBase64 = (file: Blob): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] || "");
  r.onerror = () => reject(r.error ?? new Error("Datei konnte nicht gelesen werden"));
  r.readAsDataURL(file);
});
