/**
 * Authorization: turning "this user wants to act in the lab at this URL" into
 * either a role to check against, or an error.
 *
 * A lab the caller doesn't belong to answers 404, exactly like a lab that doesn't
 * exist, so outsiders can't use the API to discover which lab slugs are real.
 * Members who try something their role doesn't allow get 403: they already know
 * the lab exists, and "you can't do that" is more useful than "not found".
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { can, type LabAction, type LabRole } from "@/lib/permissions";
import { ForbiddenError, NotFoundError } from "./http";

/** What a route handler knows once the caller is confirmed to be in the lab. */
export interface LabAccess {
  labId: string;
  userId: string;
  role: LabRole;
}

export async function requireMembership(
  db: PrismaClient,
  labSlug: string,
  userId: string,
): Promise<LabAccess> {
  // One query by the (lab slug, user) pair: a missing lab and a missing
  // membership both come back empty and take the same path below.
  const membership = await db.membership.findFirst({
    where: { userId, lab: { slug: labSlug } },
    select: { labId: true, role: true },
  });
  if (!membership) throw new NotFoundError("lab not found");
  return { labId: membership.labId, userId, role: membership.role };
}

/** Like requireMembership, and also checks the caller's role allows `action`. */
export async function requireLabPermission(
  db: PrismaClient,
  labSlug: string,
  userId: string,
  action: LabAction,
): Promise<LabAccess> {
  const access = await requireMembership(db, labSlug, userId);
  if (!can(access.role, action)) {
    throw new ForbiddenError("your role in this lab doesn't allow this");
  }
  return access;
}
