-- CreateTable
CREATE TABLE "CashVoucher" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "orderCode" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sourceAccount" TEXT NOT NULL DEFAULT '',
    "targetAccount" TEXT NOT NULL DEFAULT '',
    "companyBankAccount" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "CashVoucher_code_key" ON "CashVoucher"("code");

-- CreateIndex
CREATE INDEX "CashVoucher_createdAt_idx" ON "CashVoucher"("createdAt");

-- CreateIndex
CREATE INDEX "CashVoucher_createdById_idx" ON "CashVoucher"("createdById");
