import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1700000000000 implements MigrationInterface {
  name = 'InitialSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Databases that predate this baseline were built by TypeORM
    // `synchronize` in development. They already have the full schema, so
    // this migration must not try to CREATE TABLE over them. Stamping it as
    // applied is the correct behaviour for those environments; only a truly
    // empty database needs the schema built here.
    const existing = (await queryRunner.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users'`,
    )) as unknown[];
    if (existing.length > 0) {
      return;
    }

    // TypeORM's dev synchronize creates this extension implicitly; a
    // migration run on a clean database does not. uuid_generate_v4() (used
    // by every uuid primary key below) requires it.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    await queryRunner.query(
      `CREATE TYPE "public"."ledger_entries_type_enum" AS ENUM('debit', 'credit')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ledger_entries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "account_id" uuid NOT NULL, "type" "public"."ledger_entries_type_enum" NOT NULL, "amount" numeric(12,2) NOT NULL, "currency" character varying NOT NULL, "balanceAfter" numeric(12,2) NOT NULL DEFAULT '0', "reference" character varying, "description" text, "bookingId" character varying, "paymentId" character varying, "providerId" character varying, "customerId" character varying, "metadata" jsonb, CONSTRAINT "PK_6efcb84411d3f08b08450ae75d5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4b437cb6d1954a8fa3cc34d89f" ON "ledger_entries"  ("bookingId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a75b3f4a945f9a370294fc56f6" ON "ledger_entries"  ("account_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."accounts_type_enum" AS ENUM('asset', 'liability', 'equity', 'revenue', 'expense')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."accounts_category_enum" AS ENUM('platform_revenue', 'commission', 'subscription_revenue', 'membership_revenue', 'payout', 'refund', 'cash', 'online', 'tax')`,
    );
    await queryRunner.query(
      `CREATE TABLE "accounts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "code" character varying NOT NULL, "name" character varying NOT NULL, "type" "public"."accounts_type_enum" NOT NULL, "category" "public"."accounts_category_enum", "isActive" boolean NOT NULL DEFAULT true, "balance" numeric(12,2) NOT NULL DEFAULT '0', "description" text, CONSTRAINT "UQ_490319656e54a7957dc1fed027c" UNIQUE ("code"), CONSTRAINT "PK_5a7a02c20412299d198e097a8fe" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e36091de0e4b11e1c06eba0562" ON "accounts"  ("isActive") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_490319656e54a7957dc1fed027" ON "accounts"  ("code") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."kyc_documents_status_enum" AS ENUM('pending', 'under_review', 'approved', 'rejected')`,
    );
    await queryRunner.query(
      `CREATE TABLE "kyc_documents" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "documentType" character varying NOT NULL, "documentUrl" character varying NOT NULL, "status" "public"."kyc_documents_status_enum" NOT NULL DEFAULT 'pending', "remarks" text, "reviewedBy" character varying, "reviewedAt" TIMESTAMP, "provider_id" uuid, CONSTRAINT "PK_02e49877f1578e6285f84e57ab6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."service_categories_commissiontype_enum" AS ENUM('free', 'fixed', 'percentage')`,
    );
    await queryRunner.query(
      `CREATE TABLE "service_categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "nameEn" character varying NOT NULL, "nameHi" character varying NOT NULL, "icon" character varying, "commissionType" "public"."service_categories_commissiontype_enum" NOT NULL DEFAULT 'percentage', "commissionValue" numeric(10,2) NOT NULL DEFAULT '10', "isActive" boolean NOT NULL DEFAULT true, "pricingModels" text NOT NULL DEFAULT 'FIXED,HOURLY,DAILY', "defaultPricingModel" character varying, "parent_id" uuid, CONSTRAINT "UQ_60fb30dea631670437cae46dcb1" UNIQUE ("nameEn"), CONSTRAINT "PK_fe4da5476c4ffe5aa2d3524ae68" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_services" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "hourlyRate" numeric(10,2), "dailyRate" numeric(10,2), "fixedRate" numeric(10,2), "unitRate" numeric(10,2), "pricingModel" character varying, "isActive" boolean NOT NULL DEFAULT true, "provider_id" uuid, "category_id" uuid, CONSTRAINT "PK_c907262c804f6e6a2888ed5e630" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "rating" numeric(3,2) NOT NULL, "comment" character varying, "booking_id" uuid, "customer_id" uuid, "provider_id" uuid, CONSTRAINT "PK_231ae565c273ee700b283f15c1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "customer_feedback" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "rating" numeric(3,2), "comment" text, "tags" text NOT NULL DEFAULT '', "booking_id" uuid, "provider_id" uuid, "customer_id" uuid, CONSTRAINT "PK_bf049c5e29858227f202a0aeea4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_availabilities" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "day_of_week" integer NOT NULL, "start_time" character varying(5) NOT NULL, "end_time" character varying(5) NOT NULL, "provider_id" uuid, CONSTRAINT "PK_d5af820864b6a12f71502e444de" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_date_overrides" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "override_date" date NOT NULL, "is_available" boolean NOT NULL DEFAULT true, "start_time" character varying(5), "end_time" character varying(5), "reason" character varying, "provider_id" uuid, CONSTRAINT "PK_72991ab5fe9e0ef7e9ea091138f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cities" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "nameEn" character varying NOT NULL, "nameHi" character varying NOT NULL, "state" character varying, "isActive" boolean NOT NULL DEFAULT true, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "UQ_bbcfb9d1d246ad1285037f148e4" UNIQUE ("nameEn"), CONSTRAINT "PK_4762ffb6e5d198cfec5606bc11e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."providers_verification_status_enum" AS ENUM('pending_kyc', 'under_review', 'verified', 'rejected', 'suspended')`,
    );
    await queryRunner.query(
      `CREATE TABLE "providers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "firstName" character varying NOT NULL, "lastName" character varying, "bio" character varying, "experienceYears" numeric(10,2), "address" character varying, "locality" character varying, "landmark" character varying, "city" character varying, "state" character varying, "pincode" character varying, "latitude" numeric(10,6), "longitude" numeric(10,6), "serviceRadiusKm" numeric(5,1) NOT NULL DEFAULT '10', "isVerified" boolean NOT NULL DEFAULT false, "verification_status" "public"."providers_verification_status_enum" NOT NULL DEFAULT 'pending_kyc', "is_soft_blocked" boolean NOT NULL DEFAULT false, "provider_created_at" TIMESTAMP NOT NULL DEFAULT now(), "averageRating" numeric(3,2) NOT NULL DEFAULT '0', "totalReviews" integer NOT NULL DEFAULT '0', "userId" uuid, "city_id" uuid, CONSTRAINT "REL_b0a257f97e76b698c4935b27d7" UNIQUE ("userId"), CONSTRAINT "PK_af13fc2ebf382fe0dad2e4793aa" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "booking_charges" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "chargeType" character varying NOT NULL, "amount" numeric(10,2) NOT NULL, "description" character varying, "booking_id" uuid, CONSTRAINT "PK_e8d95137bdf958952b67e2e582d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "booking_services" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "sequence_order" integer NOT NULL DEFAULT '0', "rateAtBooking" numeric(10,2) NOT NULL DEFAULT '0', "estimatedHours" numeric(10,2), "estimatedDays" numeric(10,2), "booking_id" uuid, "provider_service_id" uuid NOT NULL, CONSTRAINT "PK_8997bf4d0728c8740c87694d59a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."job_requests_status_enum" AS ENUM('open', 'quoted', 'accepted', 'closed', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "job_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "title" character varying NOT NULL, "description" text NOT NULL, "address" character varying, "locality" character varying, "city" character varying, "latitude" numeric(10,6), "longitude" numeric(10,6), "budgetMin" numeric(10,2), "budgetMax" numeric(10,2), "preferredDate" TIMESTAMP, "status" "public"."job_requests_status_enum" NOT NULL DEFAULT 'open', "accepted_quote_id" uuid, "customer_id" uuid, "category_id" uuid, "city_id" uuid, CONSTRAINT "PK_32ec22ee81def140c506ef8440d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "quote_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "description" character varying(500) NOT NULL, "quantity" numeric(10,2) NOT NULL DEFAULT '1', "unitPrice" numeric(10,2) NOT NULL, "totalPrice" numeric(10,2) NOT NULL, "quote_id" uuid, CONSTRAINT "PK_135ad3f02b5abcf65fb5cb20ad2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."quotes_status_enum" AS ENUM('pending', 'accepted', 'rejected', 'withdrawn')`,
    );
    await queryRunner.query(
      `CREATE TABLE "quotes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "amount" numeric(10,2) NOT NULL, "message" text, "estimatedHours" numeric(5,2), "status" "public"."quotes_status_enum" NOT NULL DEFAULT 'pending', "validUntil" TIMESTAMP, "job_request_id" uuid, "provider_id" uuid, CONSTRAINT "UQ_d835b4093579404e91ab521576b" UNIQUE ("job_request_id", "provider_id"), CONSTRAINT "PK_99a0e8bcbcd8719d3a41f23c263" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."bookings_status_enum" AS ENUM('requested', 'accepted', 'rejected', 'on_the_way', 'working', 'completed', 'cancelled', 'proposed_new_time')`,
    );
    await queryRunner.query(
      `CREATE TABLE "bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "status" "public"."bookings_status_enum" NOT NULL DEFAULT 'requested', "scheduledDate" TIMESTAMP NOT NULL, "description" character varying, "service_address" character varying, "service_city" character varying, "totalAmount" numeric(10,2) NOT NULL DEFAULT '0', "commissionAmount" numeric(10,2) NOT NULL DEFAULT '0', "commission_waived" boolean NOT NULL DEFAULT false, "commission_waived_reason" character varying, "providerAmount" numeric(10,2) NOT NULL DEFAULT '0', "convenience_fee" numeric(10,2) NOT NULL DEFAULT '0', "gst_amount" numeric(10,2) NOT NULL DEFAULT '0', "estimatedHours" numeric(10,2), "estimatedDays" numeric(10,2), "unitCount" numeric(10,2), "pricingModel" character varying, "proposedDate" TIMESTAMP, "is_emergency" boolean NOT NULL DEFAULT false, "customer_id" uuid, "provider_id" uuid, "provider_service_id" uuid, "quote_id" uuid, "city_id" uuid, CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8e21b7ae33e7b0673270de4146" ON "bookings"  ("customer_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_aae90d7b26a7414deb4029ca1b" ON "bookings"  ("provider_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_48b267d894e32a25ebde4b207a" ON "bookings"  ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3411322e212076d1ac1a71e6ed" ON "bookings"  ("created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "customers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "firstName" character varying NOT NULL, "lastName" character varying, "address" character varying, "locality" character varying, "landmark" character varying, "city" character varying, "state" character varying, "pincode" character varying, "latitude" numeric(10,6), "longitude" numeric(10,6), "userId" uuid, "city_id" uuid, CONSTRAINT "REL_b8512aa9cef03d90ed5744c94d" UNIQUE ("userId"), CONSTRAINT "PK_133ec679a801fab5e070f73d3ea" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."notifications_recipient_role_enum" AS ENUM('customer', 'provider', 'admin')`,
    );
    await queryRunner.query(
      `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "title" character varying NOT NULL, "message" character varying NOT NULL, "type" character varying, "metadata" jsonb, "isRead" boolean NOT NULL DEFAULT false, "recipient_role" "public"."notifications_recipient_role_enum", "user_id" uuid, CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_92384068036b446033329a8db1" ON "notifications"  ("user_id", "recipient_role") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_role_enum" AS ENUM('customer', 'provider', 'admin')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_status_enum" AS ENUM('active', 'suspended', 'deleted')`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "phone" character varying NOT NULL, "email" character varying, "role" "public"."users_role_enum" NOT NULL, "roles" text array NOT NULL DEFAULT '{}', "status" "public"."users_status_enum" NOT NULL DEFAULT 'active', "suspendedAt" TIMESTAMP, "suspendedBy" character varying, "suspensionReason" text, "profileImage" character varying, "deletedAt" TIMESTAMP, "fcmToken" character varying, "language" character varying NOT NULL DEFAULT 'en', "lastActiveAt" TIMESTAMP, CONSTRAINT "UQ_a000cca60bcf04454e727699490" UNIQUE ("phone"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "activity_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "action" character varying NOT NULL, "entityType" character varying NOT NULL, "entityId" character varying, "metadata" jsonb, "actor_id" uuid, CONSTRAINT "PK_f25287b6140c5ba18d38776a796" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."advertisements_placement_enum" AS ENUM('home_banner', 'category_top', 'search_results_top', 'search_results_inline', 'provider_list_top', 'booking_confirmation', 'notification_ad', 'splash_screen', 'footer_banner')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."advertisements_status_enum" AS ENUM('draft', 'scheduled', 'active', 'paused', 'expired')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."advertisements_targetaudience_enum" AS ENUM('all', 'customers', 'providers', 'new_users', 'returning_users')`,
    );
    await queryRunner.query(
      `CREATE TABLE "advertisements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "title" character varying(200) NOT NULL, "description" text, "image_url" character varying(500) NOT NULL, "thumbnail_url" character varying(500), "target_url" character varying(500), "target_screen" character varying(100), "placement" "public"."advertisements_placement_enum" NOT NULL, "status" "public"."advertisements_status_enum" NOT NULL DEFAULT 'draft', "targetAudience" "public"."advertisements_targetaudience_enum" NOT NULL DEFAULT 'all', "start_date" TIMESTAMP NOT NULL, "end_date" TIMESTAMP NOT NULL, "priority" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "impressions" integer NOT NULL DEFAULT '0', "clicks" integer NOT NULL DEFAULT '0', "unique_impressions" integer NOT NULL DEFAULT '0', "unique_clicks" integer NOT NULL DEFAULT '0', "category_id" character varying, "max_impressions" integer, "max_clicks" integer, "daily_impression_limit" integer, "show_close_button" boolean NOT NULL DEFAULT true, "auto_close_seconds" integer, "background_color" character varying(20), "text_color" character varying(20), "created_by" character varying, "notes" text, CONSTRAINT "PK_4818a08332624787e5b2bf82302" PRIMARY KEY ("id")); COMMENT ON COLUMN "advertisements"."priority" IS 'Higher priority shows first'; COMMENT ON COLUMN "advertisements"."max_impressions" IS 'Limit total impressions, null = unlimited'; COMMENT ON COLUMN "advertisements"."max_clicks" IS 'Limit total clicks, null = unlimited'; COMMENT ON COLUMN "advertisements"."auto_close_seconds" IS 'Auto close after X seconds, null = no auto close'; COMMENT ON COLUMN "advertisements"."notes" IS 'Internal admin notes'`,
    );
    await queryRunner.query(
      `CREATE TABLE "revoked_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "token" character varying NOT NULL, "expiresAt" TIMESTAMP NOT NULL, CONSTRAINT "PK_5c2b3ed5a8f0e4972e358985038" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f38f625b4823c8903e819bfedd" ON "revoked_tokens"  ("token") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."booking_photos_stage_enum" AS ENUM('before', 'during', 'after')`,
    );
    await queryRunner.query(
      `CREATE TABLE "booking_photos" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "stage" "public"."booking_photos_stage_enum" NOT NULL, "photoUrl" character varying NOT NULL, "caption" character varying, "displayOrder" integer NOT NULL DEFAULT '0', "booking_id" uuid, CONSTRAINT "PK_d375b92e70f59f75d6bc5948966" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."recurring_bookings_frequency_enum" AS ENUM('weekly', 'bi_weekly', 'monthly')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."recurring_bookings_status_enum" AS ENUM('active', 'paused', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "recurring_bookings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "frequency" "public"."recurring_bookings_frequency_enum" NOT NULL, "day_of_week" integer, "day_of_month" integer, "preferred_time" character varying(5), "description" text, "status" "public"."recurring_bookings_status_enum" NOT NULL DEFAULT 'active', "next_occurrence_date" date NOT NULL, "last_occurrence_date" date, "customer_id" uuid, "provider_id" uuid, "provider_service_id" uuid, CONSTRAINT "PK_2002148c2a9c90455a4281b370d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "direct_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "content" text NOT NULL, "isRead" boolean NOT NULL DEFAULT false, "messageType" character varying(50) NOT NULL DEFAULT 'text', "metadata" jsonb, "edited" boolean NOT NULL DEFAULT false, "deleted" boolean NOT NULL DEFAULT false, "isArchived" boolean NOT NULL DEFAULT false, "customerId" uuid, "providerId" uuid, "senderId" uuid, CONSTRAINT "PK_8373c1bb93939978ef05ae650d1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "content" text NOT NULL, "isRead" boolean NOT NULL DEFAULT false, "messageType" character varying(50) NOT NULL DEFAULT 'text', "metadata" jsonb, "edited" boolean NOT NULL DEFAULT false, "deleted" boolean NOT NULL DEFAULT false, "isArchived" boolean NOT NULL DEFAULT false, "booking_id" uuid, "sender_id" uuid, CONSTRAINT "PK_18325f38ae6de43878487eff986" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_605b081c78bc3eeea959446596" ON "messages"  ("booking_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0777b63da90c27d6ed993dc60b" ON "messages"  ("created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."commission_configs_type_enum" AS ENUM('free', 'fixed', 'percentage')`,
    );
    await queryRunner.query(
      `CREATE TABLE "commission_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "scope" character varying NOT NULL, "scopeId" character varying, "type" "public"."commission_configs_type_enum" NOT NULL DEFAULT 'percentage', "value" numeric(10,2) NOT NULL DEFAULT '0', "isActive" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_6becd5fd41501c9c827eb710b1f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "idempotency_keys" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "key" character varying(255) NOT NULL, "result" jsonb, "expiresAt" TIMESTAMP, CONSTRAINT "PK_8ad20779ad0411107a56e53d0f6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_69cdd42dc83e6208402de6acef" ON "idempotency_keys"  ("expiresAt") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_0afd83cbf08c9d12089a9bffc5" ON "idempotency_keys"  ("key") `,
    );
    await queryRunner.query(
      `CREATE TABLE "disputes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "reason" text NOT NULL, "status" character varying NOT NULL DEFAULT 'open', "resolution" text, "resolvedAt" TIMESTAMP, "booking_id" uuid, "raised_by_id" uuid, CONSTRAINT "PK_3c97580d01c1a4b0b345c42a107" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."error_logs_category_enum" AS ENUM('VALIDATION', 'AUTH', 'DATABASE', 'EXTERNAL', 'INTERNAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "error_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "statusCode" integer NOT NULL, "errorCode" character varying(100), "category" "public"."error_logs_category_enum", "message" text NOT NULL, "method" character varying(10), "url" text, "ip" character varying(64), "user_agent" text, "stack" text, "user_id" character varying(255), "request_body" jsonb, "fingerprint" character varying(64), "resolved_at" TIMESTAMP, "resolved_by" character varying(255), "trace_id" character varying(64), CONSTRAINT "PK_6840885d7eb78406fa7d358be72" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_eff22c0e8a71ff862fd1341e9b" ON "error_logs"  ("category") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_69b01dd83b5bf94d57bb5ddbb2" ON "error_logs"  ("statusCode") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ec6dd47926703713d920561c00" ON "error_logs"  ("created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."grievances_category_enum" AS ENUM('service_quality', 'delay_no_show', 'billing_overcharge', 'damaged_property', 'rude_behavior', 'incomplete_work', 'wrong_service', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."grievances_status_enum" AS ENUM('open', 'in_progress', 'escalated', 'admin_review', 'resolved', 'closed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."grievances_priority_enum" AS ENUM('low', 'medium', 'high', 'urgent')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."grievances_resolution_type_enum" AS ENUM('discount_coupon', 'auto_reschedule', 'refund', 'escalated_to_admin', 'provider_feedback', 'no_action')`,
    );
    await queryRunner.query(
      `CREATE TABLE "grievances" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "category" "public"."grievances_category_enum" NOT NULL, "status" "public"."grievances_status_enum" NOT NULL DEFAULT 'open', "priority" "public"."grievances_priority_enum" NOT NULL DEFAULT 'medium', "subject" character varying(200), "description" text, "resolution_type" "public"."grievances_resolution_type_enum", "resolution_details" text, "resolved_at" TIMESTAMP, "resolved_by" character varying, "admin_notes" text, "admin_call_initiated" boolean NOT NULL DEFAULT false, "admin_call_notes" text, "coupon_code" character varying(50), "reschedule_booking_id" character varying, "booking_id" uuid, "customer_id" uuid, CONSTRAINT "PK_e272c5b9f7d097e8a00fa80fd1b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."grievance_messages_sender_enum" AS ENUM('bot', 'customer', 'admin', 'system')`,
    );
    await queryRunner.query(
      `CREATE TABLE "grievance_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "sender" "public"."grievance_messages_sender_enum" NOT NULL, "content" text NOT NULL, "metadata" jsonb, "is_read" boolean NOT NULL DEFAULT false, "grievance_id" uuid, CONSTRAINT "PK_85225744335040862cbc6f42b6f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."loyalty_points_tier_enum" AS ENUM('bronze', 'silver', 'gold', 'platinum')`,
    );
    await queryRunner.query(
      `CREATE TABLE "loyalty_points" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "points" numeric(10,2) NOT NULL DEFAULT '0', "totalEarned" numeric(10,2) NOT NULL DEFAULT '0', "totalRedeemed" numeric(10,2) NOT NULL DEFAULT '0', "tier" "public"."loyalty_points_tier_enum" NOT NULL DEFAULT 'bronze', "bookingsCount" integer NOT NULL DEFAULT '0', "last_awarded_booking_id" character varying, "user_id" uuid, CONSTRAINT "PK_5b4966b4ed649d2075b74cc7d10" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "service_packages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying NOT NULL, "description" character varying, "bundlePrice" numeric(10,2) NOT NULL, "originalPrice" numeric(10,2) NOT NULL DEFAULT '0', "discount_percent" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "provider_id" uuid, CONSTRAINT "PK_d602a30f23af1a0ecf7c8e994df" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_gateway_configs_type_enum" AS ENUM('razorpay', 'stripe', 'cash')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payment_gateway_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "type" "public"."payment_gateway_configs_type_enum" NOT NULL, "displayName" character varying NOT NULL, "encrypted_credentials" text NOT NULL, "iv" text NOT NULL, "auth_tag" text NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "is_default" boolean NOT NULL DEFAULT false, CONSTRAINT "UQ_payment_gateway_type" UNIQUE ("type"), CONSTRAINT "PK_08f1b79e6c1e4de57eb5f8f1db3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payments_method_enum" AS ENUM('cash', 'online', 'wallet')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payments_status_enum" AS ENUM('pending', 'success', 'failed', 'refunded')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payments_gateway_enum" AS ENUM('razorpay', 'stripe', 'cash')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "purpose_type" character varying, "purpose_id" character varying, "method" "public"."payments_method_enum" NOT NULL, "status" "public"."payments_status_enum" NOT NULL DEFAULT 'pending', "amount" numeric(10,2) NOT NULL, "transactionId" character varying, "gatewayResponse" character varying, "gateway" "public"."payments_gateway_enum", "gateway_order_id" character varying(200), "metadata" jsonb, "booking_id" uuid, CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e86edf76dc2424f123b9023a2b" ON "payments"  ("booking_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_32b41cdb985a296213e9a928b5" ON "payments"  ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_094fd3232fe017b7d6ec81c4b5" ON "payments"  ("gateway") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1237daf748b7653a6ebb9492fe" ON "payments"  ("created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "wallets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "balance" numeric(10,2) NOT NULL DEFAULT '0', "userId" uuid, CONSTRAINT "REL_2ecdb33f23e9a6fc392025c0b9" UNIQUE ("userId"), CONSTRAINT "PK_8402e5df5a30a229380e83e4f7e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."transactions_source_enum" AS ENUM('booking_payout', 'refund', 'commission_owed', 'settlement', 'payout', 'admin_adjust', 'platform_fee')`,
    );
    await queryRunner.query(
      `CREATE TABLE "transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "type" character varying NOT NULL, "amount" numeric(10,2) NOT NULL, "reference" character varying, "description" character varying, "source" "public"."transactions_source_enum", "balance_after" numeric(12,2) NOT NULL, "wallet_id" uuid, CONSTRAINT "PK_a219afd8dd77ed80f5a862f1db9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "webhook_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "gateway" character varying(50) NOT NULL, "event_id" character varying NOT NULL, "payload" jsonb NOT NULL, "processed_at" TIMESTAMP, CONSTRAINT "UQ_a1c947fff2f3407ed722a947855" UNIQUE ("gateway", "event_id"), CONSTRAINT "PK_4cba37e6a0acb5e1fc49c34ebfd" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "customer_membership_plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying NOT NULL, "description" character varying, "monthly_price" numeric(10,2) NOT NULL, "yearly_price" numeric(10,2) NOT NULL DEFAULT '0', "benefits" jsonb, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_ca47d749015a46d14689078d58f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "customer_memberships" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "status" character varying NOT NULL DEFAULT 'active', "start_date" TIMESTAMP NOT NULL, "end_date" TIMESTAMP, "cancelled_at" TIMESTAMP, "billing_cycle" character varying NOT NULL DEFAULT 'monthly', "amount_paid" numeric(10,2) NOT NULL DEFAULT '0', "payment_id" character varying, "auto_renew" boolean NOT NULL DEFAULT true, "customer_id" uuid, "plan_id" uuid, CONSTRAINT "PK_25f6c656b794fbf8d06222a240c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "platform_fee_configs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "config_key" character varying NOT NULL, "config_value" jsonb, "is_active" boolean NOT NULL DEFAULT true, "description" character varying, CONSTRAINT "PK_d1a197c2bb1c60e2d2f497c6f7f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "promo_codes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "code" character varying NOT NULL, "type" character varying NOT NULL, "value" numeric(10,2) NOT NULL, "max_uses" integer, "current_uses" integer NOT NULL DEFAULT '0', "valid_from" TIMESTAMP, "valid_until" TIMESTAMP, "is_active" boolean NOT NULL DEFAULT true, "restrictions" jsonb, CONSTRAINT "UQ_2f096c406a9d9d5b8ce204190c3" UNIQUE ("code"), CONSTRAINT "PK_c7b4f01710fda5afa056a2b4a35" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "promo_code_usages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "discount_amount" numeric(10,2) NOT NULL, "promo_code_id" uuid, "user_id" uuid, "booking_id" uuid, CONSTRAINT "PK_23c4867b2c9e4bbcf82d677c50b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_subscription_plans" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "name" character varying NOT NULL, "description" character varying, "price" numeric(10,2) NOT NULL, "duration_months" integer NOT NULL DEFAULT '1', "extra_days" integer NOT NULL DEFAULT '0', "benefits" jsonb, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_9a86deaa02dc2fe69b0aef895fe" UNIQUE ("name"), CONSTRAINT "PK_2df240e3e84f455163a265d879d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_subscriptions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "status" character varying NOT NULL DEFAULT 'active', "start_date" TIMESTAMP NOT NULL, "end_date" TIMESTAMP, "cancelled_at" TIMESTAMP, "amount_paid" numeric(10,2) NOT NULL DEFAULT '0', "payment_id" character varying, "auto_renew" boolean NOT NULL DEFAULT true, "features_snapshot" jsonb, "provider_id" uuid, "plan_id" uuid, CONSTRAINT "PK_b428463f4faba7b0f1c86399475" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "portfolio_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "title" character varying NOT NULL, "description" character varying, "image_url" character varying NOT NULL, "display_order" integer NOT NULL DEFAULT '0', "provider_id" uuid, "category_id" uuid, CONSTRAINT "PK_c636df11b3cc98f390c8efc656a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."promoted_listings_status_enum" AS ENUM('active', 'expired', 'cancelled')`,
    );
    await queryRunner.query(
      `CREATE TABLE "promoted_listings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "bid_amount" numeric(10,2) NOT NULL, "start_date" date NOT NULL, "end_date" date NOT NULL, "priority" integer NOT NULL DEFAULT '0', "status" "public"."promoted_listings_status_enum" NOT NULL DEFAULT 'active', "impressions" integer NOT NULL DEFAULT '0', "clicks" integer NOT NULL DEFAULT '0', "provider_id" uuid, "category_id" uuid, CONSTRAINT "PK_606dc1fb9934cd79c1d924234e8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "referrals" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "referral_code" character varying(8) NOT NULL, "referred_user_id" uuid, "is_used" boolean NOT NULL DEFAULT false, "referrer_credit_amount" numeric(10,2) NOT NULL DEFAULT '50', "referred_credit_amount" numeric(10,2) NOT NULL DEFAULT '50', "credited_at" TIMESTAMP, "referrer_id" uuid, CONSTRAINT "UQ_c72beecc73a7cc4beb9dd9c1834" UNIQUE ("referral_code"), CONSTRAINT "PK_ea9980e34f738b6252817326c08" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "provider_busy_slots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "busy_date" date NOT NULL, "start_time" character varying(5) NOT NULL, "end_time" character varying(5) NOT NULL, "reason" character varying, "provider_id" uuid, CONSTRAINT "PK_be3907a30554792a6430fca8b70" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "settings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "key" character varying NOT NULL, "value" text NOT NULL, "description" character varying, CONSTRAINT "UQ_c8639b7626fa94ba8265628f214" UNIQUE ("key"), CONSTRAINT "PK_0669fe20e252eb692bf4d344975" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscriptions_plan_enum" AS ENUM('basic', 'pro', 'premium')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscriptions_status_enum" AS ENUM('active', 'expired', 'cancelled', 'paused')`,
    );
    await queryRunner.query(
      `CREATE TABLE "subscriptions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "plan" "public"."subscriptions_plan_enum" NOT NULL, "status" "public"."subscriptions_status_enum" NOT NULL DEFAULT 'active', "start_date" TIMESTAMP NOT NULL, "end_date" TIMESTAMP NOT NULL, "amount_paid" numeric(10,2) NOT NULL, "payment_id" character varying, "auto_renew" boolean NOT NULL DEFAULT true, "cancelled_at" TIMESTAMP, "features_snapshot" jsonb, "provider_id" uuid, CONSTRAINT "PK_a87248d73155605cf782be9ee5e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."support_tickets_category_enum" AS ENUM('booking_issue', 'payment_issue', 'account_issue', 'technical_issue', 'other')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."support_tickets_status_enum" AS ENUM('open', 'in_progress', 'resolved', 'closed')`,
    );
    await queryRunner.query(
      `CREATE TABLE "support_tickets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "subject" character varying NOT NULL, "description" text NOT NULL, "category" "public"."support_tickets_category_enum" NOT NULL, "status" "public"."support_tickets_status_enum" NOT NULL DEFAULT 'open', "assigned_admin_id" character varying, "resolution_notes" text, "resolved_at" TIMESTAMP, "priority" integer NOT NULL DEFAULT '0', "user_id" uuid, CONSTRAINT "PK_942e8d8f5df86100471d2324643" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "support_ticket_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "message" text NOT NULL, "is_admin" boolean NOT NULL DEFAULT false, "attachmentUrl" character varying, "ticket_id" uuid, "sender_id" uuid, CONSTRAINT "PK_c3e561853b6b303f74fde5a3e1f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."verification_videos_status_enum" AS ENUM('pending', 'approved', 'rejected')`,
    );
    await queryRunner.query(
      `CREATE TABLE "verification_videos" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "videoUrl" character varying NOT NULL, "thumbnail_url" character varying, "duration_seconds" integer NOT NULL DEFAULT '30', "status" "public"."verification_videos_status_enum" NOT NULL DEFAULT 'pending', "reviewerNotes" text, "reviewed_at" TIMESTAMP, "provider_id" uuid, CONSTRAINT "PK_5051a860e16b7cf6cc090b38d63" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "service_package_items" ("package_id" uuid NOT NULL, "provider_service_id" uuid NOT NULL, CONSTRAINT "PK_7735c0f33b8cdc6a935c8af10ca" PRIMARY KEY ("package_id", "provider_service_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0aa383b88fd1147f853b4d6e46" ON "service_package_items"  ("package_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b5e716191d39e9df15e80b9241" ON "service_package_items"  ("provider_service_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_entries" ADD CONSTRAINT "FK_e4440167e470be69f9622c1ceab" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "kyc_documents" ADD CONSTRAINT "FK_b184aa27cdfb3996524a040cc13" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_categories" ADD CONSTRAINT "FK_b7de58e20d83c95c929ccba97ce" FOREIGN KEY ("parent_id") REFERENCES "service_categories"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_services" ADD CONSTRAINT "FK_f7a9f75184826281d7e79449791" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_services" ADD CONSTRAINT "FK_d2604479cb378029eaf057d3854" FOREIGN KEY ("category_id") REFERENCES "service_categories"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_bbd6ac6e3e6a8f8c6e0e8692d63" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_4dd42f48aa60ad8c0d5d5c4ea5b" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_ba7ceb19946b8b23bf5939c930f" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" ADD CONSTRAINT "FK_488af64b8f3012b4a09425ddcfa" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" ADD CONSTRAINT "FK_1ccb3617d7963f60770ec864623" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" ADD CONSTRAINT "FK_3133dc2a4d313163bdc1c735af4" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_availabilities" ADD CONSTRAINT "FK_08fcfef331e0a88593f33546e65" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_date_overrides" ADD CONSTRAINT "FK_238ccf05f0467714f298deac78e" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "providers" ADD CONSTRAINT "FK_b0a257f97e76b698c4935b27d7d" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "providers" ADD CONSTRAINT "FK_726fa1ee3880b4841bfcfa4935f" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_charges" ADD CONSTRAINT "FK_b76b04e2a79d39da4aca44a2a24" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_services" ADD CONSTRAINT "FK_813fb23d7e327b6d9cff929cce6" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_services" ADD CONSTRAINT "FK_6da43af57dae18731be7e450d16" FOREIGN KEY ("provider_service_id") REFERENCES "provider_services"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" ADD CONSTRAINT "FK_2b9ad62449fe50b255bb62e69db" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" ADD CONSTRAINT "FK_27c81713a0587e64f26cd10f34e" FOREIGN KEY ("category_id") REFERENCES "service_categories"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" ADD CONSTRAINT "FK_c78361cb3a7fe960b3f4467dacc" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "quote_items" ADD CONSTRAINT "FK_c11d594b8cf436caaee20122fd8" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotes" ADD CONSTRAINT "FK_0657f3822f355b1a2b03e9413ca" FOREIGN KEY ("job_request_id") REFERENCES "job_requests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotes" ADD CONSTRAINT "FK_10bed821730adedb68d88c74d89" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_8e21b7ae33e7b0673270de4146f" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_aae90d7b26a7414deb4029ca1b3" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_ed508689390a01b51fce3a73b3d" FOREIGN KEY ("provider_service_id") REFERENCES "provider_services"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_a375ce9ae5929cf25cfc9127d60" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_b7101f34cf90297c0033e2b63e2" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD CONSTRAINT "FK_b8512aa9cef03d90ed5744c94d7" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD CONSTRAINT "FK_41c12896f1dca3dbab30b32119f" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" ADD CONSTRAINT "FK_9a8a82462cab47c73d25f49261f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_logs" ADD CONSTRAINT "FK_d4a993f3a163eca3d27ffee1361" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_photos" ADD CONSTRAINT "FK_04fa3406583a49cd24978fc6f61" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" ADD CONSTRAINT "FK_4830efe0f7b885d977fe9aef758" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" ADD CONSTRAINT "FK_2439bfa4d895bb8d36a3c9d71fb" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" ADD CONSTRAINT "FK_ce767e852cb1fa80fa179582e17" FOREIGN KEY ("provider_service_id") REFERENCES "provider_services"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" ADD CONSTRAINT "FK_424ab8f59670dba4f18f819db1d" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" ADD CONSTRAINT "FK_da9d122f056a5bc5c9ffd0255a6" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" ADD CONSTRAINT "FK_7aedd4c96c0e01b95b87b8cea5a" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_605b081c78bc3eeea959446596a" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" ADD CONSTRAINT "FK_22133395bd13b970ccd0c34ab22" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" ADD CONSTRAINT "FK_722d6e06d51e51095ef73df20d4" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" ADD CONSTRAINT "FK_1e8426bb7937fd68804813287d2" FOREIGN KEY ("raised_by_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievances" ADD CONSTRAINT "FK_46a55f57b2eb62a06fdf4f8ce33" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievances" ADD CONSTRAINT "FK_5c8023ab8e3e39e946eda075d9e" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievance_messages" ADD CONSTRAINT "FK_004758b5bc8ba8bda41eddbac25" FOREIGN KEY ("grievance_id") REFERENCES "grievances"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "loyalty_points" ADD CONSTRAINT "FK_732da864b73b7e818f90dfd3554" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_packages" ADD CONSTRAINT "FK_b99888385977438dd31fefc7d7e" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "FK_e86edf76dc2424f123b9023a2b2" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" ADD CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" ADD CONSTRAINT "FK_0b171330be0cb621f8d73b87a9e" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" ADD CONSTRAINT "FK_b9106b4b5fc18b7914810e85ca4" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" ADD CONSTRAINT "FK_c5970deea6ac3129554bd03b383" FOREIGN KEY ("plan_id") REFERENCES "customer_membership_plans"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" ADD CONSTRAINT "FK_e44c9f212a0ac8c77868f6c0bac" FOREIGN KEY ("promo_code_id") REFERENCES "promo_codes"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" ADD CONSTRAINT "FK_b2a9368ad108f5fd2296b9d3526" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" ADD CONSTRAINT "FK_646e831424e3606874bcb484557" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD CONSTRAINT "FK_19c6042eea9d99796be34c25df4" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" ADD CONSTRAINT "FK_44d40957289737af79bf6611d4f" FOREIGN KEY ("plan_id") REFERENCES "provider_subscription_plans"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_items" ADD CONSTRAINT "FK_27aa1da221c316531810500c24e" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_items" ADD CONSTRAINT "FK_510f115eb11a933711a49043d73" FOREIGN KEY ("category_id") REFERENCES "service_categories"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "promoted_listings" ADD CONSTRAINT "FK_ff0a7e0e4cc43a97321ca3a7161" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "promoted_listings" ADD CONSTRAINT "FK_053498141b8256387bd51bbaec4" FOREIGN KEY ("category_id") REFERENCES "service_categories"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "referrals" ADD CONSTRAINT "FK_18af9fcaffac6d6d3b28130e149" FOREIGN KEY ("referrer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "referrals" ADD CONSTRAINT "FK_6e8e92ccfe617224a7f30adb6b3" FOREIGN KEY ("referred_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_busy_slots" ADD CONSTRAINT "FK_d32978d2a3375f5bd35efccc621" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscriptions" ADD CONSTRAINT "FK_44a92518bbe8499763524f2dd19" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_tickets" ADD CONSTRAINT "FK_0b1eb4f1f984aab3c481c48468a" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "FK_4339162c880269e72a10a4e08ad" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_messages" ADD CONSTRAINT "FK_b30cb666dee84b6cbf721af4219" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_videos" ADD CONSTRAINT "FK_826492a6e53a501b2fc51f5df2e" FOREIGN KEY ("provider_id") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_package_items" ADD CONSTRAINT "FK_0aa383b88fd1147f853b4d6e461" FOREIGN KEY ("package_id") REFERENCES "service_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_package_items" ADD CONSTRAINT "FK_b5e716191d39e9df15e80b92415" FOREIGN KEY ("provider_service_id") REFERENCES "provider_services"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "service_package_items" DROP CONSTRAINT "FK_b5e716191d39e9df15e80b92415"`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_package_items" DROP CONSTRAINT "FK_0aa383b88fd1147f853b4d6e461"`,
    );
    await queryRunner.query(
      `ALTER TABLE "verification_videos" DROP CONSTRAINT "FK_826492a6e53a501b2fc51f5df2e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_messages" DROP CONSTRAINT "FK_b30cb666dee84b6cbf721af4219"`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_ticket_messages" DROP CONSTRAINT "FK_4339162c880269e72a10a4e08ad"`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_tickets" DROP CONSTRAINT "FK_0b1eb4f1f984aab3c481c48468a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscriptions" DROP CONSTRAINT "FK_44a92518bbe8499763524f2dd19"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_busy_slots" DROP CONSTRAINT "FK_d32978d2a3375f5bd35efccc621"`,
    );
    await queryRunner.query(
      `ALTER TABLE "referrals" DROP CONSTRAINT "FK_6e8e92ccfe617224a7f30adb6b3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "referrals" DROP CONSTRAINT "FK_18af9fcaffac6d6d3b28130e149"`,
    );
    await queryRunner.query(
      `ALTER TABLE "promoted_listings" DROP CONSTRAINT "FK_053498141b8256387bd51bbaec4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "promoted_listings" DROP CONSTRAINT "FK_ff0a7e0e4cc43a97321ca3a7161"`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_items" DROP CONSTRAINT "FK_510f115eb11a933711a49043d73"`,
    );
    await queryRunner.query(
      `ALTER TABLE "portfolio_items" DROP CONSTRAINT "FK_27aa1da221c316531810500c24e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" DROP CONSTRAINT "FK_44d40957289737af79bf6611d4f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_subscriptions" DROP CONSTRAINT "FK_19c6042eea9d99796be34c25df4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" DROP CONSTRAINT "FK_646e831424e3606874bcb484557"`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" DROP CONSTRAINT "FK_b2a9368ad108f5fd2296b9d3526"`,
    );
    await queryRunner.query(
      `ALTER TABLE "promo_code_usages" DROP CONSTRAINT "FK_e44c9f212a0ac8c77868f6c0bac"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" DROP CONSTRAINT "FK_c5970deea6ac3129554bd03b383"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_memberships" DROP CONSTRAINT "FK_b9106b4b5fc18b7914810e85ca4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "transactions" DROP CONSTRAINT "FK_0b171330be0cb621f8d73b87a9e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" DROP CONSTRAINT "FK_2ecdb33f23e9a6fc392025c0b97"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" DROP CONSTRAINT "FK_e86edf76dc2424f123b9023a2b2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_packages" DROP CONSTRAINT "FK_b99888385977438dd31fefc7d7e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "loyalty_points" DROP CONSTRAINT "FK_732da864b73b7e818f90dfd3554"`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievance_messages" DROP CONSTRAINT "FK_004758b5bc8ba8bda41eddbac25"`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievances" DROP CONSTRAINT "FK_5c8023ab8e3e39e946eda075d9e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "grievances" DROP CONSTRAINT "FK_46a55f57b2eb62a06fdf4f8ce33"`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" DROP CONSTRAINT "FK_1e8426bb7937fd68804813287d2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "disputes" DROP CONSTRAINT "FK_722d6e06d51e51095ef73df20d4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" DROP CONSTRAINT "FK_22133395bd13b970ccd0c34ab22"`,
    );
    await queryRunner.query(
      `ALTER TABLE "messages" DROP CONSTRAINT "FK_605b081c78bc3eeea959446596a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" DROP CONSTRAINT "FK_7aedd4c96c0e01b95b87b8cea5a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" DROP CONSTRAINT "FK_da9d122f056a5bc5c9ffd0255a6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "direct_messages" DROP CONSTRAINT "FK_424ab8f59670dba4f18f819db1d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" DROP CONSTRAINT "FK_ce767e852cb1fa80fa179582e17"`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" DROP CONSTRAINT "FK_2439bfa4d895bb8d36a3c9d71fb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "recurring_bookings" DROP CONSTRAINT "FK_4830efe0f7b885d977fe9aef758"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_photos" DROP CONSTRAINT "FK_04fa3406583a49cd24978fc6f61"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_logs" DROP CONSTRAINT "FK_d4a993f3a163eca3d27ffee1361"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notifications" DROP CONSTRAINT "FK_9a8a82462cab47c73d25f49261f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" DROP CONSTRAINT "FK_41c12896f1dca3dbab30b32119f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" DROP CONSTRAINT "FK_b8512aa9cef03d90ed5744c94d7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_b7101f34cf90297c0033e2b63e2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_a375ce9ae5929cf25cfc9127d60"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_ed508689390a01b51fce3a73b3d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_aae90d7b26a7414deb4029ca1b3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_8e21b7ae33e7b0673270de4146f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotes" DROP CONSTRAINT "FK_10bed821730adedb68d88c74d89"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quotes" DROP CONSTRAINT "FK_0657f3822f355b1a2b03e9413ca"`,
    );
    await queryRunner.query(
      `ALTER TABLE "quote_items" DROP CONSTRAINT "FK_c11d594b8cf436caaee20122fd8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" DROP CONSTRAINT "FK_c78361cb3a7fe960b3f4467dacc"`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" DROP CONSTRAINT "FK_27c81713a0587e64f26cd10f34e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "job_requests" DROP CONSTRAINT "FK_2b9ad62449fe50b255bb62e69db"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_services" DROP CONSTRAINT "FK_6da43af57dae18731be7e450d16"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_services" DROP CONSTRAINT "FK_813fb23d7e327b6d9cff929cce6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "booking_charges" DROP CONSTRAINT "FK_b76b04e2a79d39da4aca44a2a24"`,
    );
    await queryRunner.query(
      `ALTER TABLE "providers" DROP CONSTRAINT "FK_726fa1ee3880b4841bfcfa4935f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "providers" DROP CONSTRAINT "FK_b0a257f97e76b698c4935b27d7d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_date_overrides" DROP CONSTRAINT "FK_238ccf05f0467714f298deac78e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_availabilities" DROP CONSTRAINT "FK_08fcfef331e0a88593f33546e65"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" DROP CONSTRAINT "FK_3133dc2a4d313163bdc1c735af4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" DROP CONSTRAINT "FK_1ccb3617d7963f60770ec864623"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer_feedback" DROP CONSTRAINT "FK_488af64b8f3012b4a09425ddcfa"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "FK_ba7ceb19946b8b23bf5939c930f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "FK_4dd42f48aa60ad8c0d5d5c4ea5b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "FK_bbd6ac6e3e6a8f8c6e0e8692d63"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_services" DROP CONSTRAINT "FK_d2604479cb378029eaf057d3854"`,
    );
    await queryRunner.query(
      `ALTER TABLE "provider_services" DROP CONSTRAINT "FK_f7a9f75184826281d7e79449791"`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_categories" DROP CONSTRAINT "FK_b7de58e20d83c95c929ccba97ce"`,
    );
    await queryRunner.query(
      `ALTER TABLE "kyc_documents" DROP CONSTRAINT "FK_b184aa27cdfb3996524a040cc13"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_entries" DROP CONSTRAINT "FK_e4440167e470be69f9622c1ceab"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b5e716191d39e9df15e80b9241"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0aa383b88fd1147f853b4d6e46"`,
    );
    await queryRunner.query(`DROP TABLE "service_package_items"`);
    await queryRunner.query(`DROP TABLE "verification_videos"`);
    await queryRunner.query(
      `DROP TYPE "public"."verification_videos_status_enum"`,
    );
    await queryRunner.query(`DROP TABLE "support_ticket_messages"`);
    await queryRunner.query(`DROP TABLE "support_tickets"`);
    await queryRunner.query(`DROP TYPE "public"."support_tickets_status_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."support_tickets_category_enum"`,
    );
    await queryRunner.query(`DROP TABLE "subscriptions"`);
    await queryRunner.query(`DROP TYPE "public"."subscriptions_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."subscriptions_plan_enum"`);
    await queryRunner.query(`DROP TABLE "settings"`);
    await queryRunner.query(`DROP TABLE "provider_busy_slots"`);
    await queryRunner.query(`DROP TABLE "referrals"`);
    await queryRunner.query(`DROP TABLE "promoted_listings"`);
    await queryRunner.query(
      `DROP TYPE "public"."promoted_listings_status_enum"`,
    );
    await queryRunner.query(`DROP TABLE "portfolio_items"`);
    await queryRunner.query(`DROP TABLE "provider_subscriptions"`);
    await queryRunner.query(`DROP TABLE "provider_subscription_plans"`);
    await queryRunner.query(`DROP TABLE "promo_code_usages"`);
    await queryRunner.query(`DROP TABLE "promo_codes"`);
    await queryRunner.query(`DROP TABLE "platform_fee_configs"`);
    await queryRunner.query(`DROP TABLE "customer_memberships"`);
    await queryRunner.query(`DROP TABLE "customer_membership_plans"`);
    await queryRunner.query(`DROP TABLE "webhook_events"`);
    await queryRunner.query(`DROP TABLE "transactions"`);
    await queryRunner.query(`DROP TYPE "public"."transactions_source_enum"`);
    await queryRunner.query(`DROP TABLE "wallets"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1237daf748b7653a6ebb9492fe"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_094fd3232fe017b7d6ec81c4b5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_32b41cdb985a296213e9a928b5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e86edf76dc2424f123b9023a2b"`,
    );
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP TYPE "public"."payments_gateway_enum"`);
    await queryRunner.query(`DROP TYPE "public"."payments_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."payments_method_enum"`);
    await queryRunner.query(`DROP TABLE "payment_gateway_configs"`);
    await queryRunner.query(
      `DROP TYPE "public"."payment_gateway_configs_type_enum"`,
    );
    await queryRunner.query(`DROP TABLE "service_packages"`);
    await queryRunner.query(`DROP TABLE "loyalty_points"`);
    await queryRunner.query(`DROP TYPE "public"."loyalty_points_tier_enum"`);
    await queryRunner.query(`DROP TABLE "grievance_messages"`);
    await queryRunner.query(
      `DROP TYPE "public"."grievance_messages_sender_enum"`,
    );
    await queryRunner.query(`DROP TABLE "grievances"`);
    await queryRunner.query(
      `DROP TYPE "public"."grievances_resolution_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."grievances_priority_enum"`);
    await queryRunner.query(`DROP TYPE "public"."grievances_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."grievances_category_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ec6dd47926703713d920561c00"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_69b01dd83b5bf94d57bb5ddbb2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_eff22c0e8a71ff862fd1341e9b"`,
    );
    await queryRunner.query(`DROP TABLE "error_logs"`);
    await queryRunner.query(`DROP TYPE "public"."error_logs_category_enum"`);
    await queryRunner.query(`DROP TABLE "disputes"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0afd83cbf08c9d12089a9bffc5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_69cdd42dc83e6208402de6acef"`,
    );
    await queryRunner.query(`DROP TABLE "idempotency_keys"`);
    await queryRunner.query(`DROP TABLE "commission_configs"`);
    await queryRunner.query(
      `DROP TYPE "public"."commission_configs_type_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0777b63da90c27d6ed993dc60b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_605b081c78bc3eeea959446596"`,
    );
    await queryRunner.query(`DROP TABLE "messages"`);
    await queryRunner.query(`DROP TABLE "direct_messages"`);
    await queryRunner.query(`DROP TABLE "recurring_bookings"`);
    await queryRunner.query(
      `DROP TYPE "public"."recurring_bookings_status_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."recurring_bookings_frequency_enum"`,
    );
    await queryRunner.query(`DROP TABLE "booking_photos"`);
    await queryRunner.query(`DROP TYPE "public"."booking_photos_stage_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f38f625b4823c8903e819bfedd"`,
    );
    await queryRunner.query(`DROP TABLE "revoked_tokens"`);
    await queryRunner.query(`DROP TABLE "advertisements"`);
    await queryRunner.query(
      `DROP TYPE "public"."advertisements_targetaudience_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."advertisements_status_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."advertisements_placement_enum"`,
    );
    await queryRunner.query(`DROP TABLE "activity_logs"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "public"."users_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."users_role_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_92384068036b446033329a8db1"`,
    );
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(
      `DROP TYPE "public"."notifications_recipient_role_enum"`,
    );
    await queryRunner.query(`DROP TABLE "customers"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3411322e212076d1ac1a71e6ed"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_48b267d894e32a25ebde4b207a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_aae90d7b26a7414deb4029ca1b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8e21b7ae33e7b0673270de4146"`,
    );
    await queryRunner.query(`DROP TABLE "bookings"`);
    await queryRunner.query(`DROP TYPE "public"."bookings_status_enum"`);
    await queryRunner.query(`DROP TABLE "quotes"`);
    await queryRunner.query(`DROP TYPE "public"."quotes_status_enum"`);
    await queryRunner.query(`DROP TABLE "quote_items"`);
    await queryRunner.query(`DROP TABLE "job_requests"`);
    await queryRunner.query(`DROP TYPE "public"."job_requests_status_enum"`);
    await queryRunner.query(`DROP TABLE "booking_services"`);
    await queryRunner.query(`DROP TABLE "booking_charges"`);
    await queryRunner.query(`DROP TABLE "providers"`);
    await queryRunner.query(
      `DROP TYPE "public"."providers_verification_status_enum"`,
    );
    await queryRunner.query(`DROP TABLE "cities"`);
    await queryRunner.query(`DROP TABLE "provider_date_overrides"`);
    await queryRunner.query(`DROP TABLE "provider_availabilities"`);
    await queryRunner.query(`DROP TABLE "customer_feedback"`);
    await queryRunner.query(`DROP TABLE "reviews"`);
    await queryRunner.query(`DROP TABLE "provider_services"`);
    await queryRunner.query(`DROP TABLE "service_categories"`);
    await queryRunner.query(
      `DROP TYPE "public"."service_categories_commissiontype_enum"`,
    );
    await queryRunner.query(`DROP TABLE "kyc_documents"`);
    await queryRunner.query(`DROP TYPE "public"."kyc_documents_status_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_490319656e54a7957dc1fed027"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e36091de0e4b11e1c06eba0562"`,
    );
    await queryRunner.query(`DROP TABLE "accounts"`);
    await queryRunner.query(`DROP TYPE "public"."accounts_category_enum"`);
    await queryRunner.query(`DROP TYPE "public"."accounts_type_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a75b3f4a945f9a370294fc56f6"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4b437cb6d1954a8fa3cc34d89f"`,
    );
    await queryRunner.query(`DROP TABLE "ledger_entries"`);
    await queryRunner.query(`DROP TYPE "public"."ledger_entries_type_enum"`);
  }
}
