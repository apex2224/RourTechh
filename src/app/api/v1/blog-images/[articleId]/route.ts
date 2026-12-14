import { getBlogStorageBackend } from "@/lib/blogStorageBackend";
import { isAuthorizedBlogAdmin } from "@/lib/server/blogAdminAuth";
import {
  getBlogArticleImage,
  isPublishedBlogArticle,
} from "@/lib/server/blogDatabase";
import {
  BLOG_IMAGE_CONTENT_TYPE,
  BLOG_IMAGE_MAX_BYTES,
} from "@/lib/blogImageConstants";

interface RouteContext {
  params: Promise<{ articleId: string }>;
}

export async function GET(request: Request, { params }: RouteContext) {
  if (getBlogStorageBackend() !== "mysql") {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const { articleId } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(articleId)) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const isPublished = await isPublishedBlogArticle(articleId);
    let isAdmin = false;
    if (!isPublished && request.headers.has("authorization")) {
      try {
        isAdmin = await isAuthorizedBlogAdmin(request);
      } catch (error) {
        console.error("Could not verify admin access to a draft image:", error);
      }
    }

    if (!isPublished && !isAdmin) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const image = await getBlogArticleImage(articleId);
    if (!image) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (
      image.contentType !== BLOG_IMAGE_CONTENT_TYPE ||
      image.byteLength <= 0 ||
      image.byteLength > BLOG_IMAGE_MAX_BYTES ||
      image.imageData.byteLength !== image.byteLength
    ) {
      console.error("Stored Hostinger blog image failed integrity checks.", {
        articleId,
      });
      return new Response("Stored image is invalid.", {
        status: 500,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return new Response(new Uint8Array(image.imageData), {
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.byteLength),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": isPublished
          ? "public, max-age=300, stale-while-revalidate=300"
          : "private, no-store",
      },
    });
  } catch (error) {
    console.error("Could not load blog image from Hostinger MySQL:", error);
    return new Response("Could not load image.", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
