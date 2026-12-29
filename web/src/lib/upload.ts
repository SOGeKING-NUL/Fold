// The backend refuses request bodies over 4.5 MB, so no file we send is over 4 MB.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_ORIGINAL_BYTES = 40 * 1024 * 1024;
const MAX_PIXELS = 4_000_000;

/**
 * Long side down to 1600px. A long receipt would be unreadable like that, so it
 * keeps up to 900px on the short side, as far as the pixel budget allows.
 */
export function fitSize(width: number, height: number) {
  const scale = Math.min(
    1,
    Math.max(1600 / Math.max(width, height), 900 / Math.min(width, height)),
    Math.sqrt(MAX_PIXELS / (width * height)),
  );
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The photo ready to upload. Errors carry a message meant for the user. */
export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") && !/\.hei[cf]$/i.test(file.name)) {
    throw new Error("That is not a photo. Pick a JPEG or PNG.");
  }
  if (file.size > MAX_ORIGINAL_BYTES) throw new Error("That photo is over 40 MB. Try a smaller one.");

  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This browser can't open that photo. Save it as JPEG or PNG, or send a screenshot of it.");
  });
  try {
    // Only JPEG goes as it is: other types get a white background and become JPEG.
    if (file.type === "image/jpeg" && file.size <= 1024 * 1024 && bitmap.width * bitmap.height <= MAX_PIXELS) {
      return file;
    }
    let { width, height } = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    for (;;) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) break;
      context.fillStyle = "white";
      context.fillRect(0, 0, width, height);
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
      if (!blob) break;
      if (blob.size < MAX_UPLOAD_BYTES) {
        return new File([blob], `${file.name.replace(/\.[^.]*$/, "")}.jpg`, { type: "image/jpeg" });
      }
      width = Math.round(width * 0.8);
      height = Math.round(height * 0.8);
    }
    throw new Error("Could not prepare that photo. Try a smaller one.");
  } finally {
    bitmap.close();
  }
}
