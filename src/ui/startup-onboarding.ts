export function shouldShowStartupGuide(
  onboardingSeen: boolean,
  mode: string,
): boolean {
  if (onboardingSeen) return false;
  return (
    mode === "before-default" ||
    mode === "after-default" ||
    mode === "replace-welcome"
  );
}
