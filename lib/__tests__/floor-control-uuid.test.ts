import { describe, expect, it, vi } from "vitest";
import { createFloorControlUuid } from "../floor-control-uuid";

describe("createFloorControlUuid", () => {
  it("uses native randomUUID when the HTTP context exposes it", () => {
    const randomUUID = vi.fn(() => "123e4567-e89b-42d3-a456-426614174000");
    const getRandomValues = vi.fn();
    expect(createFloorControlUuid({ randomUUID, getRandomValues })).toBe("123e4567-e89b-42d3-a456-426614174000");
    expect(randomUUID).toHaveBeenCalledOnce();
    expect(getRandomValues).not.toHaveBeenCalled();
  });

  it("creates an RFC 4122 UUID v4 from getRandomValues when randomUUID is absent", () => {
    const source = {
      getRandomValues: vi.fn((bytes: Uint8Array) => {
        bytes.fill(0);
        return bytes;
      }),
    };
    const value = createFloorControlUuid(source);
    expect(value).toBe("00000000-0000-4000-8000-000000000000");
    expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(source.getRandomValues).toHaveBeenCalledOnce();
  });

  it("falls back securely if native randomUUID is present but unusable", () => {
    const source = {
      randomUUID: () => "not-a-uuid",
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0x7f);
        return bytes;
      },
    };
    expect(createFloorControlUuid(source)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it("fails closed when no secure randomness source exists", () => {
    expect(() => createFloorControlUuid({} as never)).toThrow(/Secure random UUID/);
  });

  it("fails closed when the browser exposes no crypto object", () => {
    vi.stubGlobal("crypto", undefined);
    try {
      expect(() => createFloorControlUuid()).toThrow(/Secure random UUID/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
