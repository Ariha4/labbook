import { describe, expect, it } from "vitest";
import {
  NAME_MAX,
  createEquipmentSchema,
  listEquipmentQuerySchema,
  updateEquipmentSchema,
} from "./equipment-schema";

describe("createEquipmentSchema", () => {
  it("trims the name and leaves omitted optional fields out", () => {
    const result = createEquipmentSchema.parse({ name: "  Confocal microscope " });
    expect(result).toEqual({ name: "Confocal microscope" });
  });

  it("rejects a missing, empty or whitespace-only name", () => {
    expect(createEquipmentSchema.safeParse({}).success).toBe(false);
    expect(createEquipmentSchema.safeParse({ name: "" }).success).toBe(false);
    expect(createEquipmentSchema.safeParse({ name: "   " }).success).toBe(false);
  });

  it("enforces the name length limit after trimming", () => {
    const atLimit = "x".repeat(NAME_MAX);
    expect(createEquipmentSchema.safeParse({ name: ` ${atLimit} ` }).success).toBe(true);
    expect(createEquipmentSchema.safeParse({ name: `${atLimit}x` }).success).toBe(false);
  });

  it("stores blank optional text as null", () => {
    const result = createEquipmentSchema.parse({
      name: "qPCR",
      description: "   ",
      location: "",
    });
    expect(result.description).toBeNull();
    expect(result.location).toBeNull();
  });

  it("rejects non-string values", () => {
    expect(createEquipmentSchema.safeParse({ name: 42 }).success).toBe(false);
    expect(createEquipmentSchema.safeParse({ name: "qPCR", location: 4 }).success).toBe(
      false,
    );
  });

  it("rejects unknown keys instead of dropping them", () => {
    const result = createEquipmentSchema.safeParse({ name: "qPCR", labId: "other-lab" });
    expect(result.success).toBe(false);
  });

  it("does not let a new instrument be created already retired", () => {
    expect(createEquipmentSchema.safeParse({ name: "qPCR", active: false }).success).toBe(
      false,
    );
  });
});

describe("updateEquipmentSchema", () => {
  it("keeps omitted fields undefined so they are left unchanged", () => {
    const result = updateEquipmentSchema.parse({ location: "Bench 2" });
    expect(result).toEqual({ location: "Bench 2" });
  });

  it("treats null and blank strings as clearing the field", () => {
    expect(updateEquipmentSchema.parse({ description: null }).description).toBeNull();
    expect(updateEquipmentSchema.parse({ description: " " }).description).toBeNull();
  });

  it("accepts retiring and restoring", () => {
    expect(updateEquipmentSchema.parse({ active: false }).active).toBe(false);
    expect(updateEquipmentSchema.parse({ active: true }).active).toBe(true);
  });

  it("rejects an empty update", () => {
    const result = updateEquipmentSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/at least one field/);
  });

  it("rejects clearing the name", () => {
    expect(updateEquipmentSchema.safeParse({ name: "" }).success).toBe(false);
    expect(updateEquipmentSchema.safeParse({ name: null }).success).toBe(false);
  });

  it("rejects a string where a boolean is expected", () => {
    expect(updateEquipmentSchema.safeParse({ active: "false" }).success).toBe(false);
  });
});

describe("listEquipmentQuerySchema", () => {
  it("defaults to hiding retired equipment", () => {
    expect(listEquipmentQuerySchema.parse({})).toEqual({ includeRetired: false });
  });

  it("parses the literal words true and false", () => {
    expect(
      listEquipmentQuerySchema.parse({ includeRetired: "true" }).includeRetired,
    ).toBe(true);
    expect(
      listEquipmentQuerySchema.parse({ includeRetired: "false" }).includeRetired,
    ).toBe(false);
  });

  it("rejects other spellings and unknown parameters", () => {
    expect(listEquipmentQuerySchema.safeParse({ includeRetired: "1" }).success).toBe(
      false,
    );
    expect(listEquipmentQuerySchema.safeParse({ includeRetierd: "true" }).success).toBe(
      false,
    );
  });
});
