// The packets of Unity's old network transport (UNET LLAPI), as far as Frantics uses it.
// See "UNET transport" in docs/protocol.md.

import { ByteReader, ByteWriter, FormatError } from './bytes.ts';

export const GAME_PORT = 7655;

interface SystemPacket {
  readonly packetId: number;
  readonly sessionId: number;
  readonly localConnection: number;
  readonly remoteConnection: number;
}

export interface Connect extends SystemPacket { readonly kind: 'connect'; readonly libraryVersion: number; readonly crc: number }
export interface Disconnect extends SystemPacket { readonly kind: 'disconnect'; readonly libraryVersion: number; readonly reason: number }

/** Times are in milliseconds. `sent` is the sender's clock, `lastReceived` is copied from the other side's last ping. */
export interface Ping extends SystemPacket {
  readonly kind: 'ping';
  readonly sent: number;
  readonly lastReceived: number;
  readonly sinceReceived: number;
  readonly internalDrop: number;
  readonly externalDrop: number;
  readonly remoteSessionId: number;
}

export interface DataPacket {
  readonly kind: 'data';
  readonly connectionId: number;
  readonly packetId: number;
  readonly sessionId: number;
  readonly ack: Ack;
  readonly messages: readonly TransportMessage[];
}

export interface Ack { readonly messageId: number; readonly bits: number }

export interface TransportMessage {
  readonly channel: number;
  /** Only messages on a reliable channel have an ID. It is what gets acked. */
  readonly messageId: number | null;
  readonly orderId: number;
  /** Usually one. The console sometimes combines several small messages. */
  readonly payloads: readonly Uint8Array[];
}

export type Packet = Connect | Disconnect | Ping | DataPacket;

/** Unity's names for the reasons in a disconnect packet. */
export const DISCONNECT_REASONS: readonly string[] = ['Ok', 'WrongHost', 'WrongConnection', 'WrongChannel', 'NoResources', 'BadMessage',
  'Timeout', 'MessageToLong', 'WrongOperation', 'VersionMismatch', 'CRCMismatch', 'DNSFailure', 'UsageError'];

const RELIABLE = 0;
const STATE_UPDATE = 1;
const COMBINED = 254;
const RELIABLE_GROUP = 255;

export function readPacket(bytes: Uint8Array): Packet {
  const reader = new ByteReader(bytes);
  const connectionId = reader.u16be();
  const packet = connectionId === 0 ? readSystemPacket(reader) : readDataPacket(reader, connectionId);
  if (reader.left > 0) throw new FormatError(`${reader.left} bytes too many in a ${packet.kind} packet`);
  return packet;
}

function readSystemPacket(reader: ByteReader): Packet {
  const type = reader.u8();
  const header = { packetId: reader.u16be(), sessionId: reader.u16be(), localConnection: reader.u16be(), remoteConnection: reader.u16be() };
  switch (type) {
    case 1: return { kind: 'connect', ...header, libraryVersion: reader.u32be(), crc: reader.u32be() };
    // Here, unlike in a connect packet, the version is little-endian.
    case 3: return { kind: 'disconnect', ...header, libraryVersion: reader.u32le(), reason: reader.u8() };
    case 4: return {
      kind: 'ping', ...header, sent: reader.u32be(), lastReceived: reader.u32be(), sinceReceived: reader.u32be(),
      internalDrop: reader.u8(), externalDrop: reader.u8(),
      remoteSessionId: reader.u16le(), // the only number in the transport with its bytes swapped
    };
    default: throw new FormatError(`unknown system packet of type ${type}`);
  }
}

function readDataPacket(reader: ByteReader, connectionId: number): DataPacket {
  const header = { packetId: reader.u16be(), sessionId: reader.u16be(), ack: { messageId: reader.u16be(), bits: reader.u32be() } };
  const messages: TransportMessage[] = [];
  while (reader.left > 0) {
    const channel = reader.u8();
    const content = new ByteReader(reader.take(readLength(reader)));
    if (channel === RELIABLE_GROUP) {
      while (content.left > 0) messages.push(readReliable(content));
    } else if (channel === STATE_UPDATE) {
      messages.push({ channel, messageId: null, orderId: content.u8(), payloads: [content.take(content.left)] });
    } else {
      throw new FormatError(`channel ${channel} outside a group`);
    }
  }
  return { kind: 'data', connectionId, ...header, messages };
}

