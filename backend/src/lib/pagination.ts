import { z } from "zod";

/** Spread into the query schema of every list. */
export const pageQuery = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

type Page = { page: number; pageSize: number };

export const toSkipTake = ({ page, pageSize }: Page) => ({
  skip: (page - 1) * pageSize,
  take: pageSize,
});

export const pageMeta = ({ page, pageSize }: Page, total: number) => ({ page, pageSize, total });

/** An Excel file made while the user waits. Larger ones will be background jobs. */
export const maxExportRows = 10_000;
