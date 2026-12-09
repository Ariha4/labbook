import { NextResponse } from "next/server";
import { updateEquipmentSchema } from "@/lib/equipment-schema";
import { getDb } from "@/server/db";
import { getEquipment, retireEquipment, updateEquipment } from "@/server/equipment";
import { handleRouteError, readJson } from "@/server/http";

interface Context {
  params: Promise<{ labSlug: string; equipmentId: string }>;
}

/** GET /api/labs/:labSlug/equipment/:equipmentId (includes retired equipment) */
export async function GET(_request: Request, { params }: Context) {
  try {
    const { labSlug, equipmentId } = await params;
    return NextResponse.json(await getEquipment(getDb(), labSlug, equipmentId));
  } catch (error) {
    return handleRouteError(error);
  }
}

/** PATCH /api/labs/:labSlug/equipment/:equipmentId */
export async function PATCH(request: Request, { params }: Context) {
  try {
    const { labSlug, equipmentId } = await params;
    const input = updateEquipmentSchema.parse(await readJson(request));
    return NextResponse.json(await updateEquipment(getDb(), labSlug, equipmentId, input));
  } catch (error) {
    return handleRouteError(error);
  }
}

/** DELETE /api/labs/:labSlug/equipment/:equipmentId (retires; see retireEquipment) */
export async function DELETE(_request: Request, { params }: Context) {
  try {
    const { labSlug, equipmentId } = await params;
    return NextResponse.json(await retireEquipment(getDb(), labSlug, equipmentId));
  } catch (error) {
    return handleRouteError(error);
  }
}
