export const avatarFileTypes = 'image/png,image/jpeg,image/webp,image/gif,image/avif';

export function loadAvatarBitmap(file: File): Promise<ImageBitmap> {
  if (!file.type.startsWith('image/') || file.size > 16 * 1024 * 1024) {
    return Promise.reject(new Error('Unsupported avatar image'));
  }
  return createImageBitmap(file);
}

export function drawAvatarCrop(canvas: HTMLCanvasElement, source: ImageBitmap, zoom = 100): void {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  const side = (Math.min(source.height, source.width) * 100) / zoom;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    source,
    (source.width - side) / 2,
    (source.height - side) / 2,
    side,
    side,
    0,
    0,
    canvas.width,
    canvas.height,
  );
}

export async function avatarPng(file: File): Promise<string> {
  const source = await loadAvatarBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    drawAvatarCrop(canvas, source);
    const image = canvas.toDataURL('image/png').split(',')[1];
    if (!image) throw new Error('Avatar image encoding failed');
    return image;
  } finally {
    source.close();
  }
}
