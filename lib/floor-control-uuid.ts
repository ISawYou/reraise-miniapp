export type FloorControlCrypto = Pick<Crypto, "getRandomValues"> & {
  randomUUID?: () => string;
};

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createFloorControlUuid(source?: FloorControlCrypto): string {
  const cryptoSource = source ?? globalThis.crypto;
  if (typeof cryptoSource?.randomUUID === "function") {
    try {
      const value = cryptoSource.randomUUID.call(cryptoSource);
      if (UUID_V4.test(value)) return value;
    } catch {
      // Some HTTP LAN contexts expose getRandomValues but not randomUUID.
    }
  }

  if (!cryptoSource || typeof cryptoSource.getRandomValues !== "function") {
    throw new Error("Secure random UUID generation is unavailable in this browser.");
  }

  const bytes = cryptoSource.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}
