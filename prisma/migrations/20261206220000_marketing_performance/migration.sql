-- Marketing Performance Dashboard: ad spend/ROAS cycles + payment log,
-- separate from the Lead pipeline tables.

CREATE TABLE "MarketingCycle" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "adSpend" DOUBLE PRECISION,
    "leadsCount" INTEGER,
    "meetingsScheduled" INTEGER,
    "meetingsDone" INTEGER,
    "leadsClients" INTEGER,
    "leadsRevenue" DOUBLE PRECISION,
    "dataContacts" INTEGER,
    "dataMeetings" INTEGER,
    "dataClients" INTEGER,
    "dataRevenue" DOUBLE PRECISION,
    "otherRevenue" DOUBLE PRECISION,
    "renewals" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingCycle_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketingCycle_month_key" ON "MarketingCycle"("month");
CREATE INDEX "MarketingCycle_month_idx" ON "MarketingCycle"("month");

CREATE TABLE "MarketingPayment" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "month" TEXT NOT NULL,
    "leadId" TEXT,
    "clientName" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "salesRepId" TEXT,
    "teleRepId" TEXT,
    "source" TEXT NOT NULL,
    "paymentType" TEXT NOT NULL,
    "isNewClient" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingPayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MarketingPayment_month_idx" ON "MarketingPayment"("month");
CREATE INDEX "MarketingPayment_leadId_idx" ON "MarketingPayment"("leadId");
CREATE INDEX "MarketingPayment_salesRepId_idx" ON "MarketingPayment"("salesRepId");
CREATE INDEX "MarketingPayment_teleRepId_idx" ON "MarketingPayment"("teleRepId");

ALTER TABLE "MarketingPayment" ADD CONSTRAINT "MarketingPayment_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MarketingPayment" ADD CONSTRAINT "MarketingPayment_salesRepId_fkey" FOREIGN KEY ("salesRepId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MarketingPayment" ADD CONSTRAINT "MarketingPayment_teleRepId_fkey" FOREIGN KEY ("teleRepId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MarketingPayment" ADD CONSTRAINT "MarketingPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
