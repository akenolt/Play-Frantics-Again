// What the QR code tells a phone, so that it finds the relay without any help. Both the page and the relay use this file.

export interface Invitation {
  /** Page and relay understand each other if both have the same. relay/page.ts makes it. */
  readonly version: number;
  readonly address: string;
  readonly port: number;
  /** Hexadecimal digits, like the fingerprint. */
  readonly password: string;
  /** The SHA-256 hash of the relay's certificate. Nobody else can have the key for it. */
  readonly fingerprint: string;
}

/** 56 bytes in Base64, but with letters that can stand in a link. */
const INVITATION = /^[\w-]{75}$/;
/** The digits of version, address, port, password and fingerprint. */
const PARTS = /^(.{4})(.{8})(.{4})(.{32})(.{64})$/;

const toHex = (number: number, digits: number): string => number.toString(16).padStart(digits, '0');
const toNumber = (digits: string): number => parseInt(digits, 16);
const inPairs = (digits: string): string[] => digits.match(/../g) ?? [];

export function writeInvitation({ version, address, port, password, fingerprint }: Invitation): string {
  const digits = [toHex(version, 4), ...address.split('.').map((part) => toHex(Number(part), 2)), toHex(port, 4), password, fingerprint].join('');
  return btoa(String.fromCharCode(...inPairs(digits).map(toNumber))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Returns null if this isn't an invitation. */
export function readInvitation(text: string): Invitation | null {
  if (!INVITATION.test(text)) return null;
  const bytes = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const [, version, address, port, password, fingerprint] = PARTS.exec(Array.from(bytes, (byte) => toHex(byte.charCodeAt(0), 2)).join('')) as unknown as string[];
  return { version: toNumber(version!), address: inPairs(address!).map(toNumber).join('.'), port: toNumber(port!), password: password!, fingerprint: fingerprint! };
}
