import type { Prisma } from "@/generated/prisma/client";
import type { CategoryCreateInput, CategoryUpdateInput } from "@/lib/validation/inventory";
import { getDb } from "@/server/db";
import { isForeignKeyViolation, isUniqueViolation } from "@/server/db-errors";
import { conflict, notFound } from "@/server/http/errors";
import { type Page, pageArgs, toPage } from "@/server/pagination";

export interface CategoryDto {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

const NAME_INDEX = "Category_name_lower_key";
const duplicateName = () =>
  conflict("CATEGORY_NAME_TAKEN", "A category with this name already exists.", {
    name: ["A category with this name already exists (names are not case-sensitive)."],
  });

const select = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { products: true } },
} satisfies Prisma.CategorySelect;

function toDto(row: Prisma.CategoryGetPayload<{ select: typeof select }>): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    productCount: row._count.products,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCategories(query: {
  q?: string;
  status: "active" | "archived" | "all";
  page: number;
  pageSize: number;
}): Promise<Page<CategoryDto>> {
  const where: Prisma.CategoryWhereInput = {
    ...(query.status === "all" ? {} : { isActive: query.status === "active" }),
    ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
  };
  const db = getDb();
  const [rows, total] = await Promise.all([
    db.category.findMany({ where, select, orderBy: { name: "asc" }, ...pageArgs(query.page, query.pageSize) }),
    db.category.count({ where }),
  ]);
  return toPage(rows.map(toDto), total, query.page, query.pageSize);
}

/** Active categories for select inputs (bounded). */
export async function listActiveCategoryOptions(): Promise<{ id: string; name: string }[]> {
  return getDb().category.findMany({
    where: { isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 500,
  });
}

export async function getCategory(id: string): Promise<CategoryDto> {
  const row = await getDb().category.findUnique({ where: { id }, select });
  if (!row) throw notFound("Category");
  return toDto(row);
}

export async function createCategory(input: CategoryCreateInput): Promise<CategoryDto> {
  try {
    const row = await getDb().category.create({
      data: { name: input.name, description: input.description ?? null },
      select,
    });
    return toDto(row);
  } catch (error) {
    if (isUniqueViolation(error, NAME_INDEX)) throw duplicateName();
    throw error;
  }
}

export async function updateCategory(id: string, input: CategoryUpdateInput): Promise<CategoryDto> {
  const db = getDb();
  const existing = await db.category.findUnique({ where: { id }, select: { isActive: true } });
  if (!existing) throw notFound("Category");
  if (!existing.isActive) {
    throw conflict("CATEGORY_ARCHIVED", "This category is inactive. Reactivate it before editing.");
  }
  try {
    const row = await db.category.update({
      where: { id },
      data: { name: input.name, description: input.description },
      select,
    });
    return toDto(row);
  } catch (error) {
    if (isUniqueViolation(error, NAME_INDEX)) throw duplicateName();
    throw error;
  }
}

/**
 * Deactivation is refused while active products use the category, so active
 * products always belong to active categories (see locks.ts for the race-safety).
 */
export async function setCategoryActive(id: string, isActive: boolean): Promise<CategoryDto> {
  return getDb().$transaction(async (tx) => {
    const updated = await tx.category.updateMany({ where: { id }, data: { isActive } });
    if (updated.count === 0) throw notFound("Category");

    if (!isActive) {
      const activeProducts = await tx.product.count({ where: { categoryId: id, isActive: true } });
      if (activeProducts > 0) {
        throw conflict(
          "CATEGORY_HAS_ACTIVE_PRODUCTS",
          `This category has ${activeProducts} active product${activeProducts === 1 ? "" : "s"}. ` +
            "Move or archive them before deactivating the category.",
        );
      }
    }
    const row = await tx.category.findUniqueOrThrow({ where: { id }, select });
    return toDto(row);
  });
}

/** Permanent deletion is only possible for categories that were never used by a product. */
export async function deleteCategory(id: string): Promise<void> {
  const db = getDb();
  const category = await db.category.findUnique({ where: { id }, select: { _count: { select: { products: true } } } });
  if (!category) throw notFound("Category");
  if (category._count.products > 0) {
    throw conflict(
      "CATEGORY_IN_USE",
      "This category is linked to products and cannot be deleted. Deactivate it instead.",
    );
  }
  try {
    await db.category.delete({ where: { id } });
  } catch (error) {
    // A product was linked concurrently: the foreign key refuses the delete.
    if (isForeignKeyViolation(error)) {
      throw conflict("CATEGORY_IN_USE", "This category is linked to products and cannot be deleted. Deactivate it instead.");
    }
    throw error;
  }
}