function readReliable(group: ByteReader): TransportMessage {
  const messageId = group.u16be();
  const marker = group.u8();
  const channel = marker === COMBINED ? group.u8() : marker;
  if (channel !== RELIABLE) throw new FormatError(`channel ${channel} in a group of reliable messages`);
  const content = new ByteReader(group.take(readLength(group))); // the length counts the order ID too
  const orderId = content.u8();
  const payloads: Uint8Array[] = [];
  if (marker === COMBINED) while (content.left > 0) payloads.push(content.take(readLength(content)));
  else payloads.push(content.take(content.left));
  return { channel, messageId, orderId, payloads };
}

/** One byte up to 127, otherwise two bytes with the top bit set. */
function readLength(reader: ByteReader): number {
  const first = reader.u8();
  return first < 0x80 ? first : ((first & 0x7f) << 8) | reader.u8();
}

/** The message ID of an ack is the end of a window of 32 messages. The highest bit stands for the first of them. */
export function ackedMessages(ack: Ack): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 32; i++) if ((ack.bits >>> (31 - i)) & 1) ids.push((ack.messageId - 31 + i) & 0xffff);
  return ids;
}

/** The counterpart of readPacket. */
export function writePacket(packet: Packet): Uint8Array {
  const writer = new ByteWriter();
  if (packet.kind === 'data') writeDataPacket(writer, packet);
  else writeSystemPacket(writer, packet);
  return writer.finish();
}

function writeSystemPacket(writer: ByteWriter, packet: Connect | Disconnect | Ping): void {
  writer.u16be(0);
  writer.u8({ connect: 1, disconnect: 3, ping: 4 }[packet.kind]);
  for (const number of [packet.packetId, packet.sessionId, packet.localConnection, packet.remoteConnection]) writer.u16be(number);
  if (packet.kind === 'ping') {
    for (const time of [packet.sent, packet.lastReceived, packet.sinceReceived]) writer.u32be(time);
    writer.u8(packet.internalDrop);
    writer.u8(packet.externalDrop);
    writer.u16le(packet.remoteSessionId);
  } else if (packet.kind === 'connect') {
    writer.u32be(packet.libraryVersion);
    writer.u32be(packet.crc);
  } else {
    writer.u32le(packet.libraryVersion);
    writer.u8(packet.reason);
  }
}

function writeDataPacket(writer: ByteWriter, packet: DataPacket): void {
  for (const number of [packet.connectionId, packet.packetId, packet.sessionId, packet.ack.messageId]) writer.u16be(number);
  writer.u32be(packet.ack.bits);
  for (const message of packet.messages) {
    if (message.messageId === null) {
      writer.u8(message.channel);
      writeWithOrder(writer, message.orderId, message.payloads[0]!);
      continue;
    }
    const reliable = writeReliable(message.messageId, message); // each one gets a group of its own
    writer.u8(RELIABLE_GROUP);
    writeLength(writer, reliable.length);
    writer.put(reliable);
  }
}

function writeReliable(messageId: number, { channel, orderId, payloads }: TransportMessage): Uint8Array {
  const writer = new ByteWriter();
  writer.u16be(messageId);
  if (payloads.length === 1) {
    writer.u8(channel);
    writeWithOrder(writer, orderId, payloads[0]!);
    return writer.finish();
  }
  const content = new ByteWriter();
  for (const payload of payloads) {
    writeLength(content, payload.length);
    content.put(payload);
  }
  writer.u8(COMBINED);
  writer.u8(channel);
  writeWithOrder(writer, orderId, content.finish());
  return writer.finish();
}

function writeWithOrder(writer: ByteWriter, orderId: number, content: Uint8Array): void {
  writeLength(writer, 1 + content.length);
  writer.u8(orderId);
  writer.put(content);
}

function writeLength(writer: ByteWriter, length: number): void {
  if (length > 0x7fff) throw new RangeError(`${length} bytes don't fit into a packet`);
  if (length < 0x80) return writer.u8(length);
  writer.u8(0x80 | length >> 8);
  writer.u8(length & 0xff);
}
