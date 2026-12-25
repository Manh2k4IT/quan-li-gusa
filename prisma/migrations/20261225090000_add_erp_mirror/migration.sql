-- CreateTable
CREATE TABLE "ErpDocument" (
    "doctype" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "modified" TEXT NOT NULL,
    "data" TEXT NOT NULL,

    PRIMARY KEY ("doctype", "name")
);

-- CreateTable
CREATE TABLE "ErpSyncState" (
    "doctype" TEXT NOT NULL PRIMARY KEY,
    "cursor" TEXT NOT NULL DEFAULT '',
    "lastSyncAt" DATETIME,
    "lastFullAt" DATETIME,
    "lastError" TEXT NOT NULL DEFAULT ''
);

-- CreateTable
CREATE TABLE "ErpSnapshot" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "fetchedAt" DATETIME NOT NULL
);
