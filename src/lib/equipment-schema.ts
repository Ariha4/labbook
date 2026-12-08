/**
 * Validation for equipment API input.
 *
 * Request bodies are untrusted, so every route parses them through one of these
 * schemas before touching the database. The schemas are strict: unknown keys are
 * rejected rather than silently dropped, so a client can't sneak in fields like
 * `labId` or `id`, and a typo such as `locaton` fails loudly instead of being
 * ignored.
 */
import { z } from "zod";

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 2000;
export const LOCATION_MAX = 200;

const name = z
  .string()
  .trim()
  .min(1, "name is required")
  .max(NAME_MAX, `name must be at most ${NAME_MAX} characters`);

/**
 * An optional free-text field. `undefined` means "not provided" (leave it alone
 * on update); `null`, `""` and whitespace-only strings all mean "clear it" and
 * are stored as NULL, so the database never holds a mix of NULL and "".
 */
function optionalText(field: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, `${field} must be at most ${max} characters`)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value));
}

export const createEquipmentSchema = z.strictObject({
  name,
  description: optionalText("description", DESCRIPTION_MAX),
  location: optionalText("location", LOCATION_MAX),
});

export const updateEquipmentSchema = z
  .strictObject({
    name: name.optional(),
    description: optionalText("description", DESCRIPTION_MAX),
    location: optionalText("location", LOCATION_MAX),
    // Retire or restore. Retired equipment keeps its bookings but can't be booked.
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "provide at least one field to update",
  });

export const listEquipmentQuerySchema = z.strictObject({
  // Query strings are always text, so accept only the literal words.
  includeRetired: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});

export type CreateEquipmentInput = z.infer<typeof createEquipmentSchema>;
export type UpdateEquipmentInput = z.infer<typeof updateEquipmentSchema>;
export type ListEquipmentQuery = z.infer<typeof listEquipmentQuerySchema>;
