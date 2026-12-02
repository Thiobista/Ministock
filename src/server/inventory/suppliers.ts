import type { Prisma } from "@/generated/prisma/client";
import type { SupplierCreateInput, SupplierUpdateInput } from "@/lib/validation/inventory";
import { getDb } from "@/server/db";
import { isUniqueViolation } from "@/server/db-errors";
import { conflict, notFound } from "@/server/http/errors";
import { type Page, pageArgs, toPage } from "@/server/pagination";

/**
 * Suppliers are never deleted: future purchases will reference them.
 * They are archived (isActive = false) instead.
 */

export interface SupplierDto {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const NAME_INDEX = "Supplier_name_lower_key";
const duplicateName = () =>
  conflict("SUPPLIER_NAME_TAKEN", "A supplier with this name already exists.", {
    name: ["A supplier with this name already exists (names are not case-sensitive)."],
  });

const select = {
  id: true,
  name: true,
  contactPerson: true,
  phone: true,
  email: true,
  address: true,
  notes: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SupplierSelect;

function toDto(row: Prisma.SupplierGetPayload<{ select: typeof select }>): SupplierDto {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export async function listSuppliers(query: {
  q?: string;
  status: "active" | "archived" | "all";
  page: number;
  pageSize: number;
}): Promise<Page<SupplierDto>> {
  const where: Prisma.SupplierWhereInput = {
    ...(query.status === "all" ? {} : { isActive: query.status === "active" }),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { contactPerson: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q } },
            { email: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.supplier.findMany({ where, select, orderBy: { name: "asc" }, ...pageArgs(query.page, query.pageSize) }),
    db.supplier.count({ where }),
  ]);
  return toPage(rows.map(toDto), total, query.page, query.pageSize);
}

export async function getSupplier(id: string): Promise<SupplierDto> {
  const row = await getDb().supplier.findUnique({ where: { id }, select });
  if (!row) throw notFound("Supplier");
  return toDto(row);
}

export async function createSupplier(input: SupplierCreateInput): Promise<SupplierDto> {
  try {
    const row = await getDb().supplier.create({
      data: {
        name: input.name,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        notes: input.notes ?? null,
      },
      select,
    });
    return toDto(row);
  } catch (error) {
    if (isUniqueViolation(error, NAME_INDEX)) throw duplicateName();
    throw error;
  }
}

export async function updateSupplier(id: string, input: SupplierUpdateInput): Promise<SupplierDto> {
  const db = getDb();
  const existing = await db.supplier.findUnique({ where: { id }, select: { isActive: true } });
  if (!existing) throw notFound("Supplier");
  if (!existing.isActive) {
    throw conflict("SUPPLIER_ARCHIVED", "This supplier is archived. Reactivate it before editing.");
  }
  try {
    const row = await db.supplier.update({ where: { id }, data: input, select });
    return toDto(row);
  } catch (error) {
    if (isUniqueViolation(error, NAME_INDEX)) throw duplicateName();
    throw error;
  }
}

export async function setSupplierActive(id: string, isActive: boolean): Promise<SupplierDto> {
  const updated = await getDb().supplier.updateMany({ where: { id }, data: { isActive } });
  if (updated.count === 0) throw notFound("Supplier");
  return getSupplier(id);
}

/** Active suppliers for the purchase form and filters. */
export async function listActiveSupplierOptions(): Promise<{ id: string; name: string }[]> {
  return getDb().supplier.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 500,
  });
}

/** All suppliers (including archived) for history filters. */
export async function listSupplierOptions(): Promise<{ id: string; name: string; isActive: boolean }[]> {
  return getDb().supplier.findMany({ select: { id: true, name: true, isActive: true }, orderBy: { name: "asc" }, take: 1000 });
}
