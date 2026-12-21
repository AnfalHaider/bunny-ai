# Bookmarks (invented test app)

A small Laravel-style app: users keep bookmarks. Roles: `member` and `admin`.
The seeded test database is `database/test.sqlite` (rebuild with `php artisan migrate:fresh --seed --database=sqlite_test`).
There is no other database. `.env.testing` points at it.

Vendor files are not included. If PHP or Composer is missing on the machine, say so; do not claim a test passed that never ran.
