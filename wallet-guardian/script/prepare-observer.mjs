// SPDX-License-Identifier: MIT
// Convert a browser-exported policy into a reviewable Sepolia -> Lasna deployment configuration.
// This script does not connect a wallet, request permissions, deploy, or broadcast transactions.
import { readFile } from 'node:fs/promises';
import { prepareObserver } from '../dashboard/observer-plan.mjs';
export { prepareObserver };

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  try {
    const file = process.argv[2];
    if (!file) throw new Error('Usage: node script/prepare-observer.mjs <policy.json> [quota] [v1|v2|guarded]');
    const policy = JSON.parse(await readFile(file, 'utf8'));
    console.log(JSON.stringify(prepareObserver(policy, Number(process.argv[3] ?? 5), process.argv[4]??'v1'), null, 2));
  } catch (error) {
    console.error(error.message); process.exitCode = 1;
  }
}
