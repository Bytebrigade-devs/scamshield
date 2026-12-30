"use client";

export async function downloadAdminCsv(path: string, filename: string) {
  try {
    const response = await fetch(path, { method: "POST", cache: "no-store" });
    if (response.status === 401 || response.status === 403) return "Administrator access is required to export.";
    if (response.status === 413) return "Narrow the filters before exporting.";
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("text/csv")) {
      return "CSV export failed. Try again.";
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return null;
  } catch {
    return "CSV export failed. Try again.";
  }
}
