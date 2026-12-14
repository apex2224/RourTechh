import { getBlogStorageBackend } from "@/lib/blogStorageBackend";
import { getPublishedBlogArticleBySlug } from "@/lib/server/blogDatabase";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  if (getBlogStorageBackend() !== "mysql") {
    return Response.json(
      { error: "The Hostinger blog API is not enabled." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return Response.json(
      { error: "Article not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const article = await getPublishedBlogArticleBySlug(slug);
    if (!article) {
      return Response.json(
        { error: "Article not found." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    return Response.json(article, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not load a published article from Hostinger MySQL:", error);
    return Response.json(
      { error: "Could not load the article." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
