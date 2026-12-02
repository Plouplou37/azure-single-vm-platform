// A photo taken on a phone weighs several megabytes: before it is sent, it is brought down to 2000
// pixels on its longest side, as a JPEG, when it is larger than that or heavier than 1.5 MB. A
// lighter one (a chart, a screenshot) is sent as it is, sharp. Browser only (canvas); anything this
// cannot read is sent as it is, and the API decides.
const MAX_SIDE = 2000;
const MAX_BYTES = 1.5 * 1024 * 1024;
const QUALITY = 0.85;

export async function shrinkPhoto(file: File): Promise<File> {
  if (!/\.(jpe?g|png)$/i.test(file.name) || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file); // turned upright from its EXIF orientation
  } catch {
    return file;
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= MAX_BYTES) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#ffffff"; // a transparent PNG gets a white background in JPEG
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(jpe?g|png)$/i, ".jpg"), { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
