/**
 * @file hub-password-utils.ts
 * @description Cryptographically strong client-side password generator for Super Admin
 *              Client Hub seat provisioning and password rotation workflows.
 * @module admin/components/client-hub/hub-password-utils
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_+=';
const ALL_CHARS = `${UPPER}${LOWER}${DIGITS}${SYMBOLS}`;

function getRandomInt(maxExclusive: number): number {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    let value = 0;
    do {
      globalThis.crypto.getRandomValues(buffer);
      value = buffer[0];
    } while (value >= limit);
    return value % maxExclusive;
  }
  return Math.floor(Math.random() * maxExclusive);
}

/**
 * Generates a 14-character password guaranteed to include uppercase, lowercase,
 * numeric, and symbol characters, exceeding the 10-character minimum schema rule.
 */
export function generateStrongHubPassword(length = 14): string {
  const safeLength = Math.max(10, length);
  const chars: string[] = [
    UPPER[getRandomInt(UPPER.length)],
    LOWER[getRandomInt(LOWER.length)],
    DIGITS[getRandomInt(DIGITS.length)],
    SYMBOLS[getRandomInt(SYMBOLS.length)],
  ];

  for (let i = chars.length; i < safeLength; i += 1) {
    chars.push(ALL_CHARS[getRandomInt(ALL_CHARS.length)]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = getRandomInt(i + 1);
    const temp = chars[i];
    chars[i] = chars[j];
    chars[j] = temp;
  }

  return chars.join('');
}
