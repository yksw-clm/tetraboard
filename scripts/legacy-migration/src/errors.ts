export class MigrationError extends Error {}

export function violation(file: string, line: number, rule: string): never {
  throw new MigrationError(`${file}:${line}: ${rule}`);
}
