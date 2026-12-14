# @gk/storage

File storage behind a `StorageProvider` interface: `local` (dev, files under STORAGE_LOCAL_DIR served by /api/v1/media) and `supabase` (Supabase Storage public bucket). An S3-compatible adapter (R2/MinIO) for the VPS arrives in Phase 10.
