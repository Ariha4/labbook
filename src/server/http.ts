/**
 * Shared plumbing for JSON route handlers: reading bodies, and turning the
 * errors that handlers throw into consistent HTTP responses.
 *
 * Every error response has the shape `{ error: string, issues?: [...] }`, so
 * clients (and the UI later) only have to handle one format.
 */
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";

/** Thrown when a resource doesn't exist, or exists but outside the caller's lab. */
export class NotFoundError extends Error {
  override name = "NotFoundError";
}

/** Thrown when nobody is signed in. */
export class UnauthorizedError extends Error {
  override name = "UnauthorizedError";
}

/** Thrown when the caller is in the lab but their role doesn't allow the action. */
export class ForbiddenError extends Error {
  override name = "ForbiddenError";
}

/**
 * Thrown when the request is valid but clashes with the current state, such as
 * a booking that overlaps another. `details` are merged into the response body.
 */
export class ConflictError extends Error {
  override name = "ConflictError";
  constructor(
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Thrown when the request itself can't be understood (e.g. malformed JSON). */
export class BadRequestError extends Error {
  override name = "BadRequestError";
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export function errorResponse(
  status: number,
  error: string,
  issues?: ValidationIssue[],
): NextResponse {
  return NextResponse.json(issues ? { error, issues } : { error }, { status });
}

/** Parse a request body as JSON, rejecting empty or malformed bodies with a 400. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim() === "") {
    throw new BadRequestError("request body must be JSON");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new BadRequestError("request body is not valid JSON");
  }
}

/** Read URL query parameters into a plain object for schema validation. */
export function queryParams(request: Request): Record<string, string> {
  return Object.fromEntries(new URL(request.url).searchParams);
}

/**
 * Map an error thrown inside a route handler to a response. Anything we don't
 * recognise is a bug: log it and return a generic 500 without leaking details.
 */
export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return errorResponse(
      400,
      "validation failed",
      error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  if (error instanceof BadRequestError) {
    return errorResponse(400, error.message);
  }
  if (error instanceof UnauthorizedError) {
    return errorResponse(401, error.message);
  }
  if (error instanceof ForbiddenError) {
    return errorResponse(403, error.message);
  }
  if (error instanceof NotFoundError) {
    return errorResponse(404, error.message);
  }
  if (error instanceof ConflictError) {
    return NextResponse.json({ ...error.details, error: error.message }, { status: 409 });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Unique constraint violation. The database is the source of truth here: an
    // "is this name taken?" check in application code would race with a
    // concurrent insert, the constraint can't.
    if (error.code === "P2002") {
      return errorResponse(409, "a record with these values already exists");
    }
    // "Record to update/delete not found", e.g. deleted between two queries.
    if (error.code === "P2025") {
      return errorResponse(404, "not found");
    }
  }
  console.error(error);
  return errorResponse(500, "internal server error");
}
