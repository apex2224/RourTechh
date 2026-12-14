import { isAuthorizedBlogAdmin } from "@/lib/server/blogAdminAuth";
import {
  listBlogArticles,
  saveBlogChanges,
  type BlogImageChange,
} from "@/lib/server/blogDatabase";
import { getBlogStorageBackend } from "@/lib/blogStorageBackend";
import { validateBlogImage, validateBlogPost } from "@/lib/blogValidation";
import type { BlogPost } from "@/types";

const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MAX_ARTICLE_CHANGES = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function backendDisabled() {
  return Response.json(
    { error: "The Hostinger blog backend is not enabled." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

async function authorize(request: Request): Promise<Response | null> {
  try {
    if (!(await isAuthorizedBlogAdmin(request))) {
      return Response.json(
        { error: "Admin authentication is required." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    return null;
  } catch (error) {
    console.error("Could not verify the Firebase admin token:", error);
    return Response.json(
      { error: "Admin authentication is temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new Error("Content-Type must be application/json.");
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    throw new Error("Request body exceeds the allowed size.");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new Error("Request body is required.");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new Error("Request body exceeds the allowed size.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder().decode(body)) as unknown;
  } catch {
    throw new Error("Request body is not valid JSON.");
  }
}

function parseChanges(value: unknown): {
  upserts: BlogPost[];
  deleteIds: string[];
  imageChanges: Record<string, BlogImageChange | null>;
} {
  if (!isRecord(value)) throw new Error("Request body must be an object.");

  const { upserts, deleteIds, imageChanges } = value;
  if (
    !Array.isArray(upserts) ||
    upserts.length > MAX_ARTICLE_CHANGES ||
    !Array.isArray(deleteIds) ||
    deleteIds.length > MAX_ARTICLE_CHANGES ||
    !isRecord(imageChanges)
  ) {
    throw new Error("Article changes have an invalid format.");
  }

  const parsedUpserts = upserts.map(validateBlogPost);
  const parsedDeleteIds = deleteIds.map((id) => {
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      throw new Error("Article delete IDs are invalid.");
    }
    return id;
  });

  const parsedImages: Record<string, BlogImageChange | null> = {};
  for (const [articleId, image] of Object.entries(imageChanges)) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(articleId)) {
      throw new Error("Blog image update IDs are invalid.");
    }
    parsedImages[articleId] =
      image === null ? null : validateBlogImage(image);
  }

  return {
    upserts: parsedUpserts,
    deleteIds: parsedDeleteIds,
    imageChanges: parsedImages,
  };
}

export async function GET(request: Request) {
  if (getBlogStorageBackend() !== "mysql") return backendDisabled();
  const authorizationError = await authorize(request);
  if (authorizationError) return authorizationError;

  try {
    const articles = await listBlogArticles(false);
    return Response.json(articles, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Could not load CMS articles from Hostinger MySQL:", error);
    return Response.json(
      { error: "Could not load CMS articles." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function PUT(request: Request) {
  if (getBlogStorageBackend() !== "mysql") return backendDisabled();
  const authorizationError = await authorize(request);
  if (authorizationError) return authorizationError;

  let changes: ReturnType<typeof parseChanges>;
  try {
    changes = parseChanges(await readJsonBody(request));
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Request data is invalid.";
    return Response.json(
      { error: message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await saveBlogChanges(
      changes.upserts,
      changes.deleteIds,
      changes.imageChanges,
    );
    return Response.json(
      { saved: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not save CMS articles to Hostinger MySQL:", error);
    return Response.json(
      { error: "Could not save blog changes." },
      {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
