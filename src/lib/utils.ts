export function cn(
  ...inputs: ReadonlyArray<string | false | null | undefined>
): string {
  return inputs.filter((value): value is string => Boolean(value)).join(" ");
}
