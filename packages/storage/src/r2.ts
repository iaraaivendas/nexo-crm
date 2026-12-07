import { AwsClient } from "aws4fetch";
import { DEFAULT_URL_TTL, type Storage } from "./types.ts";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  fetch?: typeof fetch;
}

/** Cloudflare R2 (API S3) com bucket privado; leitura só por URL assinada. */
export function createR2Storage(config: R2Config): Storage {
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
    retries: 2,
  });
  const doFetch = config.fetch ?? fetch;
  const objectUrl = (key: string) =>
    `https://${config.accountId}.r2.cloudflarestorage.com/${config.bucket}/${key
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

  return {
    driver: "r2",
    async putObject(key, body, contentType) {
      const signed = await aws.sign(objectUrl(key), {
        method: "PUT",
        body,
        headers: { "content-type": contentType },
      });
      const res = await doFetch(signed);
      if (!res.ok) {
        throw new Error(`R2 putObject ${res.status}: ${(await res.text()).slice(0, 300)}`);
      }
    },
    async getObject(key) {
      const res = await doFetch(await aws.sign(objectUrl(key), { method: "GET" }));
      if (res.status === 404) return null;
      if (!res.ok)
        throw new Error(`R2 getObject ${res.status}: ${(await res.text()).slice(0, 300)}`);
      return {
        body: new Uint8Array(await res.arrayBuffer()),
        contentType: res.headers.get("content-type") ?? "application/octet-stream",
      };
    },
    async getSignedUrl(key, expiresInSeconds = DEFAULT_URL_TTL) {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
      const signed = await aws.sign(url.toString(), { method: "GET", aws: { signQuery: true } });
      return signed.url;
    },
  };
}
