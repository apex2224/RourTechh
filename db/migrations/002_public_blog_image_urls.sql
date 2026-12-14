UPDATE blog_articles
SET featured_image = CONCAT(
  'https://rourtech.com/api/v1/blog-images/',
  SUBSTRING(featured_image, CHAR_LENGTH('blog-image:') + 1)
)
WHERE featured_image LIKE 'blog-image:%'
  AND SUBSTRING(
    featured_image,
    CHAR_LENGTH('blog-image:') + 1
  ) REGEXP '^[A-Za-z0-9_-]{1,128}$';
