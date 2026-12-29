// Reads and writes the numbers and bytes of a packet. Every read checks the length first, because a packet can contain
// anything.

/** The bytes don't have the format we expect. */
export class FormatError extends Error {}

export class ByteReader {
  readonly bytes: Uint8Array;
  readonly #view: DataView;
  #position = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get left(): number {
    return this.bytes.length - this.#position;
  }

  take(length: number): Uint8Array {
    const start = this.#skip(length);
    return this.bytes.subarray(start, start + length);
  }

  u8(): number { return this.#view.getUint8(this.#skip(1)); }

  // Big-endian: the transport's headers.
  u16be(): number { return this.#view.getUint16(this.#skip(2)); }
  u32be(): number { return this.#view.getUint32(this.#skip(4)); }

  // Little-endian: the game's messages, and one number of the transport.
  u16le(): number { return this.#view.getUint16(this.#skip(2), true); }
  u32le(): number { return this.#view.getUint32(this.#skip(4), true); }
  i32le(): number { return this.#view.getInt32(this.#skip(4), true); }
  f32le(): number { return this.#view.getFloat32(this.#skip(4), true); }

  #skip(length: number): number {
    if (length > this.left) throw new FormatError(`${length} bytes expected, ${this.left} left`);
    const start = this.#position;
    this.#position += length;
    return start;
  }
}

/** Collects the bytes of a packet. */
export class ByteWriter {
  #bytes = new Uint8Array(64);
  #view = new DataView(this.#bytes.buffer);
  #length = 0;

  get length(): number {
    return this.#length;
  }

  /** Returns a copy of everything written so far. */
  finish(): Uint8Array {
    return this.#bytes.slice(0, this.#length);
  }

  put(bytes: Uint8Array): void {
    const start = this.#grow(bytes.length);
    this.#bytes.set(bytes, start);
  }

  // #grow can replace the view, so it has to run first.
  u8(value: number): void { const at = this.#grow(1); this.#view.setUint8(at, value); }
  u16be(value: number): void { const at = this.#grow(2); this.#view.setUint16(at, value); }
  u32be(value: number): void { const at = this.#grow(4); this.#view.setUint32(at, value); }
  u16le(value: number): void { const at = this.#grow(2); this.#view.setUint16(at, value, true); }
  u32le(value: number): void { const at = this.#grow(4); this.#view.setUint32(at, value, true); }
  i32le(value: number): void { const at = this.#grow(4); this.#view.setInt32(at, value, true); }
  f32le(value: number): void { const at = this.#grow(4); this.#view.setFloat32(at, value, true); }

  #grow(length: number): number {
    const start = this.#length;
    this.#length += length;
    if (this.#length > this.#bytes.length) {
      const bigger = new Uint8Array(Math.max(this.#length, 2 * this.#bytes.length));
      bigger.set(this.#bytes);
      this.#bytes = bigger;
      this.#view = new DataView(bigger.buffer);
    }
    return start;
  }
}
