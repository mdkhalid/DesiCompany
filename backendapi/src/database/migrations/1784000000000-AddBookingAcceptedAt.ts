import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBookingAcceptedAt1784000000000 implements MigrationInterface {
  name = 'AddBookingAcceptedAt1784000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Records when a provider first accepted the booking so response time can
    // be measured (FAST_RESPONDER badge). Nullable: existing rows stay null.
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "accepted_at" TIMESTAMP`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP COLUMN IF EXISTS "accepted_at"`,
    );
  }
}
