// Draws the QR code, for the terminal and for the page on the relay's own screen.

import { encode, renderSVG } from 'uqr';

/** Black on white, whatever colours the terminal has. Not every phone can read it the other way round. */
const [COLORS, RESET] = ['\x1b[38;5;16;48;5;231m', '\x1b[0m'];
/** First by the upper dot, then by the lower one. */
const DOTS = [[' ', '▄'], ['▀', '█']] as const;
/** How many white dots are around the code. A terminal has no room for the four that the standard wants, and phones don't need them. */
const [BORDER, FULL_BORDER] = [2, 4];

/** The code as the address of a picture, which stays sharp at any size. */
export function qrCodePicture(text: string): string {
  const picture = renderSVG(text, { border: FULL_BORDER, boostEcc: true }).replace('<svg ', '<svg shape-rendering="crispEdges" '); // no fine lines between the dots
  return `data:image/svg+xml,${encodeURIComponent(picture)}`;
}

/** The code as a text. Each character shows two dots, one above the other, because characters are about twice as high as wide. */
export function drawQrCode(text: string): string {
  const { data } = encode(text, { border: BORDER, boostEcc: true });
  const lines: string[] = [];
  for (let y = 0; y < data.length; y += 2) {
    const line = data[y]!.map((upper, x) => DOTS[upper ? 1 : 0][data[y + 1]?.[x] ? 1 : 0]).join('');
    lines.push(`${COLORS}${line}${RESET}`);
  }
  return lines.join('\n');
}
