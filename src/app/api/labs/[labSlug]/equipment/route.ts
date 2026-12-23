import { NextResponse } from "next/server";
import { createEquipmentSchema, listEquipmentQuerySchema } from "@/lib/equipment-schema";
import { requireLabPermission } from "@/server/authz";
import { getDb } from "@/server/db";
import { createEquipment, listEquipment } from "@/server/equipment";
import { queryParams, readJson } from "@/server/http";
import { withUser } from "@/server/session";

type Params = { labSlug: string };

/** GET /api/labs/:labSlug/equipment[?includeRetired=true] (any lab member) */
export const GET = withUser<Params>(async (request, { labSlug }, userId) => {
  const db = getDb();
  const { labId } = await requireLabPermission(db, labSlug, userId, "lab:read");
  const query = listEquipmentQuerySchema.parse(queryParams(request));
  return NextResponse.json({ equipment: await listEquipment(db, labId, query) });
});

/** POST /api/labs/:labSlug/equipment (lab admins) */
export const POST = withUser<Params>(async (request, { labSlug }, userId) => {
  const db = getDb();
  const { labId } = await requireLabPermission(db, labSlug, userId, "equipment:manage");
  const input = createEquipmentSchema.parse(await readJson(request));
  const equipment = await createEquipment(db, labId, input);
  return NextResponse.json(equipment, {
    status: 201,
    headers: { Location: `/api/labs/${labSlug}/equipment/${equipment.id}` },
  });
});
