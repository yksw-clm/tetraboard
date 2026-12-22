export function avatarTestCanvas(width = 400, height = 280) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const colors = context.createLinearGradient(0, 0, width, 0);
  colors.addColorStop(0, "#c22");
  colors.addColorStop(1, "#228");
  context.fillStyle = colors;
  context.fillRect(0, 0, width, height / 2);
  context.fillStyle = "#484";
  context.fillRect(0, height / 2, width, height / 2);
  return canvas;
}

export async function selectTestImage(input: HTMLInputElement) {
  const canvas = avatarTestCanvas();
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!)));
  selectAvatarFile(input, new File([blob], "test-avatar.png", { type: "image/png" }));
}

export function selectAvatarFile(input: HTMLInputElement, file: File) {
  const files = new DataTransfer();
  files.items.add(file);
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
