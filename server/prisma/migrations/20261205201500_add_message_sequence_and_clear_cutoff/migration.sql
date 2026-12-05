-- AlterTable
ALTER TABLE `Message` ADD COLUMN `sequence` INTEGER NULL;

-- AlterTable
ALTER TABLE `ConversationReceipt` ADD COLUMN `clearedThroughSequence` INTEGER NULL;

-- Backfill per-conversation sequences in createdAt/id order
CREATE TEMPORARY TABLE `_message_seq` AS
SELECT
  `id`,
  ROW_NUMBER() OVER (
    PARTITION BY `conversationId`
    ORDER BY `createdAt` ASC, `id` ASC
  ) AS `sequence`
FROM `Message`;

UPDATE `Message` `m`
INNER JOIN `_message_seq` `s` ON `m`.`id` = `s`.`id`
SET `m`.`sequence` = `s`.`sequence`;

DROP TEMPORARY TABLE `_message_seq`;

-- Make sequence required
ALTER TABLE `Message` MODIFY COLUMN `sequence` INTEGER NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Message_conversationId_sequence_key` ON `Message`(`conversationId`, `sequence`);
