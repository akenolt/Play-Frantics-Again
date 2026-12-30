import { stripTypeScriptTypes } from 'node:module';

/**
 * Removes the types from TypeScript, so that a browser can run the rest, and Node.js too in an installed package. Everything else stays at
 * its place. Node.js still calls its function for this experimental and says so on every start. Our tests notice if it changes.
 * @param {string} code
 * @returns {string}
 */
export function toJavaScript(code) {
  const { emitWarning } = process;
  process.emitWarning = () => {};
  try {
    return stripTypeScriptTypes(code);
  } finally {
    process.emitWarning = emitWarning;
  }
}
