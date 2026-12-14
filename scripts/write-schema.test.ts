import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { renderSchema, SCHEMA_PATH } from './write-schema.ts';

test('the committed JSON schema matches the Zod schema', (): void => {
  // Arrange
  const committed = readFileSync(SCHEMA_PATH, 'utf8');

  // Act
  const rendered = renderSchema();

  // Assert
  expect(committed).toBe(rendered);
});
