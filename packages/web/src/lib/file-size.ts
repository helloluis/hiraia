/** Friendly, whole-number file sizes for display only. Callers keep the exact byte counts
 * (manifests, checksums, data-bytes) and format them here at render time. Decimal units,
 * matching the site's existing `bytes / 1_000_000` MB figures. A file too small to show as
 * a whole megabyte steps down to KB (then bytes) instead of reading "0 MB". */
export function formatFileSize(bytes: number, separator = ' '): string {
  const mb = Math.round(bytes / 1_000_000);
  if (mb >= 1) return `${mb}${separator}MB`;
  const kb = Math.round(bytes / 1_000);
  if (kb >= 1) return `${kb}${separator}KB`;
  return `${Math.round(bytes)}${separator}B`;
}
