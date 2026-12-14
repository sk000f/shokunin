import { readFileSync } from 'node:fs';
import type { z } from 'zod';

export function readHookInput<T extends z.ZodType>(schema: T): z.infer<T> {
  return schema.parse(JSON.parse(readFileSync(0, 'utf8')));
}

export function writeJson(value: object): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}
