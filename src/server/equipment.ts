/**
 * Equipment data access. Route handlers stay thin and call these functions.
 *
 * Callers pass the id of a lab the user has already been authorized for (see
 * authz.ts), and every query is scoped by that lab as well as the equipment id. Looking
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

export async function findScopedEquipmentId(
  db: PrismaClient,
  labId: string,
  equipmentId: string,
): Promise<string> {
  const item = await db.equipment.findFirst({
    where: { id: equipmentId, labId },
    select: { id: true },
  });
  if (!item) throw new NotFoundError("equipment not found");
  return item.id;
}

export async function listEquipment(
  db: PrismaClient,
  labId: string,
  { includeRetired }: ListEquipmentQuery,
) {
  return db.equipment.findMany({
    where: { labId, ...(includeRetired ? {} : { active: true }) },
    orderBy: { name: "asc" },
    select: equipmentFields,
  });
}

export async function getEquipment(db: PrismaClient, labId: string, equipmentId: string) {
  const id = await findScopedEquipmentId(db, labId, equipmentId);
  return db.equipment.findUniqueOrThrow({ where: { id }, select: equipmentFields });
}

export async function createEquipment(
  db: PrismaClient,
  labId: string,
  input: CreateEquipmentInput,
) {
  return db.equipment.create({ data: { ...input, labId }, select: equipmentFields });
}

export async function updateEquipment(
  db: PrismaClient,
  labId: string,
  equipmentId: string,
  input: UpdateEquipmentInput,
) {
  const id = await findScopedEquipmentId(db, labId, equipmentId);
  return db.equipment.update({ where: { id }, data: input, select: equipmentFields });
}

/**
 * "Delete" retires the equipment instead of removing the row: deleting it would
 * cascade to its bookings and erase the lab's history of who used what, when.
 * Retiring is idempotent, and `PATCH { active: true }` restores it.
 */
export async function retireEquipment(
  db: PrismaClient,
  labId: string,
  equipmentId: string,
) {
  const id = await findScopedEquipmentId(db, labId, equipmentId);
  return db.equipment.update({
    where: { id },
    data: { active: false },
    select: equipmentFields,
  });
}
