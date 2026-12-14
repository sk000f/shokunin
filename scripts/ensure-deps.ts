// SessionStart hook. A plugin installed from GitHub is a clone without
// node_modules, and the other hook scripts import zod. This installs the
// runtime dependencies once for each installed version of the plugin. It uses
// only Node built-ins, so that it runs before the install.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

if (!existsSync(join(root, 'node_modules', 'zod'))) {
  const result = spawnSync('pnpm', ['install', '--prod', '--frozen-lockfile'], {
    cwd: root,
    stdio: ['ignore', 2, 2],
  });
  if (result.status !== 0) {
    process.stderr.write(
      `shokunin: could not install its dependencies, so its hooks cannot run. Run \`pnpm install --prod\` in ${root}.\n`,
    );
    process.exitCode = 1;
  }
}
