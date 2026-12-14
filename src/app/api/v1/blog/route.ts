import { listBlogArticles } from "@/lib/server/blogDatabase";
import { getBlogStorageBackend } from "@/lib/blogStorageBackend";

export async function GET(request: Request) {
  if (getBlogStorageBackend() !== "mysql") {
    return Response.json(
      { error: "The Hostinger blog API is not enabled." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const rawLimit = new URL(request.url).searchParams.get("limit");
  const limit = rawLimit === null ? 1000 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    return Response.json(
      { error: "limit must be an integer from 1 to 1000." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const articles = await listBlogArticles(true, limit);
    return Response.json(articles, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not load published articles from Hostinger MySQL:", error);
    return Response.json(
      { error: "Could not load published articles." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
