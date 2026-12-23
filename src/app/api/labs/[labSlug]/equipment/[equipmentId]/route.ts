import { NextResponse } from "next/server";
import { updateEquipmentSchema } from "@/lib/equipment-schema";
import { requireLabPermission } from "@/server/authz";
import { getDb } from "@/server/db";
import { getEquipment, retireEquipment, updateEquipment } from "@/server/equipment";
import { readJson } from "@/server/http";
import { withUser } from "@/server/session";

type Params = { labSlug: string; equipmentId: string };

/** GET /api/labs/:labSlug/equipment/:equipmentId (any lab member; includes retired) */
export const GET = withUser<Params>(
  async (_request, { labSlug, equipmentId }, userId) => {
    const db = getDb();
    const { labId } = await requireLabPermission(db, labSlug, userId, "lab:read");
    return NextResponse.json(await getEquipment(db, labId, equipmentId));
  },
);

/** PATCH /api/labs/:labSlug/equipment/:equipmentId (lab admins) */
export const PATCH = withUser<Params>(
  async (request, { labSlug, equipmentId }, userId) => {
    const db = getDb();
    const { labId } = await requireLabPermission(db, labSlug, userId, "equipment:manage");
    const input = updateEquipmentSchema.parse(await readJson(request));
    return NextResponse.json(await updateEquipment(db, labId, equipmentId, input));
  },
);

/** DELETE /api/labs/:labSlug/equipment/:equipmentId (lab admins; retires, see retireEquipment) */
export const DELETE = withUser<Params>(
  async (_request, { labSlug, equipmentId }, userId) => {
    const db = getDb();
    const { labId } = await requireLabPermission(db, labSlug, userId, "equipment:manage");
    return NextResponse.json(await retireEquipment(db, labId, equipmentId));
  },
);
