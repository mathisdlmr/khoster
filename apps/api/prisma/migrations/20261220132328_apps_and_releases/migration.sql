-- CreateEnum
CREATE TYPE "app_type" AS ENUM ('STATIC', 'REACT', 'NEXTJS');

-- CreateEnum
CREATE TYPE "env_scope" AS ENUM ('BUILD', 'RUNTIME');

-- CreateEnum
CREATE TYPE "release_status" AS ENUM ('UPLOADED', 'VALIDATING', 'BUILDING', 'AWAITING_APPROVAL', 'APPROVED', 'DEPLOYING', 'LIVE', 'SUPERSEDED', 'INVALID', 'BUILD_FAILED', 'REJECTED', 'CANCELLED', 'DEPLOY_FAILED');

-- CreateTable
CREATE TABLE "apps" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "owner_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "app_type" NOT NULL,
    "hostname" TEXT NOT NULL,
    "output_dir" TEXT,
    "current_release_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "env_vars" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "app_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "scope" "env_scope" NOT NULL,
    "value" TEXT,
    "is_secret" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "env_vars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "releases" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "app_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "status" "release_status" NOT NULL DEFAULT 'UPLOADED',
    "created_by" UUID NOT NULL,
    "archive_key" TEXT,
    "archive_size" BIGINT NOT NULL DEFAULT 0,
    "removed_files" JSONB NOT NULL DEFAULT '[]',
    "branch" TEXT,
    "pr_number" INTEGER,
    "head_sha" TEXT,
    "git_tag" TEXT,
    "build_run_url" TEXT,
    "image_ref" TEXT,
    "image_digest" TEXT,
    "rollback_of" UUID,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "review_comment" TEXT,
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "release_events" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "release_id" UUID NOT NULL,
    "from_status" "release_status",
    "to_status" "release_status" NOT NULL,
    "message" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "delivery_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,
    "error" TEXT,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "apps_current_release_id_key" ON "apps"("current_release_id");

-- CreateIndex
CREATE INDEX "apps_owner_id_idx" ON "apps"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "apps_owner_id_slug_key" ON "apps"("owner_id", "slug") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "apps_hostname_key" ON "apps"("hostname") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "env_vars_app_id_scope_key_key" ON "env_vars"("app_id", "scope", "key");

-- CreateIndex
CREATE UNIQUE INDEX "releases_app_id_number_key" ON "releases"("app_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "releases_one_open_per_app" ON "releases"("app_id") WHERE (status = ANY (ARRAY['UPLOADED'::release_status, 'VALIDATING'::release_status, 'BUILDING'::release_status, 'AWAITING_APPROVAL'::release_status, 'APPROVED'::release_status, 'DEPLOYING'::release_status]));

-- CreateIndex
CREATE INDEX "release_events_release_id_created_at_idx" ON "release_events"("release_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_delivery_id_key" ON "webhook_deliveries"("delivery_id");

-- AddForeignKey
ALTER TABLE "apps" ADD CONSTRAINT "apps_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apps" ADD CONSTRAINT "apps_current_release_id_fkey" FOREIGN KEY ("current_release_id") REFERENCES "releases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "env_vars" ADD CONSTRAINT "env_vars_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_app_id_fkey" FOREIGN KEY ("app_id") REFERENCES "apps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "releases" ADD CONSTRAINT "releases_rollback_of_fkey" FOREIGN KEY ("rollback_of") REFERENCES "releases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "release_events" ADD CONSTRAINT "release_events_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "releases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
