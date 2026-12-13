// A minimal reader for the protobuf wire format: enough to walk a message by
// field number without generated code.

export type Field =
  | { wire: 0; value: bigint }
  | { wire: 1; value: Uint8Array }
  | { wire: 2; value: Uint8Array }
  | { wire: 5; value: Uint8Array };

export class Message {
  private fields = new Map<number, Field[]>();

  constructor(bytes: Uint8Array) {
    let p = 0;
    const end = bytes.length;
    const varint = (): bigint => {
      let result = 0n;
      let shift = 0n;
      for (;;) {
        if (p >= end) throw new Error('Unexpected end of data');
        const b = bytes[p++];
        result |= BigInt(b & 0x7f) << shift;
        if (!(b & 0x80)) return result;
        shift += 7n;
        if (shift > 70n) throw new Error('Malformed number');
      }
    };
    const take = (len: number): Uint8Array => {
      if (len < 0 || p + len > end) throw new Error('Unexpected end of data');
      const slice = bytes.subarray(p, p + len);
      p += len;
      return slice;
    };

    while (p < end) {
      const key = Number(varint());
      const num = key >>> 3;
      const wire = key & 7;
      let field: Field;
      if (wire === 0) field = { wire, value: varint() };
      else if (wire === 1) field = { wire, value: take(8) };
      else if (wire === 2) field = { wire, value: take(Number(varint())) };
      else if (wire === 5) field = { wire, value: take(4) };
      else throw new Error(`Unsupported wire type ${wire}`);
      if (num === 0) throw new Error('Malformed field');
      const list = this.fields.get(num);
      if (list) list.push(field);
      else this.fields.set(num, [field]);
    }
  }

  private last(num: number): Field | undefined {
    const list = this.fields.get(num);
    return list?.[list.length - 1];
  }

  has(num: number): boolean {
    return this.fields.has(num);
  }

  bytes(num: number): Uint8Array | null {
    const f = this.last(num);
    return f?.wire === 2 ? f.value : null;
  }

  string(num: number): string {
    const b = this.bytes(num);
    return b ? new TextDecoder().decode(b) : '';
  }

  number(num: number): number {
    const f = this.last(num);
    return f?.wire === 0 ? Number(f.value) : 0;
  }

  bool(num: number): boolean {
    return this.number(num) !== 0;
  }

  float(num: number): number {
    const f = this.last(num);
    if (f?.wire !== 5) return 0;
    return new DataView(f.value.buffer, f.value.byteOffset, 4).getFloat32(0, true);
  }

  message(num: number): Message | null {
    const b = this.bytes(num);
    if (!b) return null;
    try {
      return new Message(b);
    } catch {
      return null;
    }
  }

  messages(num: number): Message[] {
    const out: Message[] = [];
    for (const f of this.fields.get(num) ?? []) {
      if (f.wire !== 2) continue;
      try {
        out.push(new Message(f.value));
      } catch {
        /* not a message after all */
      }
    }
    return out;
  }
}
