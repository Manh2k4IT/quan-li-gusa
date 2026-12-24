-- AlterTable
ALTER TABLE "CashVoucher" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Chưa phân loại';

-- Existing vouchers take their creator's current category. createdById holds the user id, or the email for old sessions.
UPDATE "CashVoucher" SET "category" = COALESCE(
  (SELECT "category" FROM "User" WHERE "User"."id" = "CashVoucher"."createdById"),
  (SELECT "category" FROM "User" WHERE "User"."email" = "CashVoucher"."createdById"),
  'Chưa phân loại'
);

-- CreateIndex
CREATE INDEX "CashVoucher_category_idx" ON "CashVoucher"("category");
