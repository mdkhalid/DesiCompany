import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddSubscriptionPaymentColumns1720030000000 implements MigrationInterface {
  name = 'AddSubscriptionPaymentColumns1720030000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. provider_subscription_plans — rename monthly_price → price, add durationMonths, extraDays
    // The baseline migration (1700000000000-InitialSchema) already creates the
    // post-rename schema, so every step here must tolerate an already-migrated
    // database. ADD COLUMN IF NOT EXISTS makes this safe to re-run.
    const plansTable = await queryRunner.getTable(
      'provider_subscription_plans',
    );
    if (plansTable && plansTable.findColumnByName('monthly_price')) {
      await queryRunner.renameColumn(
        'provider_subscription_plans',
        'monthly_price',
        'price',
      );
    }
    await queryRunner.query(
      `ALTER TABLE "provider_subscription_plans" ADD COLUMN IF NOT EXISTS "duration_months" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscription_plans" ADD COLUMN IF NOT EXISTS "extra_days" integer NOT NULL DEFAULT 0`,
    );

    // 2. provider_subscriptions — add payment & lifecycle columns
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD COLUMN IF NOT EXISTS "amount_paid" numeric(10,2) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD COLUMN IF NOT EXISTS "payment_id" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD COLUMN IF NOT EXISTS "auto_renew" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD COLUMN IF NOT EXISTS "features_snapshot" jsonb`,
    );

    // 3. customer_memberships — add payment & lifecycle columns
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" ADD COLUMN IF NOT EXISTS "amount_paid" numeric(10,2) NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" ADD COLUMN IF NOT EXISTS "payment_id" character varying`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" ADD COLUMN IF NOT EXISTS "auto_renew" boolean NOT NULL DEFAULT true`,
    );

    // 4. payments — make booking_id nullable, add purposeType, purposeId, metadata
    // Skip the whole block when the target columns already exist (a
    // baseline-built database). Re-dropping the booking_id foreign key there
    // would leave the schema permanently drifted from the entities.
    const paymentsTable = await queryRunner.getTable('payments');
    if (paymentsTable && !paymentsTable.findColumnByName('purpose_type')) {
      const bookingFk = paymentsTable.foreignKeys.find(
        (fk) => fk.columnNames.indexOf('booking_id') !== -1,
      );
      if (bookingFk) {
        await queryRunner.dropForeignKey('payments', bookingFk);
      }
      const bookingIndex = paymentsTable.indices.find(
        (idx) => idx.columnNames.indexOf('booking_id') !== -1,
      );
      if (bookingIndex && bookingIndex.name) {
        await queryRunner.dropIndex('payments', bookingIndex.name);
      }
      await queryRunner.changeColumn(
        'payments',
        'booking_id',
        new TableColumn({
          name: 'booking_id',
          type: 'uuid',
          isNullable: true,
        }),
      );
      await queryRunner.query(
        `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "purpose_type" character varying`,
      );
      await queryRunner.query(
        `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "purpose_id" character varying`,
      );
      await queryRunner.query(
        `ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "metadata" jsonb`,
      );
    }

    // 5. Update seed configs to include chargeable flag
    await queryRunner.query(`
      UPDATE platform_fee_configs
      SET config_value = config_value || '{"chargeable": true}'::jsonb
      WHERE config_key = 'feature_provider_subscriptions';
    `);
    await queryRunner.query(`
      UPDATE platform_fee_configs
      SET config_value = config_value || '{"chargeable": false}'::jsonb
      WHERE config_key = 'feature_customer_memberships';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverse provider_subscription_plans
    await queryRunner.dropColumns('provider_subscription_plans', [
      'extra_days',
      'duration_months',
    ]);
    await queryRunner.renameColumn(
      'provider_subscription_plans',
      'price',
      'monthly_price',
    );

    // Reverse provider_subscriptions
    await queryRunner.dropColumns('provider_subscriptions', [
      'features_snapshot',
      'auto_renew',
      'payment_id',
      'amount_paid',
    ]);

    // Reverse customer_memberships
    await queryRunner.dropColumns('customer_memberships', [
      'auto_renew',
      'payment_id',
      'amount_paid',
    ]);

    // Reverse payments
    await queryRunner.dropColumns('payments', [
      'metadata',
      'purpose_id',
      'purpose_type',
    ]);
    await queryRunner.changeColumn(
      'payments',
      'booking_id',
      new TableColumn({
        name: 'booking_id',
        type: 'uuid',
        isNullable: false,
      }),
    );
  }
}
