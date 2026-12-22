-- AlterTable
ALTER TABLE "users" ADD COLUMN     "quota_limits_memory_mi" INTEGER NOT NULL DEFAULT 1280,
ADD COLUMN     "quota_max_apps" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "quota_requests_cpu_millis" INTEGER NOT NULL DEFAULT 250,
ADD COLUMN     "quota_requests_memory_mi" INTEGER NOT NULL DEFAULT 640;
