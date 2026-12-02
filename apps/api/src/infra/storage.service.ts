import { Global, Inject, Injectable, Logger, Module, OnModuleInit } from "@nestjs/common";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

/**
 * Talks to S3-compatible object storage (SeaweedFS locally, Cloudflare R2 in production).
 * Only this class knows about S3 — swapping providers means changing env vars, not code.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly s3: S3Client;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.s3 = new S3Client({
      endpoint: config.S3_ENDPOINT,
      region: config.S3_REGION,
      forcePathStyle: true,
      credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
    });
  }

  /** Make sure the bucket exists (local dev convenience; in production it's created once by hand). */
  async onModuleInit() {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.config.S3_BUCKET }));
    } catch {
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: this.config.S3_BUCKET }));
        this.logger.log(`Created bucket ${this.config.S3_BUCKET}`);
      } catch (err) {
        // Don't crash the API: poster uploads fail with a clear error, everything else keeps working.
        this.logger.warn({ err }, "Object storage not reachable; poster uploads will fail");
      }
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.config.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }));
  }

  publicUrl(key: string | null): string | null {
    return key ? `${this.config.S3_PUBLIC_URL.replace(/\/$/, "")}/${key}` : null;
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
