import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLocalityColumn1720040000000 implements MigrationInterface {
  name = 'AddLocalityColumn1720040000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add a precise locality column (colony/sublocality, e.g. "Kanchan Kunj")
    // to both customers and providers, separate from the coarse `address`/`city`.
    //
    // The baseline migration (1700000000000-InitialSchema) already creates these
    // columns from the entities. ADD COLUMN IF NOT EXISTS keeps this migration
    // valid on both empty (baseline-built) and pre-baseline databases.
    const addIfMissing = async (
      table: string,
      columns: string[],
    ): Promise<void> => {
      for (const column of columns) {
        await queryRunner.query(
          `ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" character varying`,
        );
      }
    };

    await addIfMissing('customers', ['locality', 'landmark']);
    await addIfMissing('providers', ['locality', 'landmark']);
    await addIfMissing('job_requests', ['locality', 'city']);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumns('job_requests', ['city', 'locality']);
    await queryRunner.dropColumns('providers', ['landmark', 'locality']);
    await queryRunner.dropColumns('customers', ['landmark', 'locality']);
  }
}
