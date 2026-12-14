export const BLOG_IMAGE_MAX_BYTES = 600 * 1024;
export const BLOG_IMAGE_MAX_BASE64_CHARACTERS =
  Math.ceil(BLOG_IMAGE_MAX_BYTES / 3) * 4;
export const FIRESTORE_BLOG_IMAGE_PREFIX = "firestore-image:";
export const HOSTINGER_BLOG_IMAGE_PREFIX = "blog-image:";
export const BLOG_IMAGE_CONTENT_TYPE = "image/webp";
