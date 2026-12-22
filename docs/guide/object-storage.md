# Store images in S3

Keep images and files in an S3 bucket in place of the disk of your server. This
works with AWS S3, Cloudflare R2, MinIO and other stores that use the S3 API.

You do not need this for a small server. The default, the folder `data/storage`,
is simpler to back up.

## Before you start

- Make a bucket, and keep it private.
- Make an access key for this bucket. It must be able to read, write, list and
  delete, and it needs the permission `s3:ListBucketMultipartUploads`.
- Add a lifecycle rule to the bucket that removes incomplete multipart uploads
  after one day.

## Set it up

1. **Add the bucket to `.env`**

   ```dotenv
   TIDYNOTEBOOK_OBJECT_STORE=s3
   TIDYNOTEBOOK_S3_BUCKET=tidynotebook-images
   TIDYNOTEBOOK_S3_REGION=auto
   TIDYNOTEBOOK_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com
   TIDYNOTEBOOK_S3_ACCESS_KEY_ID=your-key-id
   TIDYNOTEBOOK_S3_SECRET_ACCESS_KEY=your-secret
   ```

   For AWS, use the region of the bucket, for example `us-east-1`, and remove the
   line with `TIDYNOTEBOOK_S3_ENDPOINT`.

2. **Copy the images that you already have**

   If the server has images, stop the app with `docker compose stop app`. Then
   copy everything in `data/storage` to the bucket. Keep the same folders and
   names.

3. **Start the app again**

   ```bash
   docker compose up -d
   ```

4. **Check that it works**

   Add an image to a note. Reload the page. The image shows, and the bucket has a
   new object.

The app still uses `data/storage` for a short time while it works on an upload.

## Good to know

- The simple [backup](backup-and-restore.md) does not hold the images in the
  bucket. Use [encrypted backups](encrypted-backups.md), which can copy them.
- To keep the keys out of `.env`, put each one in a file. See
  [Keep a password out of `.env`](configuration.md#keep-a-password-out-of-env).
- To limit how many times the app calls the store each month, see
  [Monthly limits](configuration.md#monthly-limits).
