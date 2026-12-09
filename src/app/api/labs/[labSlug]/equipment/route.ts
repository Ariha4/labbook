import { NextResponse } from "next/server";
import { createEquipmentSchema, listEquipmentQuerySchema } from "@/lib/equipment-schema";
import { getDb } from "@/server/db";
import { createEquipment, listEquipment } from "@/server/equipment";
import { handleRouteError, queryParams, readJson } from "@/server/http";

interface Context {
  params: Promise<{ labSlug: string }>;
}

/** GET /api/labs/:labSlug/equipment[?includeRetired=true] */
export async function GET(request: Request, { params }: Context) {
  try {
    const { labSlug } = await params;
    const query = listEquipmentQuerySchema.parse(queryParams(request));
    const equipment = await listEquipment(getDb(), labSlug, query);
    return NextResponse.json({ equipment });
  } catch (error) {
    return handleRouteError(error);
  }
}

/** POST /api/labs/:labSlug/equipment */
export async function POST(request: Request, { params }: Context) {
  try {
    const { labSlug } = await params;
    const input = createEquipmentSchema.parse(await readJson(request));
    const equipment = await createEquipment(getDb(), labSlug, input);
    return NextResponse.json(equipment, {
      status: 201,
      headers: { Location: `/api/labs/${labSlug}/equipment/${equipment.id}` },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
