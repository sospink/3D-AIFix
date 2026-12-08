/** Remove internal acceptance labels from display text without changing stored records. */
export function displayName(name: string): string {
  return name.replace(/(?:\s*[·•｜|—–-]\s*)?(?:UI\s*)?验收/g, '').trim();
}
