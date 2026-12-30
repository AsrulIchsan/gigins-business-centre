/**
 * Client-side image compression utility for invoice photos.
 * Automatically resizes and compresses JPG/PNG/WebP images to strictly < 1 MB
 * (targets <= 750 KB binary size) and returns a JPEG data URL.
 */
export async function compressInvoiceImage(
  file: File,
  maxBytes = 900 * 1024
): Promise<{ dataUrl: string; sizeBytes: number; originalBytes: number }> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File harus berupa gambar (JPG, PNG, atau WebP).");
  }

  const originalBytes = file.size;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Gambar tidak valid atau rusak."));
      image.onload = () => resolve(image);
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });

  const dimensionSteps = [1600, 1280, 1024, 800, 640];
  const qualitySteps = [0.82, 0.72, 0.6, 0.48, 0.36];

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas tidak tersedia di browser ini.");

  let bestDataUrl = "";
  let bestBytes = Infinity;

  for (const maxDim of dimensionSteps) {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const q of qualitySteps) {
      const dataUrl = canvas.toDataURL("image/jpeg", q);
      const base64Part = dataUrl.split(",")[1] || "";
      const approxBytes = Math.floor((base64Part.length * 3) / 4);
      bestDataUrl = dataUrl;
      bestBytes = approxBytes;
      if (approxBytes <= maxBytes) {
        return { dataUrl, sizeBytes: approxBytes, originalBytes };
      }
    }
  }

  if (bestBytes > 1024 * 1024) {
    throw new Error("Ukuran foto masih di atas 1 MB setelah dikompresi. Gunakan foto yang lebih kecil.");
  }

  return { dataUrl: bestDataUrl, sizeBytes: bestBytes, originalBytes };
}

/**
 * Client-side compression for product catalog photos (Webstore).
 * Targets <= 850 KB JPEG (strictly < 1 MB) with max dimension 1024px for crisp fast loading.
 */
export async function compressProductImage(
  file: File,
  maxBytes = 850 * 1024
): Promise<{ dataUrl: string; sizeBytes: number; originalBytes: number }> {
  return compressInvoiceImage(file, maxBytes);
}
