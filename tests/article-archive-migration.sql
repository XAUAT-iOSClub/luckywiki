-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/article-archive-migration.sql
-- against a newly created, disposable database.
\ir ../prisma/migrations/20260507090000_luckywiki_v1/migration.sql
\ir ../prisma/migrations/20260516000000_add_operation_logs/migration.sql

INSERT INTO users (id, name, email, updated_at)
VALUES ('fixture-user', 'Fixture', 'fixture@example.invalid', now());
INSERT INTO articles (id, path, title, markdown, status, author_id, updated_at)
VALUES ('fixture-article', 'fixture', 'Fixture', '# Fixture', 'PUBLISHED', 'fixture-user', now());

\ir ../prisma/migrations/20261026000000_add_article_archive/migration.sql
\ir ../prisma/migrations/20261026000000_add_article_archive/migration.sql

DO $$
BEGIN
    IF (SELECT status FROM articles WHERE id = 'fixture-article') IS DISTINCT FROM 'PUBLISHED' THEN
        RAISE EXCEPTION 'Existing article status changed';
    END IF;
    UPDATE articles SET status = 'ARCHIVED' WHERE id = 'fixture-article';
    IF NOT EXISTS (SELECT 1 FROM articles WHERE id = 'fixture-article' AND status = 'ARCHIVED') THEN
        RAISE EXCEPTION 'Archived article could not be queried';
    END IF;
END $$;

INSERT INTO logs (id, action, target_type, target_id, user_id)
VALUES
    ('fixture-archive', 'ARCHIVE_ARTICLE', 'article', 'fixture-article', 'fixture-user'),
    ('fixture-restore', 'RESTORE_ARTICLE', 'article', 'fixture-article', 'fixture-user'),
    ('fixture-delete', 'HARD_DELETE_ARTICLE', 'article', 'fixture-article', 'fixture-user');
