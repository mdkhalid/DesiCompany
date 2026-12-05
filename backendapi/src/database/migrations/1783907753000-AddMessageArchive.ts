import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMessageArchive1783907753000 implements MigrationInterface {
  name = 'AddMessageArchive1783907753000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The entities map the archive flag to the quoted "isArchived" column, and
    // the baseline migration creates that. Add the snake_case column only when
    // neither form exists, and always index the column that is actually there.
    for (const table of ['messages', 'direct_messages']) {
      const meta = await queryRunner.getTable(table);
      if (!meta) continue;

      const existing =
        meta.findColumnByName('is_archived') ??
        meta.findColumnByName('isArchived');
      if (!existing) {
        await queryRunner.query(
          `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "is_archived" boolean NOT NULL DEFAULT false`,
        );
      }

      const column = existing ? existing.name : 'is_archived';
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "IDX_${table}_is_archived" ON "${table}" ("${column}")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_direct_messages_is_archived"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_messages_is_archived"`);
    await queryRunner.query(
      `ALTER TABLE "direct_messages" DROP COLUMN IF EXISTS "is_archived"`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" DROP COLUMN IF EXISTS "is_archived"`,
    );
  }
}
