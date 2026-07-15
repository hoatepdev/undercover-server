-- AlterTable
ALTER TABLE "Game" ADD COLUMN "wordPairId" TEXT;

-- CreateIndex
CREATE INDEX "Game_wordPairId_idx" ON "Game"("wordPairId");

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_wordPairId_fkey" FOREIGN KEY ("wordPairId") REFERENCES "WordPair"("id") ON DELETE SET NULL ON UPDATE CASCADE;
