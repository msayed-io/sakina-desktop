export type SaveResult = "gallery" | "shared" | "cancelled";
export async function saveHadithImage(blob: Blob, fileName: string): Promise<SaveResult> {
  const url = URL.createObjectURL(blob);
  try {
    if (navigator.share && typeof File !== "undefined") {
      await navigator.share({ title: "سَكِينَة", files: [new File([blob], fileName, { type: "image/png" })] });
      return "shared";
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    return "gallery";
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}
