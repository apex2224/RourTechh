import type { BlogPost } from "@/types";
import {
  BLOG_IMAGE_CONTENT_TYPE,
  BLOG_IMAGE_MAX_BASE64_CHARACTERS,
  BLOG_IMAGE_MAX_BYTES,
} from "@/lib/blogImageConstants";
import { getBlogImageId } from "@/lib/blogImageReferences";

const ARTICLE_CATEGORIES = new Set([
  "Web Development",
  "UI/UX",
  "SEO",
  "Technology",
  "E-commerce",
]);
const RELATED_SERVICE_IDS = new Set([
  "web-development",
  "ui-ux-design",
  "technical-seo",
  "seo-optimization",
  "ecommerce-development",
  "custom-software",
  "maintenance-security",
  "maintenance-support",
]);

export interface ValidatedBlogImage {
  imageData: string;
  contentType: typeof BLOG_IMAGE_CONTENT_TYPE;
  byteLength: number;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isString(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length <= maximum;
}

function isValidImageReference(value: string): boolean {
  if (!value) return true;
  if (getBlogImageId(value)) return true;
  if (value.startsWith("/")) {
    return (
      !value.startsWith("//") &&
      !value.startsWith("/\\") &&
      !/\s/.test(value)
    );
  }

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateBlogPost(value: unknown): BlogPost {
  if (!isRecord(value)) throw new Error("Article must be an object.");
  const author = value.author;
  const tags = value.tags;
  const contentJson = value.contentJson;
  const relatedPostSlugs = value.relatedPostSlugs;

  if (
    !isString(value.id, 128) ||
    value.id.length === 0 ||
    !isString(value.slug, 200) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug) ||
    !isString(value.title, 200) ||
    value.title.trim().length === 0 ||
    !isString(value.seoTitle, 250) ||
    !isString(value.seoDescription, 500) ||
    typeof value.category !== "string" ||
    !ARTICLE_CATEGORIES.has(value.category) ||
    !Array.isArray(tags) ||
    tags.length > 30 ||
    !tags.every((tag) => isString(tag, 100)) ||
    !isRecord(author) ||
    Object.keys(author).length !== 3 ||
    !Object.hasOwn(author, "name") ||
    !Object.hasOwn(author, "role") ||
    !Object.hasOwn(author, "avatar") ||
    !isString(author.name, 200) ||
    !isString(author.role, 200) ||
    !isString(author.avatar, 2048) ||
    !isString(value.featuredImage, 2048) ||
    !isValidImageReference(value.featuredImage) ||
    !isString(value.publishDate, 64) ||
    !isString(value.readTime, 64) ||
    !isString(value.excerpt, 5000) ||
    !isString(value.content, 100000) ||
    (value.status !== "published" && value.status !== "draft")
  ) {
    throw new Error("Article data is invalid or exceeds an allowed field limit.");
  }

  if (
    value.blogType !== undefined &&
    (!isString(value.blogType, 80) || value.blogType.length === 0)
  ) {
    throw new Error("Article blogType is invalid.");
  }

  if (
    contentJson !== undefined &&
    !isRecord(contentJson)
  ) {
    throw new Error("Article contentJson must be an object.");
  }

  if (
    value.relatedServiceId !== undefined &&
    (typeof value.relatedServiceId !== "string" ||
      !RELATED_SERVICE_IDS.has(value.relatedServiceId))
  ) {
    throw new Error("Article relatedServiceId is invalid.");
  }

  if (
    relatedPostSlugs !== undefined &&
    (!Array.isArray(relatedPostSlugs) ||
      relatedPostSlugs.length > 100 ||
      !relatedPostSlugs.every(
        (slug) =>
          isString(slug, 200) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug),
      ))
  ) {
    throw new Error("Article relatedPostSlugs are invalid.");
  }

  const result: BlogPost = {
    id: value.id,
    slug: value.slug,
    title: value.title,
    seoTitle: value.seoTitle,
    seoDescription: value.seoDescription,
    category: value.category as BlogPost["category"],
    tags: tags as string[],
    author: {
      name: author.name,
      role: author.role,
      avatar: author.avatar,
    },
    featuredImage: value.featuredImage,
    publishDate: value.publishDate,
    readTime: value.readTime,
    excerpt: value.excerpt,
    content: value.content,
    status: value.status,
  };

  if (typeof value.blogType === "string") result.blogType = value.blogType;
  if (isRecord(contentJson)) {
    result.contentJson =
      contentJson as NonNullable<BlogPost["contentJson"]>;
  }
  if (typeof value.relatedServiceId === "string") {
    result.relatedServiceId =
      value.relatedServiceId as BlogPost["relatedServiceId"];
  }
  if (Array.isArray(relatedPostSlugs)) {
    result.relatedPostSlugs = relatedPostSlugs as string[];
  }

  return result;
}

export function validateBlogImage(value: unknown): ValidatedBlogImage {
  if (!isRecord(value)) throw new Error("Blog image must be an object.");

  const { imageData, contentType, byteLength } = value;
  if (
    contentType !== BLOG_IMAGE_CONTENT_TYPE ||
    !isString(imageData, BLOG_IMAGE_MAX_BASE64_CHARACTERS) ||
    imageData.length === 0 ||
    imageData.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(imageData) ||
    !Number.isInteger(byteLength) ||
    typeof byteLength !== "number" ||
    byteLength <= 0 ||
    byteLength > BLOG_IMAGE_MAX_BYTES
  ) {
    throw new Error("Blog image data is invalid or exceeds the size limit.");
  }

  const decoded = Buffer.from(imageData, "base64");
  if (
    decoded.byteLength !== byteLength ||
    decoded.toString("base64") !== imageData ||
    decoded.toString("ascii", 0, 4) !== "RIFF" ||
    decoded.toString("ascii", 8, 12) !== "WEBP"
  ) {
    throw new Error(
      "Blog image must contain valid WebP data matching its declared byte length.",
    );
  }

  return { imageData, contentType, byteLength };
}
