/**
 * Client-side image compression & EXIF metadata stripping via HTMLCanvasElement.
 * Re-encoding through canvas naturally strips GPS/camera EXIF metadata before upload.
 */
export async function compressAndStripImage(
  file: File,
  maxDimension = 1600,
  quality = 0.82,
): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(
      1,
      maxDimension / Math.max(bitmap.width, bitmap.height, 1),
    )
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outType, quality),
    )
    if (!blob) return file
    const ext = outType === 'image/png' ? '.png' : '.jpg'
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'evidence'
    return new File([blob], `${baseName}${ext}`, { type: outType })
  } catch {
    return file
  }
}
