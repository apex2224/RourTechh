import {
  FIRESTORE_BLOG_IMAGE_PREFIX,
  HOSTINGER_BLOG_IMAGE_PREFIX,
} from "@/lib/blogImageConstants";
import { SITE_URL } from "@/lib/siteConfig";

const VALID_IMAGE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const HOSTINGER_IMAGE_PATH =
  /^\/api\/v1\/blog-images\/([A-Za-z0-9_-]{1,128})\/?$/;

export function getFirestoreBlogImageId(imageUrl: string): string | null {
  if (!imageUrl.startsWith(FIRESTORE_BLOG_IMAGE_PREFIX)) return null;

  const imageId = imageUrl.slice(FIRESTORE_BLOG_IMAGE_PREFIX.length);
  return VALID_IMAGE_ID.test(imageId) ? imageId : null;
}

export function getHostingerBlogImageId(imageUrl: string): string | null {
  if (imageUrl.startsWith(HOSTINGER_BLOG_IMAGE_PREFIX)) {
    const imageId = imageUrl.slice(HOSTINGER_BLOG_IMAGE_PREFIX.length);
    return VALID_IMAGE_ID.test(imageId) ? imageId : null;
  }

  try {
    const url = new URL(imageUrl, SITE_URL);
    if (url.origin !== new URL(SITE_URL).origin || url.search || url.hash) {
      return null;
    }

    return HOSTINGER_IMAGE_PATH.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export function getBlogImageId(imageUrl: string): string | null {
  return getFirestoreBlogImageId(imageUrl) ?? getHostingerBlogImageId(imageUrl);
}

export function getFirestoreBlogImageUrl(imageId: string): string {
  return `${FIRESTORE_BLOG_IMAGE_PREFIX}${imageId}`;
}

export function getHostingerBlogImageUrl(imageId: string): string {
  if (!VALID_IMAGE_ID.test(imageId)) {
    throw new Error("A valid image ID is required.");
  }

  return new URL(
    `/api/v1/blog-images/${encodeURIComponent(imageId)}`,
    SITE_URL,
  ).toString();
}

export function toHostingerBlogImageUrl(imageUrl: string): string {
  const imageId = getBlogImageId(imageUrl);
  return imageId ? getHostingerBlogImageUrl(imageId) : imageUrl;
}
