import { expect, test } from 'vitest';
import { oversizedFiles } from './file-size.ts';

test('flags a file that the diff pushes over the limit', (): void => {
  // Act
  const files = oversizedFiles([{ path: 'a.ts', before: 990, after: 1001 }], 1000);

  // Assert
  expect(files).toEqual(['a.ts grew from 990 to 1001 lines (limit 1000)']);
});

test('flags a new file over the limit', (): void => {
  // Act
  const files = oversizedFiles([{ path: 'new.ts', before: null, after: 1200 }], 1000);

  // Assert
  expect(files).toEqual(['new.ts is new with 1200 lines (limit 1000)']);
});

test('flags a file already over the limit that grows', (): void => {
  // Act
  const files = oversizedFiles([{ path: 'big.ts', before: 1500, after: 1510 }], 1000);

  // Assert
  expect(files).toHaveLength(1);
});

test('allows a file already over the limit that does not grow', (): void => {
  // Act
  const files = oversizedFiles([{ path: 'big.ts', before: 1500, after: 1490 }], 1000);

  // Assert
  expect(files).toEqual([]);
});

test('allows a file at the limit', (): void => {
  // Act
  const files = oversizedFiles([{ path: 'a.ts', before: 10, after: 1000 }], 1000);

  // Assert
  expect(files).toEqual([]);
});
