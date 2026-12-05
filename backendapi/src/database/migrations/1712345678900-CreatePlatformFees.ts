import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the platform-fees tables and seeds default fee config.
 *
 * Converted from 1712345678900-CreatePlatformFees.sql. The TypeORM migrations
 * glob in database.config.ts only matches *.ts / *.js, so the .sql file NEVER
 * ran in production — these tables were silently missing on any deploy that
 * relied on migrations. Do not re-add a .sql version of this file.
 */
export class CreatePlatformFees1712345678900 implements MigrationInterface {
  name = 'CreatePlatformFees1712345678900';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS platform_fee_configs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        config_key varchar NOT NULL,
        config_value jsonb,
        is_active boolean DEFAULT true,
        description varchar,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS provider_subscription_plans (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar NOT NULL,
        description varchar,
        monthly_price decimal(10,2) NOT NULL,
        benefits jsonb,
        is_active boolean DEFAULT true,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS provider_subscriptions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        provider_id uuid REFERENCES providers(id),
        plan_id uuid REFERENCES provider_subscription_plans(id),
        status varchar DEFAULT 'active',
        start_date timestamp NOT NULL,
        end_date timestamp,
        cancelled_at timestamp,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS promo_codes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar UNIQUE NOT NULL,
        type varchar NOT NULL,
        value decimal(10,2) NOT NULL,
        max_uses integer,
        current_uses integer DEFAULT 0,
        valid_from timestamp,
        valid_until timestamp,
        is_active boolean DEFAULT true,
        restrictions jsonb,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS promo_code_usages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        promo_code_id uuid REFERENCES promo_codes(id),
        user_id uuid REFERENCES users(id),
        booking_id uuid REFERENCES bookings(id),
        discount_amount decimal(10,2) NOT NULL,
        created_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(
      `ALTER TABLE bookings ADD COLUMN IF NOT EXISTS convenience_fee decimal(10,2) DEFAULT 0`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS customer_membership_plans (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar NOT NULL,
        description varchar,
        monthly_price decimal(10,2) NOT NULL,
        yearly_price decimal(10,2) DEFAULT 0,
        benefits jsonb,
        is_active boolean DEFAULT true,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS customer_memberships (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id uuid REFERENCES users(id),
        plan_id uuid REFERENCES customer_membership_plans(id),
        status varchar DEFAULT 'active',
        billing_cycle varchar DEFAULT 'monthly',
        start_date timestamp NOT NULL,
        end_date timestamp,
        cancelled_at timestamp,
        created_at timestamp DEFAULT now(),
        updated_at timestamp DEFAULT now()
      )
    `);

    // Seed default fee configs. Guarded so re-runs never duplicate rows.
    const defaults: Array<[string, string, string]> = [
      [
        'convenience_fee',
        '{"type": "percentage", "value": 5, "minAmount": 10, "maxAmount": 200}',
        'Convenience fee charged to customers per booking',
      ],
      [
        'feature_convenience_fee',
        '{"enabled": true}',
        'Toggle convenience fee on/off globally',
      ],
      [
        'feature_provider_subscriptions',
        '{"enabled": true}',
        'Toggle provider subscriptions on/off',
      ],
      [
        'feature_promo_codes',
        '{"enabled": true}',
        'Toggle promo codes on/off globally',
      ],
      [
        'instant_payout_fee',
        '{"type": "percentage", "value": 2.5, "minAmount": 5, "maxAmount": 500}',
        'Fee charged for instant payout requests',
      ],
      [
        'feature_instant_payout',
        '{"enabled": true}',
        'Toggle instant payout on/off globally',
      ],
      [
        'lead_quote_fee',
        '{"type": "fixed", "value": 10, "minAmount": 0, "maxAmount": 0}',
        'Fee charged to providers for submitting quotes',
      ],
      [
        'feature_lead_quote_fee',
        '{"enabled": true}',
        'Toggle lead/quote fee on/off globally',
      ],
      [
        'feature_customer_memberships',
        '{"enabled": true}',
        'Toggle customer membership plans on/off globally',
      ],
    ];

    for (const [configKey, configValue, description] of defaults) {
      await queryRunner.query(
        // Explicit casts: without them Postgres deduces $1 as varchar for the
        // insert target and text for the comparison, then aborts with
        // "inconsistent types deduced for parameter $1".
        `INSERT INTO platform_fee_configs (id, config_key, config_value, is_active, description)
         SELECT gen_random_uuid(), $1::varchar, $2::jsonb, true, $3::varchar
         WHERE NOT EXISTS (
           SELECT 1 FROM platform_fee_configs WHERE config_key = $1::varchar
         )`,
        [configKey, configValue, description],
      );
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS promo_code_usages`);
    await queryRunner.query(`DROP TABLE IF EXISTS promo_codes`);
    await queryRunner.query(`DROP TABLE IF EXISTS customer_memberships`);
    await queryRunner.query(`DROP TABLE IF EXISTS customer_membership_plans`);
    await queryRunner.query(`DROP TABLE IF EXISTS provider_subscriptions`);
    await queryRunner.query(`DROP TABLE IF EXISTS provider_subscription_plans`);
    await queryRunner.query(`DROP TABLE IF EXISTS platform_fee_configs`);
    await queryRunner.query(
      `ALTER TABLE bookings DROP COLUMN IF EXISTS convenience_fee`,
    );
  }
}
