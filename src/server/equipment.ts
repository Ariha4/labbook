/**
 * Equipment data access. Route handlers stay thin and call these functions.
 *
 * Every query is scoped by the lab's slug as well as the equipment id. Looking
 * equipment up by id alone would let anyone who learns an id from another lab
 * read or edit it through this lab's URL (an "insecure direct object
 * reference"). Equipment from another lab is reported as not found, the same as
 * an id that doesn't exist, so the API doesn't reveal which ids are real.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type {
  CreateEquipmentInput,
  ListEquipmentQuery,
  UpdateEquipmentInput,
} from "@/lib/equipment-schema";
import { NotFoundError } from "./http";

/** Fields returned to API clients. Listed explicitly so new columns aren't leaked. */
const equipmentFields = {
  id: true,
  name: true,
  description: true,
  location: true,
  active: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function findLabId(db: PrismaClient, labSlug: string): Promise<string> {
  const lab = await db.lab.findUnique({ where: { slug: labSlug }, select: { id: true } });
  if (!lab) throw new NotFoundError("lab not found");
  return lab.id;
}

export async function findScopedEquipmentId(
  db: PrismaClient,
  labSlug: string,
  equipmentId: string,
): Promise<string> {
  const labId = await findLabId(db, labSlug);
  const item = await db.equipment.findFirst({
    where: { id: equipmentId, labId },
    select: { id: true },
  });
  if (!item) throw new NotFoundError("equipment not found");
  return item.id;
}

export async function listEquipment(
  db: PrismaClient,
  labSlug: string,
  { includeRetired }: ListEquipmentQuery,
) {
  const labId = await findLabId(db, labSlug);
  return db.equipment.findMany({
    where: { labId, ...(includeRetired ? {} : { active: true }) },
    orderBy: { name: "asc" },
    select: equipmentFields,
  });
}

export async function getEquipment(
  db: PrismaClient,
  labSlug: string,
  equipmentId: string,
) {
  const id = await findScopedEquipmentId(db, labSlug, equipmentId);
  return db.equipment.findUniqueOrThrow({ where: { id }, select: equipmentFields });
}

export async function createEquipment(
  db: PrismaClient,
  labSlug: string,
  input: CreateEquipmentInput,
) {
  const labId = await findLabId(db, labSlug);
  return db.equipment.create({ data: { ...input, labId }, select: equipmentFields });
}

export async function updateEquipment(
  db: PrismaClient,
  labSlug: string,
  equipmentId: string,
  input: UpdateEquipmentInput,
) {
  const id = await findScopedEquipmentId(db, labSlug, equipmentId);
  return db.equipment.update({ where: { id }, data: input, select: equipmentFields });
}

/**
 * "Delete" retires the equipment instead of removing the row: deleting it would
 * cascade to its bookings and erase the lab's history of who used what, when.
 * Retiring is idempotent, and `PATCH { active: true }` restores it.
 */
export async function retireEquipment(
  db: PrismaClient,
  labSlug: string,
  equipmentId: string,
) {
  const id = await findScopedEquipmentId(db, labSlug, equipmentId);
  return db.equipment.update({
    where: { id },
    data: { active: false },
    select: equipmentFields,
  });
}
