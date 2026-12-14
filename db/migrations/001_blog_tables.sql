CREATE TABLE IF NOT EXISTS blog_articles (
  id VARCHAR(128) NOT NULL,
  slug VARCHAR(200) NOT NULL,
  title VARCHAR(200) NOT NULL,
  seo_title VARCHAR(250) NOT NULL,
  seo_description VARCHAR(500) NOT NULL,
  category VARCHAR(50) NOT NULL,
  blog_type VARCHAR(80) NULL,
  tags_json LONGTEXT NOT NULL,
  author_json LONGTEXT NOT NULL,
  featured_image VARCHAR(2048) NOT NULL,
  publish_date VARCHAR(64) NOT NULL,
  read_time VARCHAR(64) NOT NULL,
  excerpt TEXT NOT NULL,
  content MEDIUMTEXT NOT NULL,
  content_json LONGTEXT NULL,
  status ENUM('published', 'draft') NOT NULL,
  related_service_id VARCHAR(80) NULL,
  related_post_slugs_json LONGTEXT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_blog_articles_slug (slug),
  KEY idx_blog_articles_status_publish_date (status, publish_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS blog_article_images (
  article_id VARCHAR(128) NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  image_data MEDIUMBLOB NOT NULL,
  byte_length INT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NULL,
  PRIMARY KEY (article_id),
  KEY idx_blog_article_images_updated_at (updated_at),
  CONSTRAINT fk_blog_article_images_article
    FOREIGN KEY (article_id) REFERENCES blog_articles (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
