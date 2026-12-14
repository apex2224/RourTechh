import {
  FIRESTORE_BLOG_IMAGE_PREFIX,
  HOSTINGER_BLOG_IMAGE_PREFIX,
} from "@/lib/blogImageConstants";

const VALID_IMAGE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function getFirestoreBlogImageId(imageUrl: string): string | null {
  if (!imageUrl.startsWith(FIRESTORE_BLOG_IMAGE_PREFIX)) return null;

  const imageId = imageUrl.slice(FIRESTORE_BLOG_IMAGE_PREFIX.length);
  return VALID_IMAGE_ID.test(imageId) ? imageId : null;
}

export function getHostingerBlogImageId(imageUrl: string): string | null {
  if (!imageUrl.startsWith(HOSTINGER_BLOG_IMAGE_PREFIX)) return null;

  const imageId = imageUrl.slice(HOSTINGER_BLOG_IMAGE_PREFIX.length);
  return VALID_IMAGE_ID.test(imageId) ? imageId : null;
}

export function getBlogImageId(imageUrl: string): string | null {
  return getFirestoreBlogImageId(imageUrl) ?? getHostingerBlogImageId(imageUrl);
}

export function getFirestoreBlogImageUrl(imageId: string): string {
  return `${FIRESTORE_BLOG_IMAGE_PREFIX}${imageId}`;
}

export function getHostingerBlogImageUrl(imageId: string): string {
  return `${HOSTINGER_BLOG_IMAGE_PREFIX}${imageId}`;
}

export function toHostingerBlogImageUrl(imageUrl: string): string {
  const imageId = getBlogImageId(imageUrl);
  return imageId ? getHostingerBlogImageUrl(imageId) : imageUrl;
}
