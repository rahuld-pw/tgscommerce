# @gk/storage

File storage behind a `StorageProvider` interface: `local` (dev, files under STORAGE_LOCAL_DIR served by /api/v1/media) and `supabase` (Supabase Storage public bucket). An S3-compatible adapter (R2/MinIO) for the VPS arrives in Phase 10.

Private objects (delivery proof and open-box photos): `putPrivate` / `readPrivate`. Local keeps them in `<STORAGE_LOCAL_DIR>-private`, outside the public media folder; Supabase uses the bucket `STORAGE_PRIVATE_BUCKET` (default `private`), which must not be public. The web app serves them only through `/api/v1/proofs/*` after checking access.
