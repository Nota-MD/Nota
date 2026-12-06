export function parentDirectory(path: string): string | null {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut <= 0 ? null : path.slice(0, cut);
}

export function combinePath(directory: string, name: string): string {
  const windows =
    directory.startsWith("\\\\") ||
    /^[a-zA-Z]:[\\/]/.test(directory) ||
    directory.includes("\\");
  const separator = windows ? "\\" : "/";
  const left = directory.replace(/[\\/]+$/, "");
  const right = name
    .replace(/^[\\/]+/, "")
    .replaceAll(windows ? "/" : "\\", separator);
  return left ? `${left}${separator}${right}` : `${separator}${right}`;
}
